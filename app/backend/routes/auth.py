from flask import Blueprint, g, jsonify, request
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from auth import create_access_token, require_auth, require_jwt_secret
from config import USERNAME_RE
from errors import AuthError, ConflictError, ValidationError, require_json_dict
from extensions import AUTH_FAILURES_TOTAL
from models import GroupMember, SessionLocal, User, serialize_user

auth_bp = Blueprint("auth", __name__)


@auth_bp.post("/api/auth/register")
def register():
    require_jwt_secret()
    payload = require_json_dict()

    username = str(payload.get("username", "")).strip()
    password = str(payload.get("password", ""))
    password_confirm = payload.get("password_confirm")
    name = str(payload.get("name", "")).strip()

    if not USERNAME_RE.match(username):
        raise ValidationError("username must be 3..32 chars (letters, digits, _, ., -)")
    if len(password) < 6 or len(password) > 128:
        raise ValidationError("password must be 6..128 chars")
    if password_confirm is not None and password != str(password_confirm):
        raise ValidationError("비밀번호와 비밀번호 확인이 일치하지 않습니다.")
    if not name or len(name) > 64:
        raise ValidationError("name is required (1..64 chars)")

    user = User(
        username=username,
        password_hash=generate_password_hash(password),
        name=name,
    )
    try:
        with SessionLocal.begin() as session:
            session.add(user)
            session.flush()
    except IntegrityError as exc:
        raise ConflictError("Username already exists") from exc

    token = create_access_token(user)
    return jsonify({"token": token, "user": serialize_user(user)}), 201


@auth_bp.post("/api/auth/login")
def login():
    require_jwt_secret()
    payload = require_json_dict()

    username = str(payload.get("username", "")).strip()
    password = str(payload.get("password", ""))

    with SessionLocal() as session:
        user = session.execute(select(User).where(User.username == username)).scalar_one_or_none()

    if user is None or not check_password_hash(user.password_hash, password):
        AUTH_FAILURES_TOTAL.labels(endpoint="login").inc()
        raise AuthError("Invalid username or password")

    token = create_access_token(user)
    return jsonify({"token": token, "user": serialize_user(user)}), 200


@auth_bp.get("/api/auth/me")
@require_auth
def me():
    return jsonify({"user": serialize_user(g.current_user)}), 200


@auth_bp.patch("/api/auth/me")
@require_auth
def update_me():
    payload = require_json_dict()
    name = str(payload.get("name", "")).strip()
    if not name or len(name) > 64:
        raise ValidationError("name is required (1..64 chars)")

    with SessionLocal.begin() as session:
        user = session.get(User, g.current_user.id)
        user.name = name
        session.flush()
        result = serialize_user(user)

    return jsonify({"user": result}), 200


@auth_bp.patch("/api/auth/password")
@require_auth
def update_password():
    payload = require_json_dict()
    current_password = str(payload.get("current_password", ""))
    new_password = str(payload.get("new_password", ""))
    new_password_confirm = payload.get("new_password_confirm")

    if len(new_password) < 6 or len(new_password) > 128:
        raise ValidationError("new_password must be 6..128 chars")
    if new_password_confirm is not None and new_password != str(new_password_confirm):
        raise ValidationError("새 비밀번호와 비밀번호 확인이 일치하지 않습니다.")

    with SessionLocal.begin() as session:
        user = session.get(User, g.current_user.id)
        if not check_password_hash(user.password_hash, current_password):
            raise AuthError("Current password is incorrect")
        user.password_hash = generate_password_hash(new_password)

    return jsonify({"message": "Password updated"}), 200


@auth_bp.get("/api/users/search")
@require_auth
def search_users():
    query = request.args.get("q", "").strip()
    group_id_raw = request.args.get("group_id", "").strip()
    existing_ids: set[int] = set()

    with SessionLocal() as session:
        if group_id_raw:
            try:
                gid = int(group_id_raw)
                rows = session.execute(
                    select(GroupMember.user_id).where(GroupMember.group_id == gid)
                ).scalars().all()
                existing_ids = set(rows)
            except ValueError:
                pass

        stmt = select(User)
        if query:
            pattern = f"%{query}%"
            stmt = stmt.where(or_(User.username.ilike(pattern), User.name.ilike(pattern)))
        users = session.execute(stmt.order_by(User.username.asc()).limit(20)).scalars().all()
        return jsonify(
            {
                "users": [
                    {
                        "id": u.id,
                        "username": u.username,
                        "name": u.name,
                        "is_member": u.id in existing_ids,
                    }
                    for u in users
                ]
            }
        ), 200
