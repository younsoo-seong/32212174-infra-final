import socket

from flask import Blueprint, g, jsonify, request
from sqlalchemy import case, func, select

from auth import get_client_ip, get_membership, require_auth, require_group_role
from config import (
    APP_VERSION,
    ASSIGNABLE_ROLES,
    MEMBER_MANAGE_ROLES,
    ROLE_AUDITOR,
    ROLE_MEMBER,
    ROLE_OWNER,
    ROLE_TREASURER,
    ROLE_VICE_OWNER,
    VALID_ROLES,
)
from errors import ConflictError, ForbiddenError, NotFoundError, ValidationError, require_json_dict
from extensions import invalidate_group_caches
from models import Group, GroupMember, SessionLocal, Transaction, User, iso_utc, record_audit_log
from storage import cleanup_receipt_file

groups_bp = Blueprint("groups", __name__)


def _validate_group_fields(payload: dict) -> tuple[str, str]:
    name = str(payload.get("name", "")).strip()
    description = str(payload.get("description", "")).strip()
    if not name or len(name) > 80:
        raise ValidationError("Group name is required (1..80 chars)")
    if len(description) > 300:
        raise ValidationError("Description must be <= 300 chars")
    return name, description


@groups_bp.get("/api/groups")
@require_auth
def list_my_groups():
    with SessionLocal() as session:
        rows = session.execute(
            select(Group, GroupMember)
            .join(GroupMember, Group.id == GroupMember.group_id)
            .where(GroupMember.user_id == g.current_user.id)
            .order_by(Group.id.desc())
        ).all()

        group_ids = [grp.id for grp, _ in rows]
        counts: dict[int, int] = {}
        balances: dict[int, int] = {}
        if group_ids:
            count_rows = session.execute(
                select(GroupMember.group_id, func.count(GroupMember.id))
                .where(GroupMember.group_id.in_(group_ids))
                .group_by(GroupMember.group_id)
            ).all()
            counts = {gid: int(cnt) for gid, cnt in count_rows}

            bal_rows = session.execute(
                select(
                    Transaction.group_id,
                    func.coalesce(
                        func.sum(
                            case(
                                (Transaction.tx_type == "income", Transaction.amount),
                                else_=-Transaction.amount,
                            )
                        ),
                        0,
                    ),
                )
                .where(Transaction.group_id.in_(group_ids))
                .group_by(Transaction.group_id)
            ).all()
            balances = {gid: int(bal or 0) for gid, bal in bal_rows}

        result = [
            {
                "id": grp.id,
                "name": grp.name,
                "description": grp.description,
                "role": member.role,
                "member_count": counts.get(grp.id, 1),
                "balance": balances.get(grp.id, 0),
                "created_at": iso_utc(grp.created_at),
            }
            for grp, member in rows
        ]
        return jsonify({"groups": result, "hostname": socket.gethostname(), "version": APP_VERSION}), 200


@groups_bp.post("/api/groups")
@require_auth
def create_group():
    name, description = _validate_group_fields(require_json_dict())

    with SessionLocal.begin() as session:
        group = Group(
            name=name,
            description=description,
            created_by=g.current_user.id,
        )
        session.add(group)
        session.flush()

        membership = GroupMember(
            group_id=group.id,
            user_id=g.current_user.id,
            role=ROLE_OWNER,
        )
        session.add(membership)
        record_audit_log(
            session,
            group_id=group.id,
            action="CREATE_GROUP",
            actor_user=g.current_user,
            client_ip=get_client_ip(),
            detail=f"Created group '{group.name}'",
        )
        session.flush()

    return jsonify(
        {
            "group": {
                "id": group.id,
                "name": group.name,
                "description": group.description,
                "role": ROLE_OWNER,
                "member_count": 1,
                "balance": 0,
                "created_at": iso_utc(group.created_at),
            }
        }
    ), 201


@groups_bp.get("/api/groups/<int:group_id>")
@require_group_role(VALID_ROLES)
def get_group_detail(group_id: int):
    group = g.current_group
    membership = g.current_membership
    return jsonify(
        {
            "group": {
                "id": group.id,
                "name": group.name,
                "description": group.description,
                "role": membership.role,
                "created_at": iso_utc(group.created_at),
            }
        }
    ), 200


@groups_bp.patch("/api/groups/<int:group_id>")
@require_group_role({ROLE_OWNER})
def update_group(group_id: int):
    name, description = _validate_group_fields(require_json_dict())

    with SessionLocal.begin() as session:
        group = session.get(Group, group_id)
        if group is None:
            raise NotFoundError("Group not found")
        group.name = name
        group.description = description
        record_audit_log(
            session,
            group_id=group_id,
            action="UPDATE_GROUP",
            actor_user=g.current_user,
            client_ip=get_client_ip(),
            detail=f"Updated group '{group.name}'",
        )
        session.flush()

    return jsonify(
        {
            "group": {
                "id": group.id,
                "name": group.name,
                "description": group.description,
                "role": g.current_membership.role,
                "created_at": iso_utc(group.created_at),
            }
        }
    ), 200


@groups_bp.delete("/api/groups/<int:group_id>")
@require_group_role({ROLE_OWNER})
def delete_group(group_id: int):
    files_to_delete: list[str] = []
    with SessionLocal.begin() as session:
        group = session.get(Group, group_id)
        if group is None:
            raise NotFoundError("Group not found")
        tx_files = session.execute(
            select(Transaction.receipt_filename, Transaction.balance_proof_filename).where(
                Transaction.group_id == group_id
            )
        ).all()
        for r_fn, bp_fn in tx_files:
            if r_fn:
                files_to_delete.append(r_fn)
            if bp_fn:
                files_to_delete.append(bp_fn)

        group_name = group.name
        session.delete(group)
        record_audit_log(
            session,
            group_id=None,
            action="DELETE_GROUP",
            actor_user=g.current_user,
            client_ip=get_client_ip(),
            detail=f"Deleted group #{group_id} '{group_name}'",
        )

    for filename in files_to_delete:
        cleanup_receipt_file(filename)
    invalidate_group_caches(group_id)
    return jsonify({"deleted_group_id": group_id}), 200


@groups_bp.get("/api/groups/<int:group_id>/members")
@require_group_role(VALID_ROLES)
def list_group_members(group_id: int):
    role_order = case(
        (GroupMember.role == ROLE_OWNER, 0),
        (GroupMember.role == ROLE_VICE_OWNER, 1),
        (GroupMember.role == ROLE_TREASURER, 2),
        (GroupMember.role == ROLE_AUDITOR, 3),
        else_=4,
    )
    with SessionLocal() as session:
        rows = session.execute(
            select(GroupMember, User)
            .join(User, GroupMember.user_id == User.id)
            .where(GroupMember.group_id == group_id)
            .order_by(role_order, User.username.asc())
        ).all()
        members = [
            {
                "user_id": user.id,
                "username": user.username,
                "name": user.name,
                "role": member.role,
                "joined_at": iso_utc(member.joined_at),
            }
            for member, user in rows
        ]
    return jsonify({"members": members, "my_role": g.current_membership.role}), 200


@groups_bp.post("/api/groups/<int:group_id>/members")
@require_group_role(MEMBER_MANAGE_ROLES)
def invite_group_member(group_id: int):
    payload = require_json_dict()
    username = str(payload.get("username", "")).strip()
    role = str(payload.get("role", ROLE_MEMBER)).strip().upper()
    if role not in ASSIGNABLE_ROLES:
        raise ValidationError("role must be 'VICE_OWNER', 'TREASURER', 'AUDITOR', or 'MEMBER'")
    if g.current_membership.role == ROLE_VICE_OWNER and role != ROLE_MEMBER:
        raise ForbiddenError("VICE_OWNER can only invite general MEMBERs")
    if not username:
        raise ValidationError("username is required")

    with SessionLocal.begin() as session:
        target_user = session.execute(
            select(User).where(User.username == username)
        ).scalar_one_or_none()
        if target_user is None:
            raise NotFoundError("Target user not found")

        if get_membership(session, group_id, target_user.id) is not None:
            raise ConflictError("User is already a member of this group")

        member = GroupMember(group_id=group_id, user_id=target_user.id, role=role)
        session.add(member)
        record_audit_log(
            session,
            group_id=group_id,
            action="INVITE_MEMBER",
            actor_user=g.current_user,
            client_ip=get_client_ip(),
            detail=f"Invited {target_user.username} as {role}",
        )
        session.flush()

    return jsonify(
        {
            "member": {
                "user_id": target_user.id,
                "username": target_user.username,
                "name": target_user.name,
                "role": member.role,
                "joined_at": iso_utc(member.joined_at),
            }
        }
    ), 201


@groups_bp.patch("/api/groups/<int:group_id>/members/<int:target_user_id>")
@require_group_role({ROLE_OWNER})
def update_member_role(group_id: int, target_user_id: int):
    payload = require_json_dict()
    new_role = str(payload.get("role", "")).strip().upper()
    if new_role not in ASSIGNABLE_ROLES:
        raise ValidationError("role must be 'VICE_OWNER', 'TREASURER', 'AUDITOR', or 'MEMBER'")

    with SessionLocal.begin() as session:
        member = get_membership(session, group_id, target_user_id)
        if member is None:
            raise NotFoundError("Member not found")
        if member.role == ROLE_OWNER:
            raise ValidationError("Cannot change the OWNER role")

        target_user = session.get(User, target_user_id)
        old_role = member.role
        member.role = new_role
        record_audit_log(
            session,
            group_id=group_id,
            action="UPDATE_ROLE",
            actor_user=g.current_user,
            client_ip=get_client_ip(),
            detail=f"Changed {target_user.username if target_user else target_user_id}: {old_role} -> {new_role}",
        )

    return jsonify(
        {
            "member": {
                "user_id": target_user_id,
                "username": target_user.username if target_user else None,
                "name": target_user.name if target_user else None,
                "role": new_role,
            }
        }
    ), 200


@groups_bp.post("/api/groups/<int:group_id>/transfer-owner")
@require_group_role({ROLE_OWNER})
def transfer_group_owner(group_id: int):
    payload = require_json_dict()
    try:
        target_user_id = int(payload.get("target_user_id"))
    except (TypeError, ValueError) as exc:
        raise ValidationError("Valid target_user_id is required") from exc

    if target_user_id == g.current_user.id:
        raise ValidationError("You are already the OWNER")

    with SessionLocal.begin() as session:
        current_owner = get_membership(session, group_id, g.current_user.id)
        target_member = get_membership(session, group_id, target_user_id)
        if target_member is None:
            raise NotFoundError("Target member not found")

        target_user = session.get(User, target_user_id)
        current_owner.role = ROLE_VICE_OWNER
        target_member.role = ROLE_OWNER
        record_audit_log(
            session,
            group_id=group_id,
            action="TRANSFER_OWNER",
            actor_user=g.current_user,
            client_ip=get_client_ip(),
            detail=f"Transferred OWNER to {target_user.username if target_user else target_user_id}",
        )

    return jsonify({"new_owner_user_id": target_user_id}), 200


@groups_bp.delete("/api/groups/<int:group_id>/members/me")
@require_group_role(VALID_ROLES)
def leave_group(group_id: int):
    if g.current_membership.role == ROLE_OWNER:
        raise ValidationError("OWNER must transfer ownership or delete the group before leaving")

    with SessionLocal.begin() as session:
        member = get_membership(session, group_id, g.current_user.id)
        if member is None:
            raise NotFoundError("Membership not found")
        session.delete(member)
        record_audit_log(
            session,
            group_id=group_id,
            action="LEAVE_GROUP",
            actor_user=g.current_user,
            client_ip=get_client_ip(),
            detail=f"{g.current_user.username} left the group",
        )

    return jsonify({"left_group_id": group_id}), 200


@groups_bp.delete("/api/groups/<int:group_id>/members/<int:target_user_id>")
@require_group_role(MEMBER_MANAGE_ROLES)
def remove_group_member(group_id: int, target_user_id: int):
    with SessionLocal.begin() as session:
        member = get_membership(session, group_id, target_user_id)
        if member is None:
            raise NotFoundError("Member not found")
        if member.role == ROLE_OWNER:
            raise ValidationError("Cannot remove the group OWNER")
        if g.current_membership.role == ROLE_VICE_OWNER and member.role != ROLE_MEMBER:
            raise ForbiddenError("VICE_OWNER can only remove general MEMBERs")

        target_user = session.get(User, target_user_id)
        session.delete(member)
        record_audit_log(
            session,
            group_id=group_id,
            action="REMOVE_MEMBER",
            actor_user=g.current_user,
            client_ip=get_client_ip(),
            detail=f"Removed {target_user.username if target_user else target_user_id}",
        )

    return jsonify({"removed_user_id": target_user_id}), 200
