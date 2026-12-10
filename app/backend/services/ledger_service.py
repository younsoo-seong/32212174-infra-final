import csv
import io
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from flask import request
from fpdf import FPDF
from sqlalchemy import case, func, select

from config import DEFAULT_CATEGORY, VALID_CATEGORIES, VALID_TX_TYPES
from errors import ValidationError
from models import AuditLog, SessionLocal, Transaction, User, iso_utc, serialize_audit_log, serialize_transaction

CATEGORY_KO = {
    "MEMBERSHIP_FEE": "회비",
    "FOOD_SNACK": "식비/다과",
    "VENUE_RENTAL": "대관/장소",
    "SUPPLIES": "비품/인쇄",
    "EVENT": "행사/활동",
    "OTHER": "기타",
}

ACTION_KO = {
    "CREATE_GROUP": "모임 생성",
    "UPDATE_GROUP": "모임 수정",
    "DELETE_GROUP": "모임 삭제",
    "INVITE_MEMBER": "모임원 초대",
    "UPDATE_ROLE": "권한 변경",
    "TRANSFER_OWNER": "회장 위임",
    "LEAVE_GROUP": "모임 탈퇴",
    "REMOVE_MEMBER": "모임원 내보내기",
    "CREATE_TRANSACTION": "내역 등록",
    "UPDATE_TRANSACTION": "내역 수정",
    "DELETE_TRANSACTION": "내역 삭제",
}

NANUM_REGULAR = "/usr/share/fonts/truetype/nanum/NanumGothic.ttf"
NANUM_BOLD = "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf"


def parse_occurred_at(raw_value: Any) -> datetime:
    """Parse YYYY-MM-DD or ISO datetime into UTC datetime; default to current UTC time."""
    raw = str(raw_value or "").strip()
    if not raw:
        return datetime.now(timezone.utc)
    if len(raw) == 10:
        try:
            d = datetime.strptime(raw, "%Y-%m-%d")
            return d.replace(hour=0, minute=0, second=0, tzinfo=timezone.utc)
        except ValueError as exc:
            raise ValidationError("occurred_at must be YYYY-MM-DD or ISO datetime") from exc
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise ValidationError("Invalid occurred_at date format") from exc


def validate_date_param(raw: str, param_name: str) -> str:
    if not raw:
        return ""
    if len(raw) != 10:
        raise ValidationError(f"{param_name} must be YYYY-MM-DD")
    try:
        datetime.strptime(raw, "%Y-%m-%d")
    except ValueError as exc:
        raise ValidationError(f"{param_name} must be YYYY-MM-DD") from exc
    return raw


def local_date_from_iso(iso_str: str | None, tz_offset_minutes: int) -> str:
    if not iso_str:
        return ""
    try:
        dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
        if not dt.tzinfo:
            dt = dt.replace(tzinfo=timezone.utc)
        local_dt = dt.astimezone(timezone.utc) - timedelta(minutes=tz_offset_minutes)
        return local_dt.strftime("%Y-%m-%d")
    except ValueError:
        return iso_str[:10]


def query_balance_from_db(group_id: int) -> dict[str, Any]:
    with SessionLocal() as session:
        stmt = select(
            func.coalesce(
                func.sum(case((Transaction.tx_type == "income", Transaction.amount), else_=0)),
                0,
            ),
            func.coalesce(
                func.sum(case((Transaction.tx_type == "expense", Transaction.amount), else_=0)),
                0,
            ),
        ).where(Transaction.group_id == group_id)
        total_income, total_expense = session.execute(stmt).one()
        total_income = int(total_income or 0)
        total_expense = int(total_expense or 0)

        latest_proof_tx = session.execute(
            select(Transaction)
            .where(
                Transaction.group_id == group_id,
                Transaction.balance_proof_filename.is_not(None),
            )
            .order_by(Transaction.occurred_at.desc(), Transaction.id.desc())
            .limit(1)
        ).scalar_one_or_none()

        latest_proof = None
        if latest_proof_tx and latest_proof_tx.balance_proof_filename:
            occurred = latest_proof_tx.occurred_at or latest_proof_tx.created_at
            latest_proof = {
                "tx_id": latest_proof_tx.id,
                "filename": latest_proof_tx.balance_proof_filename,
                "url": f"/proofs/{latest_proof_tx.balance_proof_filename}",
                "sha256": latest_proof_tx.balance_proof_sha256,
                "occurred_at": iso_utc(occurred),
            }

        cat_rows = session.execute(
            select(Transaction.category, func.coalesce(func.sum(Transaction.amount), 0))
            .where(Transaction.group_id == group_id, Transaction.tx_type == "expense")
            .group_by(Transaction.category)
        ).all()
        expense_by_category = {
            (cat or DEFAULT_CATEGORY): int(total or 0)
            for cat, total in cat_rows
            if int(total or 0) > 0
        }

        return {
            "balance": total_income - total_expense,
            "total_income": total_income,
            "total_expense": total_expense,
            "expense_by_category": expense_by_category,
            "latest_balance_proof": latest_proof,
        }


def query_transactions_from_db(group_id: int) -> list[dict[str, Any]]:
    with SessionLocal() as session:
        rows = session.execute(
            select(Transaction, User)
            .outerjoin(User, Transaction.created_by == User.id)
            .where(Transaction.group_id == group_id)
            .order_by(Transaction.occurred_at.desc(), Transaction.id.desc())
        ).all()
        return [serialize_transaction(tx, creator) for tx, creator in rows]


def parse_and_validate_tx() -> dict[str, Any]:
    if request.content_type and "application/json" in request.content_type.lower():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            raise ValidationError("Invalid JSON payload")
        receipt_file = None
        balance_proof_file = None
    else:
        payload = {
            "tx_type": request.form.get("tx_type", ""),
            "category": request.form.get("category", ""),
            "title": request.form.get("title", ""),
            "amount": request.form.get("amount"),
            "description": request.form.get("description", ""),
            "occurred_at": request.form.get("occurred_at", ""),
            "remove_receipt": request.form.get("remove_receipt", ""),
            "remove_balance_proof": request.form.get("remove_balance_proof", ""),
        }
        receipt_file = request.files.get("receipt")
        balance_proof_file = request.files.get("balance_proof")

    tx_type = str(payload.get("tx_type", "")).strip().lower()
    if tx_type not in VALID_TX_TYPES:
        raise ValidationError("tx_type must be 'income' or 'expense'")

    category_raw = str(payload.get("category", "")).strip().upper()
    category = category_raw if category_raw else DEFAULT_CATEGORY
    if category not in VALID_CATEGORIES:
        raise ValidationError("Invalid transaction category")

    try:
        amount = int(payload.get("amount"))
    except (TypeError, ValueError) as exc:
        raise ValidationError("amount must be a positive integer") from exc
    if amount <= 0:
        raise ValidationError("amount must be greater than 0")

    title = str(payload.get("title", "")).strip()
    description = str(payload.get("description", "")).strip()
    if not title and description:
        title = description[:120]
    if not title or len(title) > 120:
        raise ValidationError("title is required (1..120 chars)")
    if len(description) > 500:
        raise ValidationError("description must be <= 500 chars")

    occurred_at_raw = payload.get("occurred_at")
    occurred_at = parse_occurred_at(occurred_at_raw) if occurred_at_raw else datetime.now(timezone.utc)
    remove_receipt = str(payload.get("remove_receipt", "")).strip().lower() in {"1", "true", "yes"}
    remove_balance_proof = (
        str(payload.get("remove_balance_proof", "")).strip().lower() in {"1", "true", "yes"}
    )

    return {
        "tx_type": tx_type,
        "category": category,
        "title": title,
        "amount": amount,
        "description": description,
        "occurred_at": occurred_at,
        "has_occurred_at": bool(str(occurred_at_raw or "").strip()),
        "remove_receipt": remove_receipt,
        "remove_balance_proof": remove_balance_proof,
        "receipt_file": receipt_file,
        "balance_proof_file": balance_proof_file,
    }


def filter_transactions(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    tx_type = request.args.get("tx_type", "").strip().lower()
    category = request.args.get("category", "").strip().upper()
    keyword = request.args.get("q", "").strip().lower()
    month = request.args.get("month", "").strip()

    filtered = rows
    if tx_type in VALID_TX_TYPES:
        filtered = [r for r in filtered if r["tx_type"] == tx_type]
    if category in VALID_CATEGORIES:
        filtered = [r for r in filtered if (r.get("category") or DEFAULT_CATEGORY) == category]
    if month:
        filtered = [
            r
            for r in filtered
            if (r.get("occurred_date") or (r.get("created_at") or "")[:7]).startswith(month)
        ]
    if keyword:
        filtered = [
            r
            for r in filtered
            if keyword in (r.get("title") or "").lower()
            or keyword in (r.get("description") or "").lower()
            or keyword in (r.get("created_by_name") or "").lower()
            or keyword in (r.get("created_by_username") or "").lower()
        ]
    return filtered


def summarize_period(rows: list[dict[str, Any]]) -> dict[str, int]:
    income = sum(int(r["amount"]) for r in rows if r["tx_type"] == "income")
    expense = sum(int(r["amount"]) for r in rows if r["tx_type"] == "expense")
    return {
        "total_income": income,
        "total_expense": expense,
        "net_change": income - expense,
    }


def safe_csv_cell(value: Any) -> str:
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def build_update_diff_detail(
    old_tx: dict[str, Any],
    new_tx: Transaction,
    receipt_changed: bool,
    proof_changed: bool,
) -> str:
    changes: list[str] = []
    if old_tx["tx_type"] != new_tx.tx_type:
        changes.append(f"유형: {old_tx['tx_type']} -> {new_tx.tx_type}")
    if old_tx["category"] != new_tx.category:
        old_cat = CATEGORY_KO.get(old_tx["category"], old_tx["category"])
        new_cat = CATEGORY_KO.get(new_tx.category, new_tx.category)
        changes.append(f"카테고리: {old_cat} -> {new_cat}")
    if old_tx["title"] != new_tx.title:
        changes.append(f"제목: '{old_tx['title']}' -> '{new_tx.title}'")
    if old_tx["amount"] != new_tx.amount:
        changes.append(f"금액: {old_tx['amount']:,}원 -> {new_tx.amount:,}원")
    if old_tx["description"] != new_tx.description:
        changes.append(f"내용: '{old_tx['description']}' -> '{new_tx.description}'")
    new_date = (new_tx.occurred_at or new_tx.created_at).strftime("%Y-%m-%d")
    if old_tx["occurred_date"] != new_date:
        changes.append(f"날짜: {old_tx['occurred_date']} -> {new_date}")
    if receipt_changed:
        changes.append("영수증 변경/삭제")
    if proof_changed:
        changes.append("잔액사진 변경/삭제")
    return f"[수정 #{new_tx.id}] " + (" | ".join(changes) if changes else "변경 없음")


def query_filtered_audit_logs(group_id: int) -> list[dict[str, Any]]:
    raw_actions = request.args.getlist("action")
    action_filters: list[str] = []
    for raw in raw_actions:
        for part in raw.split(","):
            cleaned = part.strip().upper()
            if cleaned and cleaned not in action_filters:
                action_filters.append(cleaned)

    keyword = request.args.get("q", "").strip().lower()
    occurred_from = validate_date_param(request.args.get("occurred_from", "").strip(), "occurred_from")
    occurred_to = validate_date_param(request.args.get("occurred_to", "").strip(), "occurred_to")
    created_from = validate_date_param(request.args.get("created_from", "").strip(), "created_from")
    created_to = validate_date_param(request.args.get("created_to", "").strip(), "created_to")

    try:
        tz_offset = int(request.args.get("tz_offset", "0"))
    except ValueError:
        tz_offset = 0
    tz_offset = max(-840, min(tz_offset, 840))

    with SessionLocal() as session:
        stmt = select(AuditLog).where(AuditLog.group_id == group_id)
        if len(action_filters) == 1:
            stmt = stmt.where(AuditLog.action == action_filters[0])
        elif len(action_filters) > 1:
            stmt = stmt.where(AuditLog.action.in_(action_filters))
        rows = session.execute(stmt.order_by(AuditLog.id.desc())).scalars().all()
        serialized = [serialize_audit_log(row) for row in rows]

    filtered: list[dict[str, Any]] = []
    for item in serialized:
        if keyword:
            actor_match = keyword in (item.get("actor") or "").lower()
            detail_match = keyword in (item.get("detail") or "").lower()
            if not (actor_match or detail_match):
                continue

        if occurred_from or occurred_to:
            occ_date = item.get("tx_occurred_date")
            if not occ_date:
                continue
            if occurred_from and occ_date < occurred_from:
                continue
            if occurred_to and occ_date > occurred_to:
                continue

        if created_from or created_to:
            reg_date = local_date_from_iso(item.get("created_at"), tz_offset)
            if not reg_date:
                continue
            if created_from and reg_date < created_from:
                continue
            if created_to and reg_date > created_to:
                continue

        filtered.append(item)

    return filtered


def export_transactions_csv_text(rows: list[dict[str, Any]]) -> str:
    output = io.StringIO()
    output.write("\ufeff")
    writer = csv.writer(output)
    writer.writerow(
        [
            "ID",
            "거래일",
            "유형",
            "카테고리",
            "제목",
            "상세내용",
            "금액",
            "작성자",
            "영수증파일",
            "영수증SHA256",
            "잔액사진파일",
            "잔액사진SHA256",
            "등록시각(UTC)",
        ]
    )
    for row in rows:
        creator = row.get("created_by_name") or row.get("created_by_username") or "-"
        cat_code = row.get("category") or DEFAULT_CATEGORY
        writer.writerow(
            [
                row["id"],
                row.get("occurred_date") or row["created_at"][:10],
                "수입" if row["tx_type"] == "income" else "지출",
                CATEGORY_KO.get(cat_code, cat_code),
                safe_csv_cell(row.get("title") or ""),
                safe_csv_cell(row.get("description") or ""),
                row["amount"],
                safe_csv_cell(creator),
                safe_csv_cell(row.get("receipt_filename") or ""),
                safe_csv_cell(row.get("receipt_sha256") or ""),
                safe_csv_cell(row.get("balance_proof_filename") or ""),
                safe_csv_cell(row.get("balance_proof_sha256") or ""),
                row["created_at"],
            ]
        )
    return output.getvalue()


def export_audit_csv_text(rows: list[dict[str, Any]]) -> str:
    output = io.StringIO()
    output.write("\ufeff")
    writer = csv.writer(output)
    writer.writerow(["ID", "작업", "수행자", "클라이언트IP", "입력일(거래일)", "금액", "상세변경내역", "등록일시(UTC)"])
    for row in rows:
        action_code = row.get("action") or ""
        writer.writerow(
            [
                row["id"],
                ACTION_KO.get(action_code, action_code),
                safe_csv_cell(row.get("actor") or ""),
                safe_csv_cell(row.get("client_ip") or ""),
                row.get("tx_occurred_date") or "",
                row["amount"] if row.get("amount") is not None else "",
                safe_csv_cell(row.get("detail") or ""),
                row["created_at"],
            ]
        )
    return output.getvalue()


def export_transactions_pdf_bytes(
    group_name: str,
    balance_data: dict[str, Any],
    rows: list[dict[str, Any]],
) -> bytes:
    """Generate a Korean-capable PDF settlement report for the group."""
    pdf = FPDF(orientation="P", unit="mm", format="A4")
    pdf.set_auto_page_break(auto=True, margin=14)
    pdf.add_page()

    has_nanum = os.path.isfile(NANUM_REGULAR) and os.path.isfile(NANUM_BOLD)
    if has_nanum:
        pdf.add_font("Nanum", "", NANUM_REGULAR)
        pdf.add_font("Nanum", "B", NANUM_BOLD)
        font_family = "Nanum"
    else:
        font_family = "Helvetica"

    # Header bar
    pdf.set_fill_color(15, 42, 74)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font(font_family, "B", 15)
    pdf.cell(0, 11, f"ClearLedger 결산 보고서 — {group_name}", new_x="LMARGIN", new_y="NEXT", fill=True)

    pdf.set_text_color(80, 95, 115)
    pdf.set_font(font_family, "", 9)
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    pdf.cell(0, 7, f"생성 시각: {now_str}   |   조회 건수: {len(rows)}건", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)

    # Summary box
    pdf.set_fill_color(244, 247, 251)
    pdf.set_draw_color(219, 227, 238)
    pdf.set_text_color(15, 23, 42)
    pdf.set_font(font_family, "B", 10)
    summary_line = (
        f"현재 잔액: {balance_data['balance']:,}원    |    "
        f"누적 수입: +{balance_data['total_income']:,}원    |    "
        f"누적 지출: -{balance_data['total_expense']:,}원"
    )
    pdf.cell(0, 9, summary_line, border=1, new_x="LMARGIN", new_y="NEXT", fill=True)

    expense_cats = balance_data.get("expense_by_category") or {}
    if expense_cats:
        pdf.set_font(font_family, "", 8.5)
        cat_parts = [
            f"{CATEGORY_KO.get(k, k)}: {v:,}원"
            for k, v in sorted(expense_cats.items(), key=lambda x: x[1], reverse=True)
        ]
        pdf.multi_cell(0, 6, "카테고리별 지출: " + "  |  ".join(cat_parts))
    pdf.ln(3)

    # Table Header
    col_widths = [24, 16, 22, 66, 30, 32]
    headers = ["거래일", "유형", "카테고리", "제목", "금액", "작성자"]
    pdf.set_fill_color(15, 42, 74)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font(font_family, "B", 9)
    for w, h in zip(col_widths, headers):
        align = "R" if h == "금액" else "L"
        pdf.cell(w, 8, h, border=1, align=align, fill=True)
    pdf.ln()

    # Table Rows
    pdf.set_text_color(15, 23, 42)
    pdf.set_font(font_family, "", 8.5)
    for idx, row in enumerate(rows):
        if idx % 2 == 1:
            pdf.set_fill_color(248, 250, 253)
            fill = True
        else:
            fill = False
        tx_date = row.get("occurred_date") or (row.get("created_at") or "")[:10]
        tx_type_str = "수입" if row["tx_type"] == "income" else "지출"
        cat_str = CATEGORY_KO.get(row.get("category") or DEFAULT_CATEGORY, "기타")
        title_str = (row.get("title") or row.get("description") or "")[:34]
        sign = "+" if row["tx_type"] == "income" else "-"
        amount_str = f"{sign}{int(row['amount']):,}원"
        creator_str = (row.get("created_by_name") or row.get("created_by_username") or "-")[:14]

        vals = [tx_date, tx_type_str, cat_str, title_str, amount_str, creator_str]
        for w, val, h in zip(col_widths, vals, headers):
            align = "R" if h == "금액" else "L"
            pdf.cell(w, 7.5, val, border=1, align=align, fill=fill)
        pdf.ln()

    return bytes(pdf.output())
