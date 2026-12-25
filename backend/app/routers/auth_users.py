import logging
from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlmodel import Session, select

from app.core.audit import log_security_event
from app.core.config import MIN_PASSWORD_LENGTH
from app.core.database import get_session
from app.core.rate_limit import extract_client_ip, login_rate_limiter
from app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_admin,
    verify_password_constant_time,
)
from app.models.entities import User
from app.schemas.api_schemas import (
    LoginRequest,
    TokenResponse,
    UserCreate,
    UserRead,
    UserUpdate,
)

router = APIRouter(tags=["Auth & Users"])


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
        user=UserRead.model_validate(user, from_attributes=True),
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


@router.get("/api/auth/me", response_model=UserRead)
def get_me(
    current_user: Annotated[User, Depends(get_current_user)],
) -> UserRead:
    return UserRead.model_validate(current_user, from_attributes=True)


@router.get("/api/users", response_model=list[UserRead])
def list_users(
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> list[UserRead]:
    users = session.exec(select(User).order_by(User.id)).all()
    return [UserRead.model_validate(u, from_attributes=True) for u in users]


@router.post("/api/users", response_model=UserRead, status_code=201)
def create_user(
    payload: UserCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> UserRead:
    uname = payload.username.strip()
    if len(payload.password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"รหัสผ่านต้องมีความยาวอย่างน้อย {MIN_PASSWORD_LENGTH} ตัวอักษร",
        )
    if session.exec(select(User).where(User.username == uname)).first():
        raise HTTPException(status_code=400, detail="ชื่อผู้ใช้งาน (Username) นี้มีในระบบแล้ว")
    if payload.role not in ("admin", "staff"):
        raise HTTPException(status_code=400, detail="บทบาทต้องเป็น admin หรือ staff เท่านั้น")

    user = User(
        username=uname,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        role=payload.role,
        is_active=payload.is_active,
        token_version=1,
    )
    session.add(user)
    session.commit()
    session.refresh(user)

    log_security_event(
        "USER_CREATED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=user.username,
        detail=f"role={user.role}",
    )
    return UserRead.model_validate(user, from_attributes=True)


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
    return UserRead.model_validate(user, from_attributes=True)
