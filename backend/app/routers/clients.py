from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlmodel import Session, or_, select

from app.core.database import get_session
from app.core.permissions import OPERATION_MENU_KEYS, require_any_read, require_permission
from app.models.entities import Client, Product, ProductionOrder, StockBalance, User
from app.schemas.api_schemas import ClientCreate, ClientRead, ClientUpdate

router = APIRouter(tags=["Clients / Brands"])


def _build_client_read(session: Session, client: Client) -> ClientRead:
    product_count = int(
        session.exec(
            select(func.count(Product.id)).where(Product.client_id == client.id)
        ).one()
        or 0
    )
    fg_units = round(
        float(
            session.exec(
                select(func.coalesce(func.sum(StockBalance.quantity), 0))
                .join(Product, StockBalance.product_id == Product.id)
                .where(Product.client_id == client.id, Product.item_type == "FG")
            ).one()
            or 0.0
        ),
        4,
    )
    active_order_count = int(
        session.exec(
            select(func.count(ProductionOrder.id)).where(
                ProductionOrder.client_id == client.id,
                ProductionOrder.stage != "COMPLETED",
            )
        ).one()
        or 0
    )
    return ClientRead(
        id=client.id,  # type: ignore[arg-type]
        code=client.code,
        name=client.name,
        contact_name=client.contact_name,
        phone=client.phone,
        channels=client.channels,
        note=client.note,
        is_active=client.is_active,
        product_count=product_count,
        fg_units=fg_units,
        active_order_count=active_order_count,
        created_at=client.created_at,
    )


@router.get("/api/clients", response_model=list[ClientRead])
def list_clients(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_any_read("clients", "products", "orders", "inventory", *OPERATION_MENU_KEYS))],
    q: Optional[str] = Query(default=None),
    active_only: bool = Query(default=False),
) -> list[ClientRead]:
    stmt = select(Client).order_by(Client.name)
    if active_only:
        stmt = stmt.where(Client.is_active == True)  # noqa: E712
    if q and q.strip():
        kw = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Client.code.ilike(kw),  # type: ignore[attr-defined]
                Client.name.ilike(kw),  # type: ignore[attr-defined]
                Client.contact_name.ilike(kw),  # type: ignore[union-attr]
                Client.channels.ilike(kw),  # type: ignore[union-attr]
            )
        )
    clients = session.exec(stmt).all()
    if not clients:
        return []

    prod_cnt_map = {
        int(cid): int(cnt or 0)
        for cid, cnt in session.exec(
            select(Product.client_id, func.count(Product.id))
            .where(Product.client_id.is_not(None))  # type: ignore[union-attr]
            .group_by(Product.client_id)
        ).all()
        if cid is not None
    }
    fg_sum_map = {
        int(cid): round(float(total or 0.0), 4)
        for cid, total in session.exec(
            select(
                Product.client_id,
                func.coalesce(func.sum(StockBalance.quantity), 0),
            )
            .join(StockBalance, StockBalance.product_id == Product.id)
            .where(
                Product.client_id.is_not(None),  # type: ignore[union-attr]
                Product.item_type == "FG",
            )
            .group_by(Product.client_id)
        ).all()
        if cid is not None
    }
    order_cnt_map = {
        int(cid): int(cnt or 0)
        for cid, cnt in session.exec(
            select(ProductionOrder.client_id, func.count(ProductionOrder.id))
            .where(ProductionOrder.stage != "COMPLETED")
            .group_by(ProductionOrder.client_id)
        ).all()
    }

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
            fg_units=fg_sum_map.get(c.id, 0) if c.id is not None else 0,
            active_order_count=order_cnt_map.get(c.id, 0) if c.id is not None else 0,
            created_at=c.created_at,
        )
        for c in clients
    ]


@router.post("/api/clients", response_model=ClientRead, status_code=201)
def create_client(
    payload: ClientCreate,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("clients", "create"))],
) -> ClientRead:
    code = payload.code.strip().upper()
    if session.exec(select(Client).where(Client.code == code)).first():
        raise HTTPException(status_code=400, detail=f"รหัสแบรนด์ '{code}' มีในระบบแล้ว")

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
    return _build_client_read(session, client)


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
        dup = session.exec(
            select(Client).where(Client.code == new_code, Client.id != client_id)
        ).first()
        if dup:
            raise HTTPException(status_code=400, detail=f"รหัสแบรนด์ '{new_code}' ซ้ำในระบบ")
        client.code = new_code
    if payload.name is not None:
        client.name = payload.name.strip()
    if payload.contact_name is not None:
        client.contact_name = payload.contact_name.strip() or None
    if payload.phone is not None:
        client.phone = payload.phone.strip() or None
    if payload.channels is not None:
        client.channels = payload.channels.strip() or None
    if payload.note is not None:
        client.note = payload.note.strip() or None
    if payload.is_active is not None:
        client.is_active = payload.is_active

    session.add(client)
    session.commit()
    session.refresh(client)
    return _build_client_read(session, client)
