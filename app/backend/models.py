import os
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    BigInteger,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    create_engine,
    event,
    inspect,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

from config import DATABASE_URL, DEFAULT_CATEGORY, IS_SQLITE, UPLOAD_DIR, s3_enabled


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class Group(Base):
    __tablename__ = "groups"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class GroupMember(Base):
    __tablename__ = "group_members"
    __table_args__ = (UniqueConstraint("group_id", "user_id", name="uq_group_member"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    group_id: Mapped[int] = mapped_column(
        ForeignKey("groups.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    group_id: Mapped[int] = mapped_column(
        ForeignKey("groups.id", ondelete="CASCADE"), index=True, nullable=False
    )
    tx_type: Mapped[str] = mapped_column(String(16), nullable=False)
    category: Mapped[str] = mapped_column(String(32), default=DEFAULT_CATEGORY, nullable=False)
    title: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    description: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    receipt_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    receipt_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    balance_proof_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    balance_proof_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    group_id: Mapped[int | None] = mapped_column(
        ForeignKey("groups.id", ondelete="SET NULL"), index=True, nullable=True
    )
    action: Mapped[str] = mapped_column(String(64), nullable=False)
    actor_user_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actor: Mapped[str] = mapped_column(String(64), nullable=False)
    client_ip: Mapped[str] = mapped_column(String(64), nullable=False)
    amount: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    tx_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tx_occurred_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    receipt_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    detail: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


engine_kwargs: dict[str, Any] = {"pool_pre_ping": True}
if IS_SQLITE:
    engine_kwargs["connect_args"] = {"check_same_thread": False, "timeout": 15}

engine = create_engine(DATABASE_URL, **engine_kwargs)
if IS_SQLITE:

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def _ensure_schema_columns() -> None:
    """Safely add newly introduced columns on existing databases."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())
    with engine.begin() as conn:
        if "transactions" in table_names:
            tx_cols = {col["name"] for col in inspector.get_columns("transactions")}
            if "occurred_at" not in tx_cols:
                conn.execute(text("ALTER TABLE transactions ADD COLUMN occurred_at DATETIME"))
                conn.execute(text("UPDATE transactions SET occurred_at = created_at WHERE occurred_at IS NULL"))
            if "balance_proof_filename" not in tx_cols:
                conn.execute(text("ALTER TABLE transactions ADD COLUMN balance_proof_filename VARCHAR(255)"))
            if "balance_proof_sha256" not in tx_cols:
                conn.execute(text("ALTER TABLE transactions ADD COLUMN balance_proof_sha256 VARCHAR(64)"))
            if "category" not in tx_cols:
                conn.execute(text("ALTER TABLE transactions ADD COLUMN category VARCHAR(32) DEFAULT 'OTHER'"))
                conn.execute(
                    text("UPDATE transactions SET category = 'OTHER' WHERE category IS NULL OR category = ''")
                )
            if "title" not in tx_cols:
                conn.execute(text("ALTER TABLE transactions ADD COLUMN title VARCHAR(120) DEFAULT ''"))
                conn.execute(
                    text("UPDATE transactions SET title = SUBSTR(description, 1, 120) WHERE title IS NULL OR title = ''")
                )

        if "audit_logs" in table_names:
            audit_cols = {col["name"] for col in inspector.get_columns("audit_logs")}
            if "tx_occurred_at" not in audit_cols:
                conn.execute(text("ALTER TABLE audit_logs ADD COLUMN tx_occurred_at DATETIME"))


def init_storage_and_db() -> None:
    """Create local upload directory (if needed) and ensure DB tables exist."""
    if not s3_enabled():
        os.makedirs(UPLOAD_DIR, exist_ok=True)
    Base.metadata.create_all(bind=engine, checkfirst=True)
    _ensure_schema_columns()


def iso_utc(dt: datetime) -> str:
    if dt.tzinfo:
        return dt.astimezone(timezone.utc).isoformat()
    return dt.replace(tzinfo=timezone.utc).isoformat()


def serialize_user(user: User) -> dict[str, Any]:
    return {
        "id": user.id,
        "username": user.username,
        "name": user.name,
        "created_at": iso_utc(user.created_at),
    }


def serialize_transaction(tx: Transaction, creator: User | None = None) -> dict[str, Any]:
    occurred = tx.occurred_at or tx.created_at
    occurred_utc = occurred if occurred.tzinfo else occurred.replace(tzinfo=timezone.utc)
    title_val = tx.title or (tx.description[:120] if tx.description else "")
    return {
        "id": tx.id,
        "group_id": tx.group_id,
        "tx_type": tx.tx_type,
        "category": tx.category or DEFAULT_CATEGORY,
        "title": title_val,
        "amount": tx.amount,
        "description": tx.description or "",
        "occurred_at": iso_utc(occurred_utc),
        "occurred_date": occurred_utc.astimezone(timezone.utc).strftime("%Y-%m-%d"),
        "receipt_filename": tx.receipt_filename,
        "receipt_url": f"/receipts/{tx.receipt_filename}" if tx.receipt_filename else None,
        "receipt_sha256": tx.receipt_sha256,
        "balance_proof_filename": tx.balance_proof_filename,
        "balance_proof_url": f"/proofs/{tx.balance_proof_filename}" if tx.balance_proof_filename else None,
        "balance_proof_sha256": tx.balance_proof_sha256,
        "created_by": tx.created_by,
        "created_by_username": creator.username if creator else None,
        "created_by_name": creator.name if creator else None,
        "created_at": iso_utc(tx.created_at),
        "updated_at": iso_utc(tx.updated_at),
    }


def serialize_audit_log(log: AuditLog) -> dict[str, Any]:
    tx_occ = log.tx_occurred_at
    tx_occ_utc = (tx_occ if tx_occ.tzinfo else tx_occ.replace(tzinfo=timezone.utc)) if tx_occ else None
    return {
        "id": log.id,
        "group_id": log.group_id,
        "action": log.action,
        "actor_user_id": log.actor_user_id,
        "actor": log.actor,
        "client_ip": log.client_ip,
        "amount": log.amount,
        "tx_id": log.tx_id,
        "tx_occurred_at": iso_utc(tx_occ_utc) if tx_occ_utc else None,
        "tx_occurred_date": tx_occ_utc.astimezone(timezone.utc).strftime("%Y-%m-%d") if tx_occ_utc else None,
        "receipt_sha256": log.receipt_sha256,
        "detail": log.detail,
        "created_at": iso_utc(log.created_at),
    }


def record_audit_log(
    session,
    *,
    group_id: int | None,
    action: str,
    actor_user: User,
    client_ip: str,
    amount: int | None = None,
    tx_id: int | None = None,
    tx_occurred_at: datetime | None = None,
    receipt_sha256: str | None = None,
    detail: str | None = None,
) -> AuditLog:
    audit = AuditLog(
        group_id=group_id,
        action=action,
        actor_user_id=actor_user.id,
        actor=actor_user.username,
        client_ip=client_ip,
        amount=amount,
        tx_id=tx_id,
        tx_occurred_at=tx_occurred_at,
        receipt_sha256=receipt_sha256,
        detail=detail[:500] if detail else None,
    )
    session.add(audit)
    return audit
