from datetime import datetime, timedelta, timezone
from functools import wraps
from typing import Any

import jwt
from flask import g, request
from sqlalchemy import select

from config import JWT_EXP_SECONDS, JWT_SECRET, MIN_JWT_SECRET_BYTES
from errors import AuthError, ForbiddenError, NotFoundError, ServiceUnavailableError
from extensions import AUTH_FAILURES_TOTAL
from models import Group, GroupMember, SessionLocal, User


def get_client_ip() -> str:
    forwarded_for = request.headers.get("X-Forwarded-For", "").strip()
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()[:64]
    return (request.remote_addr or "unknown")[:64]


def require_jwt_secret() -> str:
    if not JWT_SECRET:
        raise ServiceUnavailableError("Server JWT_SECRET is not configured")
    if len(JWT_SECRET.encode("utf-8")) < MIN_JWT_SECRET_BYTES:
        raise ServiceUnavailableError(
            f"Server JWT_SECRET must be at least {MIN_JWT_SECRET_BYTES} bytes for HS256 security"
        )
    return JWT_SECRET


def create_access_token(user: User) -> str:
    secret = require_jwt_secret()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.id),
        "username": user.username,
        "name": user.name,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=JWT_EXP_SECONDS)).timestamp()),
    }
    return jwt.encode(payload, secret, algorithm="HS256")


def decode_access_token(token: str) -> dict[str, Any]:
    secret = require_jwt_secret()
    return jwt.decode(token, secret, algorithms=["HS256"])


def get_membership(session, group_id: int, user_id: int) -> GroupMember | None:
    return session.execute(
        select(GroupMember).where(
            GroupMember.group_id == group_id,
            GroupMember.user_id == user_id,
        )
    ).scalar_one_or_none()


def require_auth(fn):
    """Validate Bearer JWT statelessly so multiple web nodes share auth."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        require_jwt_secret()
        auth_header = request.headers.get("Authorization", "").strip()
        if not auth_header.startswith("Bearer "):
            AUTH_FAILURES_TOTAL.labels(endpoint=request.endpoint or request.path).inc()
            raise AuthError("Authentication required")

        token = auth_header[len("Bearer ") :].strip()
        try:
            claims = decode_access_token(token)
            user_id = int(claims["sub"])
        except (jwt.PyJWTError, KeyError, ValueError) as exc:
            AUTH_FAILURES_TOTAL.labels(endpoint=request.endpoint or request.path).inc()
            raise AuthError("Invalid or expired token") from exc

        with SessionLocal() as session:
            user = session.get(User, user_id)
            if user is None:
                AUTH_FAILURES_TOTAL.labels(endpoint=request.endpoint or request.path).inc()
                raise AuthError("User not found")
            g.current_user = user

        return fn(*args, **kwargs)

    return wrapper


def require_group_role(allowed_roles: set[str]):
    """Ensure the authenticated user belongs to the group with an allowed role."""

    def decorator(fn):
        @wraps(fn)
        @require_auth
        def wrapper(group_id: int, *args, **kwargs):
            with SessionLocal() as session:
                group = session.get(Group, group_id)
                if group is None:
                    raise NotFoundError("Group not found")
                membership = get_membership(session, group_id, g.current_user.id)
                if membership is None or membership.role not in allowed_roles:
                    AUTH_FAILURES_TOTAL.labels(endpoint=request.endpoint or request.path).inc()
                    raise ForbiddenError("Forbidden: insufficient group role")
                g.current_group = group
                g.current_membership = membership
            return fn(group_id=group_id, *args, **kwargs)

        return wrapper

    return decorator
