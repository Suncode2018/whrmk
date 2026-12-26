from collections.abc import Callable
from typing import Annotated, Any, Literal
from fastapi import Depends, HTTPException, status
from sqlmodel import Session, select

from app.core.database import get_session
from app.core.security import get_current_user
from app.models.entities import User, UserMenuPermission

PermissionAction = Literal["read", "create", "update"]

MENU_DEFINITIONS: list[dict[str, Any]] = [
    {
        "key": "dashboard",
        "label": "เมนู",
        "group": "งานคลัง",
        "supports_create": False,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "orders",
        "label": "งานค้างส่ง",
        "group": "รายงาน",
        "supports_create": True,
        "supports_update": True,
        "admin_only": False,
    },
    {
        "key": "receiving",
        "label": "รับเข้า",
        "group": "งานคลัง",
        "supports_create": True,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "putaway",
        "label": "จัดเก็บ",
        "group": "งานคลัง",
        "supports_create": True,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "production_issue",
        "label": "เบิกผลิต",
        "group": "งานคลัง",
        "supports_create": True,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "outsource_issue",
        "label": "เบิกจ้างผลิต",
        "group": "งานคลัง",
        "supports_create": True,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "dispatch",
        "label": "จัดส่ง",
        "group": "งานคลัง",
        "supports_create": True,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "transfer",
        "label": "โอนย้าย",
        "group": "งานคลัง",
        "supports_create": True,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "returns",
        "label": "รับคืน / กักกัน",
        "group": "งานคลัง",
        "supports_create": True,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "cycle_count",
        "label": "นับสต็อก / ปรับยอด",
        "group": "งานคลัง",
        "supports_create": True,
        "supports_update": False,
        "admin_only": True,
    },
    {
        "key": "summary",
        "label": "สรุปสถานะคลัง",
        "group": "รายงาน",
        "supports_create": False,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "inventory",
        "label": "ยอดสต็อก",
        "group": "รายงาน",
        "supports_create": False,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "ledger",
        "label": "ประวัติสต็อก",
        "group": "รายงาน",
        "supports_create": False,
        "supports_update": False,
        "admin_only": False,
    },
    {
        "key": "products",
        "label": "ข้อมูลสินค้า",
        "group": "ข้อมูลหลัก",
        "supports_create": True,
        "supports_update": True,
        "admin_only": False,
    },
    {
        "key": "product_config",
        "label": "ตั้งค่าสูตร FG & หน่วยบรรจุ",
        "group": "ข้อมูลหลัก",
        "supports_create": True,
        "supports_update": True,
        "admin_only": False,
    },
    {
        "key": "product_images",
        "label": "รูปภาพสินค้า",
        "group": "ข้อมูลหลัก",
        "supports_create": True,
        "supports_update": True,
        "admin_only": False,
    },
    {
        "key": "warehouses",
        "label": "คลัง & ชั้นวาง",
        "group": "ข้อมูลหลัก",
        "supports_create": True,
        "supports_update": True,
        "admin_only": False,
    },
    {
        "key": "suppliers",
        "label": "คู่ค้า",
        "group": "ข้อมูลหลัก",
        "supports_create": True,
        "supports_update": True,
        "admin_only": False,
    },
    {
        "key": "clients",
        "label": "ลูกค้า",
        "group": "ข้อมูลหลัก",
        "supports_create": True,
        "supports_update": True,
        "admin_only": False,
    },
    {
        "key": "users",
        "label": "ผู้ใช้งาน",
        "group": "ข้อมูลหลัก",
        "supports_create": True,
        "supports_update": True,
        "admin_only": True,
    },
]

OPERATION_MENU_KEYS: tuple[str, ...] = (
    "receiving",
    "putaway",
    "production_issue",
    "outsource_issue",
    "dispatch",
    "transfer",
    "returns",
    "cycle_count",
)

MENU_META_MAP: dict[str, dict[str, Any]] = {m["key"]: m for m in MENU_DEFINITIONS}

DEFAULT_STAFF_PERMISSIONS: dict[str, dict[str, bool]] = {
    "dashboard": {"read": True, "create": False, "update": False},
    "orders": {"read": True, "create": False, "update": True},
    "receiving": {"read": True, "create": True, "update": False},
    "putaway": {"read": True, "create": True, "update": False},
    "production_issue": {"read": True, "create": True, "update": False},
    "outsource_issue": {"read": True, "create": True, "update": False},
    "dispatch": {"read": True, "create": True, "update": False},
    "transfer": {"read": True, "create": True, "update": False},
    "returns": {"read": True, "create": True, "update": False},
    "summary": {"read": True, "create": False, "update": False},
    "inventory": {"read": True, "create": False, "update": False},
    "ledger": {"read": True, "create": False, "update": False},
    "clients": {"read": True, "create": False, "update": False},
    "products": {"read": True, "create": False, "update": False},
    "product_config": {"read": True, "create": False, "update": False},
    "product_images": {"read": True, "create": False, "update": False},
    "warehouses": {"read": True, "create": False, "update": False},
    "suppliers": {"read": True, "create": False, "update": False},
}


def build_admin_permissions() -> dict[str, dict[str, bool]]:
    return {
        m["key"]: {
            "read": True,
            "create": bool(m["supports_create"]),
            "update": bool(m["supports_update"]),
        }
        for m in MENU_DEFINITIONS
    }


def _extract_flag(entry: Any, name: str) -> bool:
    if entry is None:
        return False
    if isinstance(entry, dict):
        return bool(entry.get(name, False))
    return bool(getattr(entry, name, False))


def normalize_cru_permissions(
    raw: dict[str, Any] | None,
) -> dict[str, dict[str, bool]]:
    """Enforce menu capabilities, strip admin-only menus, and apply CRU cascade rules."""
    result: dict[str, dict[str, bool]] = {}
    if not raw:
        return result

    for menu_key, entry in raw.items():
        meta = MENU_META_MAP.get(menu_key)
        if not meta or meta["admin_only"]:
            continue

        can_read = _extract_flag(entry, "read")
        can_create = _extract_flag(entry, "create") if meta["supports_create"] else False
        can_update = _extract_flag(entry, "update") if meta["supports_update"] else False

        # Cascade rules: C/U requires R
        if can_create or can_update:
            can_read = True
        if not can_read:
            can_create = False
            can_update = False

        if can_read:
            result[menu_key] = {
                "read": True,
                "create": can_create,
                "update": can_update,
            }

    return result


def get_user_permissions(session: Session, user: User) -> dict[str, dict[str, bool]]:
    if user.role == "admin":
        return build_admin_permissions()

    rows = session.exec(
        select(UserMenuPermission).where(UserMenuPermission.user_id == user.id)
    ).all()
    perms: dict[str, dict[str, bool]] = {}
    for row in rows:
        meta = MENU_META_MAP.get(row.menu_key)
        if not meta or meta["admin_only"] or not row.can_read:
            continue
        perms[row.menu_key] = {
            "read": True,
            "create": bool(row.can_create and meta["supports_create"]),
            "update": bool(row.can_update and meta["supports_update"]),
        }
    return perms


def set_user_permissions(
    session: Session,
    user_id: int,
    raw_perms: dict[str, Any] | None,
) -> dict[str, dict[str, bool]]:
    normalized = normalize_cru_permissions(raw_perms)

    existing = session.exec(
        select(UserMenuPermission).where(UserMenuPermission.user_id == user_id)
    ).all()
    for row in existing:
        session.delete(row)
    session.flush()

    for menu_key, flags in normalized.items():
        session.add(
            UserMenuPermission(
                user_id=user_id,
                menu_key=menu_key,
                can_read=flags["read"],
                can_create=flags["create"],
                can_update=flags["update"],
            )
        )
    session.flush()
    return normalized


def summarize_permissions(perms: dict[str, dict[str, bool]]) -> str:
    if not perms:
        return "none"
    parts: list[str] = []
    for key in sorted(perms.keys()):
        flags = perms[key]
        letters = (
            ("C" if flags.get("create") else "")
            + ("R" if flags.get("read") else "")
            + ("U" if flags.get("update") else "")
        )
        parts.append(f"{key}:{letters}")
    return ",".join(parts)


def _has_permission(
    session: Session,
    user: User,
    menu_key: str,
    action: PermissionAction,
) -> bool:
    if user.role == "admin":
        return True
    meta = MENU_META_MAP.get(menu_key)
    if not meta or meta["admin_only"]:
        return False

    row = session.exec(
        select(UserMenuPermission).where(
            UserMenuPermission.user_id == user.id,
            UserMenuPermission.menu_key == menu_key,
        )
    ).first()
    if not row or not row.can_read:
        return False
    if action == "read":
        return True
    if action == "create":
        return bool(row.can_create and meta["supports_create"])
    if action == "update":
        return bool(row.can_update and meta["supports_update"])
    return False


def has_any_permission(
    session: Session,
    user: User,
    menu_keys: tuple[str, ...],
    action: PermissionAction = "read",
) -> bool:
    if user.role == "admin":
        return True
    return any(_has_permission(session, user, key, action) for key in menu_keys)


ACTION_LABELS = {
    "read": "ดูข้อมูล",
    "create": "สร้าง/เพิ่มรายการ",
    "update": "แก้ไขข้อมูล",
}


def require_permission(
    menu_key: str,
    action: PermissionAction = "read",
) -> Callable[..., User]:
    def _checker(
        current_user: Annotated[User, Depends(get_current_user)],
        session: Annotated[Session, Depends(get_session)],
    ) -> User:
        if not _has_permission(session, current_user, menu_key, action):
            menu_label = MENU_META_MAP.get(menu_key, {}).get("label", menu_key)
            action_label = ACTION_LABELS.get(action, action)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"คุณไม่มีสิทธิ์ '{action_label}' ในเมนู '{menu_label}' กรุณาติดต่อผู้ดูแลระบบ (Admin)",
            )
        return current_user

    return _checker


def require_any_read(*menu_keys: str) -> Callable[..., User]:
    def _checker(
        current_user: Annotated[User, Depends(get_current_user)],
        session: Annotated[Session, Depends(get_session)],
    ) -> User:
        if current_user.role == "admin":
            return current_user
        for key in menu_keys:
            if _has_permission(session, current_user, key, "read"):
                return current_user
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="คุณไม่มีสิทธิ์เข้าถึงข้อมูลในส่วนนี้ กรุณาติดต่อผู้ดูแลระบบ (Admin)",
        )

    return _checker
