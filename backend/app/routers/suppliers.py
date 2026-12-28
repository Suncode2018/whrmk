import re
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlmodel import Session, or_, select

from app.core.database import get_session
from app.core.permissions import OPERATION_MENU_KEYS, require_any_read, require_permission
from app.models.entities import InboundOrder, Product, Supplier, User
from app.schemas.api_schemas import (
    NextSupplierCodeRead,
    SupplierCreate,
    SupplierRead,
    SupplierUpdate,
)

router = APIRouter(tags=["Suppliers"])

SUPPLIER_CODE_PREFIX = "SUP-"
MAX_SEARCH_TOKENS = 8
_SUP_CODE_RE = re.compile(r"^SUP-(\d+)$")


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def generate_next_supplier_code(session: Session) -> NextSupplierCodeRead:
    existing_codes = session.exec(
        select(Supplier.code).where(Supplier.code.like(f"{SUPPLIER_CODE_PREFIX}%"))
    ).all()
    max_seq = 0
    for existing in existing_codes:
        m = _SUP_CODE_RE.fullmatch((existing or "").strip().upper())
        if m:
            val = int(m.group(1))
            if val > max_seq:
                max_seq = val
    next_seq = max_seq + 1
    candidate = f"{SUPPLIER_CODE_PREFIX}{next_seq:04d}"
    while session.exec(select(Supplier.id).where(Supplier.code == candidate)).first():
        next_seq += 1
        candidate = f"{SUPPLIER_CODE_PREFIX}{next_seq:04d}"
    return NextSupplierCodeRead(
        prefix=SUPPLIER_CODE_PREFIX,
        next_seq=next_seq,
        code=candidate,
    )


def _supplier_search_rank(s: Supplier, q_low: str) -> tuple[int, str]:
    code_low = (s.code or "").lower()
    legacy_low = (s.legacy_code or "").lower()
    name_low = (s.name or "").lower()
    contact_low = (s.contact_name or "").lower()
    if code_low == q_low:
        return (0, code_low)
    if legacy_low and legacy_low == q_low:
        return (1, code_low)
    if code_low.startswith(q_low) or (legacy_low and legacy_low.startswith(q_low)):
        return (2, code_low)
    if name_low.startswith(q_low):
        return (3, code_low)
    if q_low in name_low or (contact_low and q_low in contact_low):
        return (4, code_low)
    return (5, code_low)


def _build_suppliers_read(
    session: Session, suppliers: list[Supplier]
) -> list[SupplierRead]:
    if not suppliers:
        return []
    sup_ids = [s.id for s in suppliers if s.id is not None]
    prod_counts: dict[int, int] = {}
    inbound_counts: dict[int, int] = {}
    if sup_ids:
        for sid, cnt in session.exec(
            select(Product.default_supplier_id, func.count(Product.id))
            .where(Product.default_supplier_id.in_(sup_ids))  # type: ignore[union-attr]
            .group_by(Product.default_supplier_id)
        ).all():
            if sid is not None:
                prod_counts[int(sid)] = int(cnt or 0)
        for sid, cnt in session.exec(
            select(InboundOrder.supplier_id, func.count(InboundOrder.id))
            .where(
                InboundOrder.supplier_id.in_(sup_ids),  # type: ignore[union-attr]
                InboundOrder.is_cancelled == False,  # noqa: E712
            )
            .group_by(InboundOrder.supplier_id)
        ).all():
            if sid is not None:
                inbound_counts[int(sid)] = int(cnt or 0)

    out: list[SupplierRead] = []
    for s in suppliers:
        sid = s.id or 0
        out.append(
            SupplierRead(
                id=sid,
                code=s.code,
                legacy_code=s.legacy_code,
                name=s.name,
                contact_name=s.contact_name,
                phone=s.phone,
                email=s.email,
                address=s.address,
                is_active=s.is_active,
                product_count=prod_counts.get(sid, 0),
                inbound_count=inbound_counts.get(sid, 0),
            )
        )
    return out


@router.get("/api/suppliers/next-code", response_model=NextSupplierCodeRead)
def get_next_supplier_code(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("suppliers", "create"))],
) -> NextSupplierCodeRead:
    return generate_next_supplier_code(session)


@router.get("/api/suppliers", response_model=list[SupplierRead])
def list_suppliers(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[
        User, Depends(require_any_read("suppliers", "products", *OPERATION_MENU_KEYS))
    ],
    q: Optional[str] = Query(default=None),
    active_only: bool = Query(default=False),
    status_filter: Optional[str] = Query(default=None, alias="status"),
) -> list[SupplierRead]:
    stmt = select(Supplier).order_by(Supplier.code)
    st = (status_filter or "").strip().upper()
    if active_only or st == "ACTIVE":
        stmt = stmt.where(Supplier.is_active == True)  # noqa: E712
    elif st == "INACTIVE":
        stmt = stmt.where(Supplier.is_active == False)  # noqa: E712

    tokens: list[str] = []
    q_low = ""
    if q and q.strip():
        q_low = q.strip().lower()
        tokens = [tok for tok in q.strip().split() if tok][:MAX_SEARCH_TOKENS]
        for tok in tokens:
            escaped = f"%{_escape_like(tok)}%"
            stmt = stmt.where(
                or_(
                    Supplier.code.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                    Supplier.legacy_code.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    Supplier.name.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                    Supplier.contact_name.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    Supplier.phone.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    Supplier.email.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                )
            )

    rows = list(session.exec(stmt).all())
    if tokens:
        rows.sort(key=lambda s: _supplier_search_rank(s, q_low))
    return _build_suppliers_read(session, rows)


@router.post("/api/suppliers", response_model=SupplierRead, status_code=201)
def create_supplier(
    payload: SupplierCreate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_permission("suppliers", "create"))],
) -> SupplierRead:
    raw_code = (payload.code or "").strip().upper()
    if not raw_code:
        code = generate_next_supplier_code(session).code
    else:
        code = raw_code
        if session.exec(select(Supplier).where(Supplier.code == code)).first():
            suggested = generate_next_supplier_code(session).code
            raise HTTPException(
                status_code=400,
                detail=f"รหัสคู่ค้า '{code}' มีในระบบแล้ว (รหัสอัตโนมัติถัดไป: {suggested})",
            )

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
    return _build_suppliers_read(session, [supplier])[0]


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
        if not new_code:
            raise HTTPException(status_code=400, detail="รหัสคู่ค้าต้องไม่เป็นค่าว่าง")
        dup = session.exec(
            select(Supplier).where(
                Supplier.code == new_code, Supplier.id != supplier_id
            )
        ).first()
        if dup:
            suggested = generate_next_supplier_code(session).code
            raise HTTPException(
                status_code=400,
                detail=f"รหัสคู่ค้า '{new_code}' ซ้ำในระบบ (รหัสอัตโนมัติถัดไป: {suggested})",
            )
        supplier.code = new_code
    if "legacy_code" in payload.model_fields_set:
        supplier.legacy_code = (payload.legacy_code or "").strip().upper() or None
    if payload.name is not None:
        supplier.name = payload.name.strip()
    if "contact_name" in payload.model_fields_set:
        supplier.contact_name = (payload.contact_name or "").strip() or None
    if "phone" in payload.model_fields_set:
        supplier.phone = (payload.phone or "").strip() or None
    if "email" in payload.model_fields_set:
        supplier.email = (payload.email or "").strip() or None
    if "address" in payload.model_fields_set:
        supplier.address = (payload.address or "").strip() or None
    if payload.is_active is not None:
        supplier.is_active = payload.is_active

    session.add(supplier)
    session.commit()
    session.refresh(supplier)
    return _build_suppliers_read(session, [supplier])[0]
