import math
import socket
from datetime import datetime, timezone

from flask import Blueprint, Response, current_app, g, jsonify, request
from sqlalchemy import or_, select

from auth import get_client_ip, get_membership, require_auth, require_group_role
from config import APP_VERSION, AUDIT_READ_ROLES, DEFAULT_CATEGORY, LEDGER_WRITE_ROLES, VALID_ROLES
from errors import ForbiddenError, NotFoundError
from extensions import AUTH_FAILURES_TOTAL, group_cache_keys, invalidate_group_caches, read_with_cache
from models import SessionLocal, Transaction, User, record_audit_log, serialize_transaction
from services import (
    CATEGORY_KO,
    build_update_diff_detail,
    export_audit_csv_text,
    export_transactions_csv_text,
    export_transactions_pdf_bytes,
    filter_transactions,
    parse_and_validate_tx,
    query_balance_from_db,
    query_filtered_audit_logs,
    query_transactions_from_db,
    summarize_period,
)
from storage import cleanup_receipt_file, serve_receipt_file, store_receipt_file, validate_safe_receipt_name

ledger_bp = Blueprint("ledger", __name__)


def _is_nocache_requested() -> bool:
    return request.args.get("nocache", "").strip().lower() in {"1", "true", "yes"}


@ledger_bp.get("/api/groups/<int:group_id>/balance")
@require_group_role(VALID_ROLES)
def get_group_balance(group_id: int):
    balance_key, _ = group_cache_keys(group_id)
    balance_data, cached, source = read_with_cache(
        "balance",
        balance_key,
        lambda: query_balance_from_db(group_id),
        _is_nocache_requested(),
    )
    host = socket.gethostname()
    current_app.logger.info(
        "[ledger] host=%s group_id=%s resource=balance source=%s cached=%s user=%s",
        host,
        group_id,
        source,
        cached,
        g.current_user.username,
    )
    return jsonify(
        {
            "group_id": group_id,
            "role": g.current_membership.role,
            "balance": balance_data["balance"],
            "total_income": balance_data["total_income"],
            "total_expense": balance_data["total_expense"],
            "expense_by_category": balance_data.get("expense_by_category", {}),
            "latest_balance_proof": balance_data.get("latest_balance_proof"),
            "cached": cached,
            "source": source,
            "hostname": host,
            "version": APP_VERSION,
        }
    ), 200


@ledger_bp.get("/api/groups/<int:group_id>/transactions")
@require_group_role(VALID_ROLES)
def list_group_transactions(group_id: int):
    _, tx_key = group_cache_keys(group_id)
    all_rows, cached, source = read_with_cache(
        "transactions",
        tx_key,
        lambda: query_transactions_from_db(group_id),
        _is_nocache_requested(),
    )
    filtered = filter_transactions(all_rows)
    total_count = len(filtered)
    period_summary = summarize_period(filtered)

    limit_raw = request.args.get("limit", "").strip()
    page_raw = request.args.get("page", "1").strip()
    if limit_raw:
        try:
            limit = max(1, min(int(limit_raw), 200))
        except ValueError:
            limit = 20
        try:
            page = max(1, int(page_raw))
        except ValueError:
            page = 1
        total_pages = max(1, math.ceil(total_count / limit))
        page = min(page, total_pages)
        start = (page - 1) * limit
        page_rows = filtered[start : start + limit]
    else:
        page = 1
        total_pages = 1
        page_rows = filtered

    host = socket.gethostname()
    current_app.logger.info(
        "[ledger] host=%s group_id=%s resource=transactions source=%s cached=%s count=%s user=%s",
        host,
        group_id,
        source,
        cached,
        len(page_rows),
        g.current_user.username,
    )
    return jsonify(
        {
            "group_id": group_id,
            "role": g.current_membership.role,
            "transactions": page_rows,
            "count": len(page_rows),
            "total_count": total_count,
            "period_summary": period_summary,
            "page": page,
            "total_pages": total_pages,
            "cached": cached,
            "source": source,
            "hostname": host,
            "version": APP_VERSION,
        }
    ), 200


@ledger_bp.get("/api/groups/<int:group_id>/transactions/export")
@require_group_role(VALID_ROLES)
def export_group_transactions_csv(group_id: int):
    rows = filter_transactions(query_transactions_from_db(group_id))
    csv_text = export_transactions_csv_text(rows)
    resp = Response(csv_text, status=200, mimetype="text/csv; charset=utf-8")
    resp.headers["Content-Disposition"] = f'attachment; filename="clearledger-group-{group_id}.csv"'
    return resp


@ledger_bp.get("/api/groups/<int:group_id>/transactions/export.pdf")
@require_group_role(VALID_ROLES)
def export_group_transactions_pdf(group_id: int):
    rows = filter_transactions(query_transactions_from_db(group_id))
    balance_data = query_balance_from_db(group_id)
    pdf_bytes = export_transactions_pdf_bytes(g.current_group.name, balance_data, rows)
    resp = Response(pdf_bytes, status=200, mimetype="application/pdf")
    resp.headers["Content-Disposition"] = f'attachment; filename="clearledger-group-{group_id}.pdf"'
    return resp


@ledger_bp.post("/api/groups/<int:group_id>/transactions")
@require_group_role(LEDGER_WRITE_ROLES)
def create_group_transaction(group_id: int):
    parsed = parse_and_validate_tx()

    receipt_filename: str | None = None
    receipt_sha256: str | None = None
    proof_filename: str | None = None
    proof_sha256: str | None = None

    try:
        if parsed["receipt_file"] and parsed["receipt_file"].filename:
            receipt_filename, receipt_sha256 = store_receipt_file(parsed["receipt_file"])
        if parsed["balance_proof_file"] and parsed["balance_proof_file"].filename:
            proof_filename, proof_sha256 = store_receipt_file(parsed["balance_proof_file"])

        with SessionLocal.begin() as session:
            tx = Transaction(
                group_id=group_id,
                tx_type=parsed["tx_type"],
                category=parsed["category"],
                title=parsed["title"],
                amount=parsed["amount"],
                description=parsed["description"],
                occurred_at=parsed["occurred_at"],
                receipt_filename=receipt_filename,
                receipt_sha256=receipt_sha256,
                balance_proof_filename=proof_filename,
                balance_proof_sha256=proof_sha256,
                created_by=g.current_user.id,
            )
            session.add(tx)
            session.flush()

            cat_label = CATEGORY_KO.get(parsed["category"], parsed["category"])
            audit = record_audit_log(
                session,
                group_id=group_id,
                action="CREATE_TRANSACTION",
                actor_user=g.current_user,
                client_ip=get_client_ip(),
                amount=parsed["amount"],
                tx_id=tx.id,
                tx_occurred_at=tx.occurred_at,
                receipt_sha256=receipt_sha256 or proof_sha256,
                detail=f"[{cat_label}] {parsed['title']}"
                + (f" — {parsed['description']}" if parsed["description"] else ""),
            )
            session.flush()
            result = serialize_transaction(tx, g.current_user)
            audit_id = audit.id
    except Exception:
        cleanup_receipt_file(receipt_filename)
        cleanup_receipt_file(proof_filename)
        raise

    invalidate_group_caches(group_id)
    return jsonify({"transaction": result, "audit_id": audit_id}), 201


@ledger_bp.patch("/api/groups/<int:group_id>/transactions/<int:tx_id>")
@require_group_role(LEDGER_WRITE_ROLES)
def update_group_transaction(group_id: int, tx_id: int):
    parsed = parse_and_validate_tx()

    new_receipt_filename: str | None = None
    new_receipt_sha256: str | None = None
    new_proof_filename: str | None = None
    new_proof_sha256: str | None = None
    files_to_cleanup_after: list[str] = []

    try:
        if parsed["receipt_file"] and parsed["receipt_file"].filename:
            new_receipt_filename, new_receipt_sha256 = store_receipt_file(parsed["receipt_file"])
        if parsed["balance_proof_file"] and parsed["balance_proof_file"].filename:
            new_proof_filename, new_proof_sha256 = store_receipt_file(parsed["balance_proof_file"])

        with SessionLocal.begin() as session:
            tx = session.execute(
                select(Transaction).where(Transaction.id == tx_id, Transaction.group_id == group_id)
            ).scalar_one_or_none()
            if tx is None:
                raise NotFoundError("Transaction not found")

            old_snapshot = {
                "tx_type": tx.tx_type,
                "category": tx.category or DEFAULT_CATEGORY,
                "title": tx.title or (tx.description[:120] if tx.description else ""),
                "amount": tx.amount,
                "description": tx.description or "",
                "occurred_date": (tx.occurred_at or tx.created_at).strftime("%Y-%m-%d"),
            }

            tx.tx_type = parsed["tx_type"]
            tx.category = parsed["category"]
            tx.title = parsed["title"]
            tx.amount = parsed["amount"]
            tx.description = parsed["description"]
            if parsed["has_occurred_at"]:
                tx.occurred_at = parsed["occurred_at"]

            receipt_changed = False
            if new_receipt_filename:
                if tx.receipt_filename:
                    files_to_cleanup_after.append(tx.receipt_filename)
                tx.receipt_filename = new_receipt_filename
                tx.receipt_sha256 = new_receipt_sha256
                receipt_changed = True
            elif parsed["remove_receipt"] and tx.receipt_filename:
                files_to_cleanup_after.append(tx.receipt_filename)
                tx.receipt_filename = None
                tx.receipt_sha256 = None
                receipt_changed = True

            proof_changed = False
            if new_proof_filename:
                if tx.balance_proof_filename:
                    files_to_cleanup_after.append(tx.balance_proof_filename)
                tx.balance_proof_filename = new_proof_filename
                tx.balance_proof_sha256 = new_proof_sha256
                proof_changed = True
            elif parsed["remove_balance_proof"] and tx.balance_proof_filename:
                files_to_cleanup_after.append(tx.balance_proof_filename)
                tx.balance_proof_filename = None
                tx.balance_proof_sha256 = None
                proof_changed = True

            tx.updated_at = datetime.now(timezone.utc)
            detail_diff = build_update_diff_detail(old_snapshot, tx, receipt_changed, proof_changed)
            record_audit_log(
                session,
                group_id=group_id,
                action="UPDATE_TRANSACTION",
                actor_user=g.current_user,
                client_ip=get_client_ip(),
                amount=parsed["amount"],
                tx_id=tx.id,
                tx_occurred_at=tx.occurred_at,
                receipt_sha256=tx.receipt_sha256 or tx.balance_proof_sha256,
                detail=detail_diff,
            )
            session.flush()
            creator = session.get(User, tx.created_by)
            result = serialize_transaction(tx, creator)
    except Exception:
        cleanup_receipt_file(new_receipt_filename)
        cleanup_receipt_file(new_proof_filename)
        raise

    for old_fn in files_to_cleanup_after:
        cleanup_receipt_file(old_fn)
    invalidate_group_caches(group_id)
    return jsonify({"transaction": result}), 200


@ledger_bp.delete("/api/groups/<int:group_id>/transactions/<int:tx_id>")
@require_group_role(LEDGER_WRITE_ROLES)
def delete_group_transaction(group_id: int, tx_id: int):
    files_to_delete: list[str] = []
    with SessionLocal.begin() as session:
        tx = session.execute(
            select(Transaction).where(Transaction.id == tx_id, Transaction.group_id == group_id)
        ).scalar_one_or_none()
        if tx is None:
            raise NotFoundError("Transaction not found")

        if tx.receipt_filename:
            files_to_delete.append(tx.receipt_filename)
        if tx.balance_proof_filename:
            files_to_delete.append(tx.balance_proof_filename)

        cat_label = CATEGORY_KO.get(tx.category or DEFAULT_CATEGORY, tx.category or DEFAULT_CATEGORY)
        title_val = tx.title or (tx.description[:120] if tx.description else "")
        record_audit_log(
            session,
            group_id=group_id,
            action="DELETE_TRANSACTION",
            actor_user=g.current_user,
            client_ip=get_client_ip(),
            amount=tx.amount,
            tx_id=tx.id,
            tx_occurred_at=tx.occurred_at or tx.created_at,
            receipt_sha256=tx.receipt_sha256 or tx.balance_proof_sha256,
            detail=f"삭제 [{cat_label}] ({tx.amount:,}원): {title_val}",
        )
        session.delete(tx)

    for fn in files_to_delete:
        cleanup_receipt_file(fn)
    invalidate_group_caches(group_id)
    return jsonify({"deleted_tx_id": tx_id}), 200


@ledger_bp.get("/api/groups/<int:group_id>/audit")
@require_group_role(AUDIT_READ_ROLES)
def list_group_audit_logs(group_id: int):
    filtered = query_filtered_audit_logs(group_id)
    try:
        limit = max(1, min(int(request.args.get("limit", "15")), 200))
    except ValueError:
        limit = 15
    try:
        page = max(1, int(request.args.get("page", "1")))
    except ValueError:
        page = 1

    total_count = len(filtered)
    total_pages = max(1, math.ceil(total_count / limit))
    page = min(page, total_pages)
    start = (page - 1) * limit
    page_rows = filtered[start : start + limit]

    return jsonify(
        {
            "audit_logs": page_rows,
            "count": len(page_rows),
            "total_count": total_count,
            "page": page,
            "total_pages": total_pages,
        }
    ), 200


@ledger_bp.get("/api/groups/<int:group_id>/audit/export")
@require_group_role(AUDIT_READ_ROLES)
def export_group_audit_csv(group_id: int):
    rows = query_filtered_audit_logs(group_id)
    csv_text = export_audit_csv_text(rows)
    resp = Response(csv_text, status=200, mimetype="text/csv; charset=utf-8")
    resp.headers["Content-Disposition"] = f'attachment; filename="clearledger-audit-{group_id}.csv"'
    return resp


@ledger_bp.get("/receipts/<filename>")
@ledger_bp.get("/proofs/<filename>")
@require_auth
def get_protected_attachment(filename: str):
    safe_name = validate_safe_receipt_name(filename)

    with SessionLocal() as session:
        tx = session.execute(
            select(Transaction).where(
                or_(
                    Transaction.receipt_filename == safe_name,
                    Transaction.balance_proof_filename == safe_name,
                )
            )
        ).scalar_one_or_none()
        if tx is None:
            raise NotFoundError("Attachment not found")
        membership = get_membership(session, tx.group_id, g.current_user.id)
        if membership is None:
            AUTH_FAILURES_TOTAL.labels(endpoint="get_protected_attachment").inc()
            raise ForbiddenError("Forbidden: not a member of this group")

    return serve_receipt_file(safe_name)
