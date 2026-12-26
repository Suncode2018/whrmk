from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlmodel import Session, or_, select

from app.core.database import get_session
from app.core.permissions import OPERATION_MENU_KEYS, require_any_read, require_permission
from app.models.entities import Supplier, User
from app.schemas.api_schemas import SupplierCreate, SupplierRead, SupplierUpdate

router = APIRouter(tags=["Suppliers"])


@router.get("/api/suppliers", response_model=list[SupplierRead])
def list_suppliers(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_any_read("suppliers", "products", *OPERATION_MENU_KEYS))],
    q: Optional[str] = Query(default=None),
    active_only: bool = Query(default=False),
) -> list[SupplierRead]:
    stmt = select(Supplier).order_by(Supplier.code)
    if active_only:
        stmt = stmt.where(Supplier.is_active == True)  # noqa: E712
    if q and q.strip():
        kw = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Supplier.code.ilike(kw),  # type: ignore[attr-defined]
                Supplier.legacy_code.ilike(kw),  # type: ignore[union-attr]
                Supplier.name.ilike(kw),  # type: ignore[attr-defined]
                Supplier.contact_name.ilike(kw),  # type: ignore[union-attr]
            )
        )
    rows = session.exec(stmt).all()
    return [SupplierRead.model_validate(s, from_attributes=True) for s in rows]


@router.post("/api/suppliers", response_model=SupplierRead, status_code=201)
def create_supplier(
    payload: SupplierCreate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_permission("suppliers", "create"))],
) -> SupplierRead:
    code = payload.code.strip().upper()
    if session.exec(select(Supplier).where(Supplier.code == code)).first():
        raise HTTPException(status_code=400, detail=f"รหัสคู่ค้า {code} มีในระบบแล้ว")

    supplier = Supplier(
        code=code,
        legacy_code=(payload.legacy_code or "").strip().upper() or None,
        name=payload.name.strip(),
        contact_name=(payload.contact_name or "").strip() or None,
        phone=(payload.phone or "").strip() or None,
        email=(payload.email or "").strip() or None,
        address=(payload.address or "").strip() or None,
        is_active=payload.is_active,
    )
    session.add(supplier)
    session.commit()
    session.refresh(supplier)
    return SupplierRead.model_validate(supplier, from_attributes=True)


@router.patch("/api/suppliers/{supplier_id}", response_model=SupplierRead)
def update_supplier(
    supplier_id: int,
    payload: SupplierUpdate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_permission("suppliers", "update"))],
) -> SupplierRead:
    supplier = session.get(Supplier, supplier_id)
    if not supplier:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลคู่ค้า")

    if payload.code is not None:
        new_code = payload.code.strip().upper()
        dup = session.exec(
            select(Supplier).where(
                Supplier.code == new_code, Supplier.id != supplier_id
            )
        ).first()
        if dup:
            raise HTTPException(status_code=400, detail=f"รหัสคู่ค้า {new_code} ซ้ำในระบบ")
        supplier.code = new_code
    if "legacy_code" in payload.model_fields_set:
        supplier.legacy_code = (payload.legacy_code or "").strip().upper() or None
    if payload.name is not None:
        supplier.name = payload.name.strip()
    if payload.contact_name is not None:
        supplier.contact_name = payload.contact_name.strip() or None
    if payload.phone is not None:
        supplier.phone = payload.phone.strip() or None
    if payload.email is not None:
        supplier.email = payload.email.strip() or None
    if payload.address is not None:
        supplier.address = payload.address.strip() or None
    if payload.is_active is not None:
        supplier.is_active = payload.is_active

    session.add(supplier)
    session.commit()
    session.refresh(supplier)
    return SupplierRead.model_validate(supplier, from_attributes=True)
