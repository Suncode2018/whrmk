import json
import logging
import re
import secrets
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from sqlalchemy import func
from sqlmodel import Session, select

from app.core.audit import log_security_event
from app.core.config import GOOGLE_CLIENT_ID, IS_PRODUCTION, MIN_PASSWORD_LENGTH
from app.core.database import get_session
from app.core.permissions import (
    DEFAULT_STAFF_PERMISSIONS,
    MENU_DEFINITIONS,
    get_user_permissions,
    set_user_permissions,
    summarize_permissions,
)
from app.core.rate_limit import extract_client_ip, login_rate_limiter
from app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_admin,
    verify_password_constant_time,
)
from app.models.entities import User, UserMenuPermission
from app.schemas.api_schemas import (
    GoogleAuthConfigResponse,
    GoogleDevTestLoginRequest,
    GoogleLoginRequest,
    LoginRequest,
    MenuDefinitionRead,
    MenuPermissionFlags,
    SearchHistoryEntry,
    TokenResponse,
    UserApproveRequest,
    UserCreate,
    UserPermissionsUpdate,
    UserRead,
    UserUiPreferences,
    UserUiPreferencesUpdate,
    UserUpdate,
)

router = APIRouter(tags=["Auth & Users"])

VALID_THEMES = {"light", "blue", "dark"}
VALID_PINNABLE_PATHS = {
    "/receiving",
    "/putaway",
    "/production-issue",
    "/outsource-issue",
    "/dispatch",
    "/transfer",
    "/returns",
    "/cycle-count",
    "/summary",
    "/orders",
    "/inventory",
    "/ledger",
    "/products",
    "/linked-products",
    "/warehouses",
    "/suppliers",
    "/clients",
    "/users",
}

VALID_SEARCH_SCOPES = {
    "products",
    "inventory",
    "suppliers",
    "clients",
    "receiving",
    "ledger",
    "orders",
}
MAX_SEARCH_HISTORY_ITEMS = 12


def _normalize_search_history_list(entries: list[object]) -> list[dict[str, object]]:
    by_key: dict[str, dict[str, object]] = {}
    for item in entries:
        if isinstance(item, SearchHistoryEntry):
            raw_q = item.query
            res_cnt = item.resultCount
            pinned = bool(item.pinned)
            ts = int(item.lastUsedAt)
        elif isinstance(item, dict):
            raw_q_obj = item.get("query")
            if not isinstance(raw_q_obj, str):
                continue
            raw_q = raw_q_obj
            rc_obj = item.get("resultCount")
            res_cnt = (
                int(rc_obj)
                if isinstance(rc_obj, (int, float)) and not isinstance(rc_obj, bool) and rc_obj >= 0
                else None
            )
            pinned = bool(item.get("pinned", False))
            ts_obj = item.get("lastUsedAt")
            if not isinstance(ts_obj, (int, float)) or isinstance(ts_obj, bool) or ts_obj < 0:
                continue
            ts = int(ts_obj)
        else:
            continue

        cleaned = raw_q.strip()[:120]
        if len(cleaned) < 2:
            continue
        low = cleaned.lower()
        existing = by_key.get(low)
        if existing is None:
            entry_dict: dict[str, object] = {
                "query": cleaned,
                "pinned": pinned,
                "lastUsedAt": ts,
            }
            if res_cnt is not None:
                entry_dict["resultCount"] = res_cnt
            by_key[low] = entry_dict
        else:
            prev_ts = int(existing["lastUsedAt"])  # type: ignore[arg-type]
            prev_pinned = bool(existing["pinned"])
            if ts >= prev_ts:
                existing["query"] = cleaned
                existing["lastUsedAt"] = ts
                if res_cnt is not None:
                    existing["resultCount"] = res_cnt
            existing["pinned"] = prev_pinned or pinned

    items = list(by_key.values())
    pinned_items = sorted(
        [x for x in items if x["pinned"]],
        key=lambda x: int(x["lastUsedAt"]),  # type: ignore[arg-type]
        reverse=True,
    )
    unpinned_items = sorted(
        [x for x in items if not x["pinned"]],
        key=lambda x: int(x["lastUsedAt"]),  # type: ignore[arg-type]
        reverse=True,
    )
    return (pinned_items + unpinned_items)[:MAX_SEARCH_HISTORY_ITEMS]


def _parse_search_history(raw: object) -> Optional[dict[str, list[SearchHistoryEntry]]]:
    if not isinstance(raw, dict):
        return None
    out: dict[str, list[SearchHistoryEntry]] = {}
    for scope, val in raw.items():
        if not isinstance(scope, str) or scope not in VALID_SEARCH_SCOPES:
            continue
        if not isinstance(val, list):
            continue
        norm = _normalize_search_history_list(val)
        out[scope] = [SearchHistoryEntry(**d) for d in norm]
    return out


def _normalize_pinned_menus(paths: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for raw in paths:
        if not isinstance(raw, str):
            continue
        cleaned = raw.strip()
        if cleaned in VALID_PINNABLE_PATHS and cleaned not in seen:
            seen.add(cleaned)
            out.append(cleaned)
    return out


def _parse_ui_preferences(raw: Optional[str]) -> UserUiPreferences:
    if not raw:
        return UserUiPreferences()
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        return UserUiPreferences()
    if not isinstance(parsed, dict):
        return UserUiPreferences()

    pinned_raw = parsed.get("pinned_menus")
    pinned: Optional[list[str]] = (
        _normalize_pinned_menus(pinned_raw) if isinstance(pinned_raw, list) else None
    )
    theme_raw = parsed.get("theme")
    theme: Optional[str] = None
    if isinstance(theme_raw, str):
        t = theme_raw.strip().lower()
        if t in VALID_THEMES:
            theme = t
    return UserUiPreferences(
        pinned_menus=pinned,
        theme=theme,
        search_history=_parse_search_history(parsed.get("search_history")),
    )


def _build_user_read(session: Session, user: User) -> UserRead:
    raw_perms = get_user_permissions(session, user)
    perms = {k: MenuPermissionFlags(**v) for k, v in raw_perms.items()}
    return UserRead(
        id=user.id,  # type: ignore[arg-type]
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        approval_status=user.approval_status,
        is_active=user.is_active,
        created_at=user.created_at,
        permissions=perms,
        ui_preferences=_parse_ui_preferences(user.ui_preferences),
    )


def _authenticate(
    session: Session, username: str, password: str, client_ip: str = "unknown"
) -> TokenResponse:
    cleaned_username = username.strip()
    try:
        login_rate_limiter.check_allowed(client_ip, cleaned_username)
    except HTTPException:
        log_security_event(
            "LOGIN_RATE_LIMITED",
            actor=cleaned_username or "empty",
            client_ip=client_ip,
            level=logging.WARNING,
        )
        raise

    user = session.exec(select(User).where(User.username == cleaned_username)).first()
    valid_pw = verify_password_constant_time(
        password, user.password_hash if user else None
    )

    if not user or not valid_pw:
        login_rate_limiter.record_failure(client_ip, cleaned_username)
        log_security_event(
            "LOGIN_FAILED",
            actor=cleaned_username or "empty",
            client_ip=client_ip,
            level=logging.WARNING,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง",
        )
    if user.approval_status == "PENDING":
        login_rate_limiter.record_failure(client_ip, cleaned_username)
        log_security_event(
            "LOGIN_GOOGLE_PENDING",
            actor=user.username,
            client_ip=client_ip,
            level=logging.WARNING,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="บัญชีของคุณอยู่ระหว่างรอผู้ดูแลระบบ (Admin) อนุมัติ กรุณาติดต่อผู้ดูแลระบบ",
        )
    if user.approval_status == "REJECTED":
        login_rate_limiter.record_failure(client_ip, cleaned_username)
        log_security_event(
            "LOGIN_GOOGLE_REJECTED",
            actor=user.username,
            client_ip=client_ip,
            level=logging.WARNING,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="คำขอเข้าใช้งานของบัญชีนี้ถูกปฏิเสธ กรุณาติดต่อผู้ดูแลระบบ",
        )
    if not user.is_active:
        login_rate_limiter.record_failure(client_ip, cleaned_username)
        log_security_event(
            "LOGIN_INACTIVE_USER",
            actor=user.username,
            client_ip=client_ip,
            level=logging.WARNING,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="บัญชีผู้ใช้นี้ถูกระงับการใช้งาน",
        )

    login_rate_limiter.record_success(client_ip, cleaned_username)
    log_security_event(
        "LOGIN_SUCCESS",
        actor=user.username,
        client_ip=client_ip,
        detail=f"role={user.role}",
    )

    token = create_access_token(
        subject=user.username,
        user_id=user.id,  # type: ignore[arg-type]
        role=user.role,
        token_version=user.token_version,
    )
    return TokenResponse(
        access_token=token,
        user=_build_user_read(session, user),
    )


@router.post("/api/auth/login", response_model=TokenResponse)
def login_json(
    payload: LoginRequest,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
) -> TokenResponse:
    return _authenticate(
        session, payload.username, payload.password, extract_client_ip(request)
    )


@router.post("/api/auth/token")
def login_oauth_form(
    form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
    request: Request,
    session: Annotated[Session, Depends(get_session)],
) -> dict:
    resp = _authenticate(
        session, form_data.username, form_data.password, extract_client_ip(request)
    )
    return {"access_token": resp.access_token, "token_type": "bearer"}


def _normalize_email(raw: str | None) -> str | None:
    if raw is None:
        return None
    cleaned = raw.strip().lower()
    return cleaned if cleaned else None


def _generate_unique_username(session: Session, email: str) -> str:
    local_part = email.split("@", 1)[0].lower()
    base = re.sub(r"[^a-z0-9._-]", "_", local_part).strip("._-") or "google_user"
    base = base[:50]
    candidate = base
    suffix = 2
    while session.exec(select(User).where(User.username == candidate)).first():
        candidate = f"{base[:45]}_{suffix}"
        suffix += 1
    return candidate


def _issue_google_session(
    session: Session,
    email: str,
    google_sub: str | None,
    client_ip: str,
    *,
    full_name: str | None = None,
    is_dev_test: bool = False,
) -> TokenResponse:
    cleaned_email = email.strip().lower()
    try:
        login_rate_limiter.check_allowed(client_ip, cleaned_email)
    except HTTPException:
        log_security_event(
            "LOGIN_RATE_LIMITED",
            actor=cleaned_email or "empty",
            client_ip=client_ip,
            detail="provider=google_dev_test" if is_dev_test else "provider=google",
            level=logging.WARNING,
        )
        raise

    user: User | None = None
    if google_sub and not is_dev_test:
        user = session.exec(select(User).where(User.google_sub == google_sub)).first()
    if not user:
        user = session.exec(
            select(User).where(func.lower(User.email) == cleaned_email)
        ).first()

    if not user:
        # Auto-create a PENDING access request; NEVER grant access or issue JWT until Admin approves.
        new_username = _generate_unique_username(session, cleaned_email)
        display_name = (full_name or "").strip() or cleaned_email.split("@", 1)[0]
        pending_user = User(
            username=new_username,
            email=cleaned_email,
            google_sub=google_sub if (google_sub and not is_dev_test) else None,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            full_name=display_name[:120],
            role="staff",
            approval_status="PENDING",
            is_active=False,
            token_version=1,
        )
        session.add(pending_user)
        session.commit()
        session.refresh(pending_user)

        log_security_event(
            "LOGIN_GOOGLE_PENDING_CREATED",
            actor=pending_user.username,
            client_ip=client_ip,
            target=cleaned_email,
            detail="mode=dev_test" if is_dev_test else "mode=oauth",
            level=logging.WARNING,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="ส่งคำขอเข้าใช้งานด้วยบัญชี Google เรียบร้อยแล้ว กรุณารอผู้ดูแลระบบ (Admin) อนุมัติก่อนเข้าใช้งาน",
        )

    if user.approval_status == "PENDING":
        log_security_event(
            "LOGIN_GOOGLE_PENDING",
            actor=user.username,
            client_ip=client_ip,
            target=cleaned_email,
            level=logging.WARNING,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="บัญชีของคุณอยู่ระหว่างรอผู้ดูแลระบบ (Admin) อนุมัติ กรุณาติดต่อผู้ดูแลระบบ",
        )

    if user.approval_status == "REJECTED":
        log_security_event(
            "LOGIN_GOOGLE_REJECTED",
            actor=user.username,
            client_ip=client_ip,
            target=cleaned_email,
            level=logging.WARNING,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="คำขอเข้าใช้งานของบัญชีนี้ถูกปฏิเสธ กรุณาติดต่อผู้ดูแลระบบ",
        )

    if not user.is_active:
        login_rate_limiter.record_failure(client_ip, cleaned_email)
        log_security_event(
            "LOGIN_INACTIVE_USER",
            actor=user.username,
            client_ip=client_ip,
            detail="provider=google",
            level=logging.WARNING,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="บัญชีผู้ใช้นี้ถูกระงับการใช้งาน",
        )

    if google_sub and not user.google_sub and not is_dev_test:
        existing_sub = session.exec(
            select(User).where(User.google_sub == google_sub)
        ).first()
        if not existing_sub:
            user.google_sub = google_sub
            session.add(user)
            session.commit()
            session.refresh(user)

    login_rate_limiter.record_success(client_ip, cleaned_email)
    log_security_event(
        "LOGIN_GOOGLE_DEV_TEST" if is_dev_test else "LOGIN_GOOGLE_SUCCESS",
        actor=user.username,
        client_ip=client_ip,
        target=cleaned_email,
        detail=f"role={user.role}",
    )

    token = create_access_token(
        subject=user.username,
        user_id=user.id,  # type: ignore[arg-type]
        role=user.role,
        token_version=user.token_version,
    )
    return TokenResponse(
        access_token=token,
        user=_build_user_read(session, user),
    )


@router.get("/api/auth/google/config", response_model=GoogleAuthConfigResponse)
def get_google_auth_config() -> GoogleAuthConfigResponse:
    return GoogleAuthConfigResponse(
        enabled=bool(GOOGLE_CLIENT_ID),
        client_id=GOOGLE_CLIENT_ID or None,
        dev_test_enabled=not IS_PRODUCTION,
    )


@router.post("/api/auth/google", response_model=TokenResponse)
def login_google(
    payload: GoogleLoginRequest,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
) -> TokenResponse:
    client_ip = extract_client_ip(request)
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ยังไม่ได้ตั้งค่า GOOGLE_CLIENT_ID บนเซิร์ฟเวอร์",
        )

    try:
        id_info = google_id_token.verify_oauth2_token(
            payload.id_token,
            google_requests.Request(),
            GOOGLE_CLIENT_ID,
        )
    except ValueError as exc:
        log_security_event(
            "LOGIN_GOOGLE_INVALID_TOKEN",
            actor="anonymous",
            client_ip=client_ip,
            level=logging.WARNING,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="โทเคน Google ไม่ถูกต้องหรือหมดอายุ",
        ) from exc

    email = id_info.get("email")
    email_verified = id_info.get("email_verified")
    google_sub = id_info.get("sub")

    if not email or not email_verified:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="อีเมล Google นี้ยังไม่ได้รับการยืนยัน (email_verified)",
        )

    return _issue_google_session(
        session,
        email=email,
        google_sub=google_sub,
        client_ip=client_ip,
        full_name=id_info.get("name"),
        is_dev_test=False,
    )


@router.post("/api/auth/google/dev-test", response_model=TokenResponse)
def login_google_dev_test(
    payload: GoogleDevTestLoginRequest,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
) -> TokenResponse:
    if IS_PRODUCTION:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")

    cleaned_email = _normalize_email(payload.email)
    if not cleaned_email or "@" not in cleaned_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="กรุณาระบุอีเมลให้ถูกต้อง",
        )

    return _issue_google_session(
        session,
        email=cleaned_email,
        google_sub=f"dev-google-{cleaned_email}",
        client_ip=extract_client_ip(request),
        full_name=payload.full_name,
        is_dev_test=True,
    )


@router.get("/api/auth/menus", response_model=list[MenuDefinitionRead])
def list_menu_definitions(
    _user: Annotated[User, Depends(get_current_user)],
) -> list[MenuDefinitionRead]:
    return [MenuDefinitionRead(**m) for m in MENU_DEFINITIONS]


@router.get("/api/auth/me", response_model=UserRead)
def get_me(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[Session, Depends(get_session)],
) -> UserRead:
    return _build_user_read(session, current_user)


@router.put("/api/auth/me/preferences", response_model=UserUiPreferences)
def update_my_preferences(
    payload: UserUiPreferencesUpdate,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[Session, Depends(get_session)],
) -> UserUiPreferences:
    existing = _parse_ui_preferences(current_user.ui_preferences)
    existing_sh_dict: Optional[dict[str, list[dict[str, object]]]] = None
    if existing.search_history is not None:
        existing_sh_dict = {
            scope: [e.model_dump(exclude_none=True) for e in entries]
            for scope, entries in existing.search_history.items()
        }
    data: dict[str, object] = {
        "pinned_menus": existing.pinned_menus,
        "theme": existing.theme,
        "search_history": existing_sh_dict,
    }
    if "pinned_menus" in payload.model_fields_set:
        if payload.pinned_menus is None:
            data["pinned_menus"] = None
        else:
            data["pinned_menus"] = _normalize_pinned_menus(payload.pinned_menus)
    if "theme" in payload.model_fields_set:
        if payload.theme is None:
            data["theme"] = None
        else:
            t = payload.theme.strip().lower()
            if t not in VALID_THEMES:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="ธีมที่เลือกไม่ถูกต้อง (ต้องเป็น light, blue หรือ dark)",
                )
            data["theme"] = t
    if "search_history" in payload.model_fields_set:
        if payload.search_history is None:
            data["search_history"] = None
        else:
            merged: dict[str, list[dict[str, object]]] = dict(existing_sh_dict or {})
            for scope, entries in payload.search_history.items():
                if scope not in VALID_SEARCH_SCOPES:
                    continue
                merged[scope] = _normalize_search_history_list(list(entries))
            data["search_history"] = merged

    current_user.ui_preferences = json.dumps(data, ensure_ascii=False)
    session.add(current_user)
    session.commit()
    session.refresh(current_user)
    return _parse_ui_preferences(current_user.ui_preferences)


@router.get("/api/users", response_model=list[UserRead])
def list_users(
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> list[UserRead]:
    users = session.exec(select(User).order_by(User.id)).all()
    return [_build_user_read(session, u) for u in users]


@router.post("/api/users", response_model=UserRead, status_code=201)
def create_user(
    payload: UserCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> UserRead:
    uname = payload.username.strip()
    email = _normalize_email(payload.email)
    if len(payload.password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"รหัสผ่านต้องมีความยาวอย่างน้อย {MIN_PASSWORD_LENGTH} ตัวอักษร",
        )
    if session.exec(select(User).where(User.username == uname)).first():
        raise HTTPException(status_code=400, detail="ชื่อผู้ใช้งาน (Username) นี้มีในระบบแล้ว")
    if email and session.exec(select(User).where(func.lower(User.email) == email)).first():
        raise HTTPException(status_code=400, detail="อีเมล Google นี้ถูกผูกกับบัญชีอื่นแล้ว")
    if payload.role not in ("admin", "staff"):
        raise HTTPException(status_code=400, detail="บทบาทต้องเป็น admin หรือ staff เท่านั้น")

    user = User(
        username=uname,
        email=email,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        role=payload.role,
        is_active=payload.is_active,
        token_version=1,
    )
    session.add(user)
    session.flush()
    if user.role != "admin":
        initial_perms = (
            payload.permissions
            if payload.permissions is not None
            else DEFAULT_STAFF_PERMISSIONS
        )
        set_user_permissions(session, user.id, initial_perms)  # type: ignore[arg-type]
    session.commit()
    session.refresh(user)

    log_security_event(
        "USER_CREATED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=user.username,
        detail=f"role={user.role}",
    )
    return _build_user_read(session, user)


@router.post("/api/users/{user_id}/approve", response_model=UserRead)
def approve_user(
    user_id: int,
    payload: UserApproveRequest,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> UserRead:
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="ไม่พบผู้ใช้งาน")
    if payload.role not in ("admin", "staff"):
        raise HTTPException(status_code=400, detail="บทบาทต้องเป็น admin หรือ staff")

    user.approval_status = "APPROVED"
    user.is_active = True
    user.role = payload.role
    if user.role != "admin":
        if payload.permissions is not None:
            set_user_permissions(session, user.id, payload.permissions)  # type: ignore[arg-type]
        else:
            existing_perm = session.exec(
                select(UserMenuPermission).where(UserMenuPermission.user_id == user.id)
            ).first()
            if not existing_perm:
                set_user_permissions(session, user.id, DEFAULT_STAFF_PERMISSIONS)  # type: ignore[arg-type]
    user.token_version += 1
    session.add(user)
    session.commit()
    session.refresh(user)

    log_security_event(
        "USER_APPROVED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=user.username,
        detail=f"role={user.role}",
    )
    return _build_user_read(session, user)


@router.post("/api/users/{user_id}/reject", response_model=UserRead)
def reject_user(
    user_id: int,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> UserRead:
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="ไม่พบผู้ใช้งาน")
    if user.id == current_admin.id:
        raise HTTPException(status_code=400, detail="ไม่สามารถปฏิเสธบัญชีของตนเองได้")

    user.approval_status = "REJECTED"
    user.is_active = False
    user.token_version += 1
    session.add(user)
    session.commit()
    session.refresh(user)

    log_security_event(
        "USER_REJECTED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=user.username,
    )
    return _build_user_read(session, user)


@router.patch("/api/users/{user_id}", response_model=UserRead)
def update_user(
    user_id: int,
    payload: UserUpdate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> UserRead:
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="ไม่พบผู้ใช้งาน")

    if user.id == current_admin.id:
        if payload.is_active is False:
            raise HTTPException(status_code=400, detail="ไม่สามารถระงับบัญชีของตนเองได้")
        if payload.role and payload.role != "admin":
            raise HTTPException(status_code=400, detail="ไม่สามารถลดระดับสิทธิ์ของตนเองได้")

    revoke_session = False
    changes: list[str] = []

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
        changes.append("full_name")
    if "email" in payload.model_fields_set:
        new_email = _normalize_email(payload.email)
        if new_email:
            dup_email = session.exec(
                select(User).where(func.lower(User.email) == new_email, User.id != user_id)
            ).first()
            if dup_email:
                raise HTTPException(
                    status_code=400, detail="อีเมล Google นี้ถูกผูกกับบัญชีอื่นแล้ว"
                )
        if new_email != user.email:
            user.email = new_email
            user.google_sub = None
            revoke_session = True
            changes.append("email")
    if payload.role is not None:
        if payload.role not in ("admin", "staff"):
            raise HTTPException(status_code=400, detail="บทบาทต้องเป็น admin หรือ staff")
        if payload.role != user.role:
            user.role = payload.role
            revoke_session = True
            changes.append(f"role={user.role}")
    if payload.is_active is not None and payload.is_active != user.is_active:
        user.is_active = payload.is_active
        revoke_session = True
        changes.append(f"is_active={user.is_active}")
    if payload.password:
        if len(payload.password) < MIN_PASSWORD_LENGTH:
            raise HTTPException(
                status_code=400,
                detail=f"รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย {MIN_PASSWORD_LENGTH} ตัวอักษร",
            )
        user.password_hash = hash_password(payload.password)
        revoke_session = True
        changes.append("password_reset")

    if payload.permissions is not None and user.role != "admin":
        set_user_permissions(session, user.id, payload.permissions)  # type: ignore[arg-type]
        revoke_session = True
        changes.append("permissions")

    if revoke_session:
        user.token_version += 1

    session.add(user)
    session.commit()
    session.refresh(user)

    log_security_event(
        "USER_UPDATED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=user.username,
        detail=",".join(changes) if changes else "no_change",
    )
    return _build_user_read(session, user)


@router.patch("/api/users/{user_id}/permissions", response_model=UserRead)
def update_user_permissions(
    user_id: int,
    payload: UserPermissionsUpdate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> UserRead:
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="ไม่พบผู้ใช้งาน")
    if user.role == "admin":
        raise HTTPException(
            status_code=400,
            detail="ผู้ดูแลระบบ (Admin) ได้รับสิทธิ์ครบทุกเมนูอัตโนมัติ",
        )

    normalized = set_user_permissions(session, user.id, payload.permissions)  # type: ignore[arg-type]
    user.token_version += 1
    session.add(user)
    session.commit()
    session.refresh(user)

    log_security_event(
        "USER_PERMISSIONS_UPDATED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=user.username,
        detail=summarize_permissions(normalized),
    )
    return _build_user_read(session, user)


@router.post("/api/users/{user_id}/approve", response_model=UserRead)
def approve_user(
    user_id: int,
    payload: UserApproveRequest,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> UserRead:
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="ไม่พบผู้ใช้งาน")
    if payload.role not in ("admin", "staff"):
        raise HTTPException(status_code=400, detail="บทบาทต้องเป็น admin หรือ staff")

    user.approval_status = "APPROVED"
    user.is_active = True
    user.role = payload.role
    if user.role != "admin":
        if payload.permissions is not None:
            set_user_permissions(session, user.id, payload.permissions)  # type: ignore[arg-type]
        else:
            existing_perm = session.exec(
                select(UserMenuPermission).where(UserMenuPermission.user_id == user.id)
            ).first()
            if not existing_perm:
                set_user_permissions(session, user.id, DEFAULT_STAFF_PERMISSIONS)  # type: ignore[arg-type]
    user.token_version += 1
    session.add(user)
    session.commit()
    session.refresh(user)

    log_security_event(
        "USER_APPROVED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=user.username,
        detail=f"role={user.role}",
    )
    return _build_user_read(session, user)


@router.post("/api/users/{user_id}/reject", response_model=UserRead)
def reject_user(
    user_id: int,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> UserRead:
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="ไม่พบผู้ใช้งาน")
    if user.id == current_admin.id:
        raise HTTPException(status_code=400, detail="ไม่สามารถปฏิเสธบัญชีของตนเองได้")

    user.approval_status = "REJECTED"
    user.is_active = False
    user.token_version += 1
    session.add(user)
    session.commit()
    session.refresh(user)

    log_security_event(
        "USER_REJECTED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=user.username,
    )
    return _build_user_read(session, user)
