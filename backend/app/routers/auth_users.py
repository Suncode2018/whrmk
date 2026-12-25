from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlmodel import Session, select

from app.core.database import get_session
from app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_admin,
    verify_password,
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


def _authenticate(session: Session, username: str, password: str) -> TokenResponse:
    user = session.exec(
        select(User).where(User.username == username.strip())
    ).first()
    if not user or not verify_password(password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="บัญชีผู้ใช้นี้ถูกระงับการใช้งาน",
        )
    token = create_access_token(subject=user.username, role=user.role)
    return TokenResponse(
        access_token=token,
        user=UserRead.model_validate(user, from_attributes=True),
    )


@router.post("/api/auth/login", response_model=TokenResponse)
def login_json(
    payload: LoginRequest,
    session: Annotated[Session, Depends(get_session)],
) -> TokenResponse:
    return _authenticate(session, payload.username, payload.password)


@router.post("/api/auth/token")
def login_oauth_form(
    form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
    session: Annotated[Session, Depends(get_session)],
) -> dict:
    resp = _authenticate(session, form_data.username, form_data.password)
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
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> UserRead:
    uname = payload.username.strip()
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
    )
    session.add(user)
    session.commit()
    session.refresh(user)
    return UserRead.model_validate(user, from_attributes=True)


@router.patch("/api/users/{user_id}", response_model=UserRead)
def update_user(
    user_id: int,
    payload: UserUpdate,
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

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.role is not None:
        if payload.role not in ("admin", "staff"):
            raise HTTPException(status_code=400, detail="บทบาทต้องเป็น admin หรือ staff")
        user.role = payload.role
    if payload.is_active is not None:
        user.is_active = payload.is_active
    if payload.password:
        user.password_hash = hash_password(payload.password)

    session.add(user)
    session.commit()
    session.refresh(user)
    return UserRead.model_validate(user, from_attributes=True)
