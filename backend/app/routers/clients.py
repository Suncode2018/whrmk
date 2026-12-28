import re
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlmodel import Session, or_, select

from app.core.database import get_session
from app.core.permissions import OPERATION_MENU_KEYS, require_any_read, require_permission
from app.models.entities import Client, Product, ProductionOrder, StockBalance, User
from app.schemas.api_schemas import (
    ClientCreate,
    ClientRead,
    ClientUpdate,
    NextClientCodeRead,
)

router = APIRouter(tags=["Clients / Brands"])

CLIENT_CODE_PREFIX = "C"
MAX_SEARCH_TOKENS = 8
_CLIENT_CODE_RE = re.compile(r"^C(\d+)$")


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def generate_next_client_code(session: Session) -> NextClientCodeRead:
    existing_codes = session.exec(
        select(Client.code).where(Client.code.like(f"{CLIENT_CODE_PREFIX}%"))
    ).all()
    max_seq = 0
    for existing in existing_codes:
        m = _CLIENT_CODE_RE.fullmatch((existing or "").strip().upper())
        if m:
            val = int(m.group(1))
            if val > max_seq:
                max_seq = val
    next_seq = max_seq + 1
    candidate = f"{CLIENT_CODE_PREFIX}{next_seq:03d}"
    while session.exec(select(Client.id).where(Client.code == candidate)).first():
        next_seq += 1
        candidate = f"{CLIENT_CODE_PREFIX}{next_seq:03d}"
    return NextClientCodeRead(
        prefix=CLIENT_CODE_PREFIX,
        next_seq=next_seq,
        code=candidate,
    )


def _client_search_rank(c: Client, q_low: str) -> tuple[int, str]:
    code_low = (c.code or "").lower()
    name_low = (c.name or "").lower()
    contact_low = (c.contact_name or "").lower()
    if code_low == q_low:
        return (0, code_low)
    if code_low.startswith(q_low):
        return (1, code_low)
    if name_low.startswith(q_low):
        return (2, code_low)
    if q_low in name_low or (contact_low and q_low in contact_low):
        return (3, code_low)
    return (4, code_low)


def _build_clients_read(session: Session, clients: list[Client]) -> list[ClientRead]:
    if not clients:
        return []
    client_ids = [c.id for c in clients if c.id is not None]
    prod_cnt_map: dict[int, int] = {}
    fg_sum_map: dict[int, float] = {}
    order_cnt_map: dict[int, int] = {}

    if client_ids:
        for cid, cnt in session.exec(
            select(Product.client_id, func.count(Product.id))
            .where(Product.client_id.in_(client_ids))  # type: ignore[union-attr]
            .group_by(Product.client_id)
        ).all():
            if cid is not None:
                prod_cnt_map[int(cid)] = int(cnt or 0)

        for cid, total in session.exec(
            select(
                Product.client_id,
                func.coalesce(func.sum(StockBalance.quantity), 0),
            )
            .join(StockBalance, StockBalance.product_id == Product.id)
            .where(
                Product.client_id.in_(client_ids),  # type: ignore[union-attr]
                Product.item_type == "FG",
            )
            .group_by(Product.client_id)
        ).all():
            if cid is not None:
                fg_sum_map[int(cid)] = round(float(total or 0.0), 4)

        for cid, cnt in session.exec(
            select(ProductionOrder.client_id, func.count(ProductionOrder.id))
            .where(
                ProductionOrder.client_id.in_(client_ids),  # type: ignore[union-attr]
                ProductionOrder.stage != "COMPLETED",
            )
            .group_by(ProductionOrder.client_id)
        ).all():
            order_cnt_map[int(cid)] = int(cnt or 0)

    return [
        ClientRead(
            id=c.id,  # type: ignore[arg-type]
            code=c.code,
            name=c.name,
            contact_name=c.contact_name,
            phone=c.phone,
            channels=c.channels,
            note=c.note,
            is_active=c.is_active,
            product_count=prod_cnt_map.get(c.id, 0) if c.id is not None else 0,
            fg_units=fg_sum_map.get(c.id, 0.0) if c.id is not None else 0.0,
            active_order_count=order_cnt_map.get(c.id, 0) if c.id is not None else 0,
            created_at=c.created_at,
        )
        for c in clients
    ]


@router.get("/api/clients/next-code", response_model=NextClientCodeRead)
def get_next_client_code(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("clients", "create"))],
) -> NextClientCodeRead:
    return generate_next_client_code(session)


@router.get("/api/clients", response_model=list[ClientRead])
def list_clients(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[
        User,
        Depends(
            require_any_read(
                "clients", "products", "orders", "inventory", *OPERATION_MENU_KEYS
            )
        ),
    ],
    q: Optional[str] = Query(default=None),
    active_only: bool = Query(default=False),
    status_filter: Optional[str] = Query(default=None, alias="status"),
) -> list[ClientRead]:
    stmt = select(Client).order_by(Client.code)
    st = (status_filter or "").strip().upper()
    if active_only or st == "ACTIVE":
        stmt = stmt.where(Client.is_active == True)  # noqa: E712
    elif st == "INACTIVE":
        stmt = stmt.where(Client.is_active == False)  # noqa: E712

    tokens: list[str] = []
    q_low = ""
    if q and q.strip():
        q_low = q.strip().lower()
        tokens = [tok for tok in q.strip().split() if tok][:MAX_SEARCH_TOKENS]
        for tok in tokens:
            escaped = f"%{_escape_like(tok)}%"
            stmt = stmt.where(
                or_(
                    Client.code.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                    Client.name.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                    Client.contact_name.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    Client.phone.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    Client.channels.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    Client.note.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                )
            )

    rows = list(session.exec(stmt).all())
    if tokens:
        rows.sort(key=lambda c: _client_search_rank(c, q_low))
    return _build_clients_read(session, rows)


@router.post("/api/clients", response_model=ClientRead, status_code=201)
def create_client(
    payload: ClientCreate,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("clients", "create"))],
) -> ClientRead:
    raw_code = (payload.code or "").strip().upper()
    if not raw_code:
        code = generate_next_client_code(session).code
    else:
        code = raw_code
        if session.exec(select(Client).where(Client.code == code)).first():
            suggested = generate_next_client_code(session).code
            raise HTTPException(
                status_code=400,
                detail=f"รหัสลูกค้า '{code}' มีในระบบแล้ว (รหัสอัตโนมัติถัดไป: {suggested})",
            )

    client = Client(
        code=code,
        name=payload.name.strip(),
        contact_name=(payload.contact_name or "").strip() or None,
        phone=(payload.phone or "").strip() or None,
        channels=(payload.channels or "").strip() or None,
        note=(payload.note or "").strip() or None,
        is_active=payload.is_active,
    )
    session.add(client)
    session.commit()
    session.refresh(client)
    return _build_clients_read(session, [client])[0]


@router.patch("/api/clients/{client_id}", response_model=ClientRead)
def update_client(
    client_id: int,
    payload: ClientUpdate,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("clients", "update"))],
) -> ClientRead:
    client = session.get(Client, client_id)
    if not client:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลลูกค้า/แบรนด์")

    if payload.code is not None:
        new_code = payload.code.strip().upper()
        if not new_code:
            raise HTTPException(status_code=400, detail="รหัสลูกค้าต้องไม่เป็นค่าว่าง")
        dup = session.exec(
            select(Client).where(Client.code == new_code, Client.id != client_id)
        ).first()
        if dup:
            suggested = generate_next_client_code(session).code
            raise HTTPException(
                status_code=400,
                detail=f"รหัสลูกค้า '{new_code}' ซ้ำในระบบ (รหัสอัตโนมัติถัดไป: {suggested})",
            )
        client.code = new_code
    if payload.name is not None:
        client.name = payload.name.strip()
    if "contact_name" in payload.model_fields_set:
        client.contact_name = (payload.contact_name or "").strip() or None
    if "phone" in payload.model_fields_set:
        client.phone = (payload.phone or "").strip() or None
    if "channels" in payload.model_fields_set:
        client.channels = (payload.channels or "").strip() or None
    if "note" in payload.model_fields_set:
        client.note = (payload.note or "").strip() or None
    if payload.is_active is not None:
        client.is_active = payload.is_active

    session.add(client)
    session.commit()
    session.refresh(client)
    return _build_clients_read(session, [client])[0]
