from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlmodel import Session, select

from app.core.database import get_session
from app.core.security import get_current_user, require_admin
from app.models.entities import Location, StockBalance, User, Warehouse
from app.schemas.api_schemas import (
    LocationCreate,
    LocationRead,
    LocationUpdate,
    WarehouseCreate,
    WarehouseRead,
    WarehouseUpdate,
)

router = APIRouter(tags=["Warehouses & Locations"])


@router.get("/api/warehouses", response_model=list[WarehouseRead])
def list_warehouses(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
    active_only: bool = Query(default=False),
) -> list[WarehouseRead]:
    stmt = select(Warehouse).order_by(Warehouse.id)
    if active_only:
        stmt = stmt.where(Warehouse.is_active == True)  # noqa: E712
    warehouses = session.exec(stmt).all()

    result: list[WarehouseRead] = []
    for wh in warehouses:
        loc_count = session.exec(
            select(func.count(Location.id)).where(Location.warehouse_id == wh.id)
        ).one()
        total_units = session.exec(
            select(func.coalesce(func.sum(StockBalance.quantity), 0))
            .join(Location, StockBalance.location_id == Location.id)
            .where(Location.warehouse_id == wh.id)
        ).one()
        result.append(
            WarehouseRead(
                id=wh.id,  # type: ignore[arg-type]
                code=wh.code,
                name=wh.name,
                address=wh.address,
                is_active=wh.is_active,
                location_count=int(loc_count or 0),
                total_units=int(total_units or 0),
            )
        )
    return result


@router.post("/api/warehouses", response_model=WarehouseRead, status_code=201)
def create_warehouse(
    payload: WarehouseCreate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> WarehouseRead:
    code = payload.code.strip().upper()
    if session.exec(select(Warehouse).where(Warehouse.code == code)).first():
        raise HTTPException(status_code=400, detail=f"รหัสคลังสินค้า {code} ซ้ำในระบบ")
    wh = Warehouse(
        code=code,
        name=payload.name.strip(),
        address=(payload.address or "").strip() or None,
        is_active=payload.is_active,
    )
    session.add(wh)
    session.commit()
    session.refresh(wh)
    return WarehouseRead(
        id=wh.id,  # type: ignore[arg-type]
        code=wh.code,
        name=wh.name,
        address=wh.address,
        is_active=wh.is_active,
        location_count=0,
        total_units=0,
    )


@router.patch("/api/warehouses/{warehouse_id}", response_model=WarehouseRead)
def update_warehouse(
    warehouse_id: int,
    payload: WarehouseUpdate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> WarehouseRead:
    wh = session.get(Warehouse, warehouse_id)
    if not wh:
        raise HTTPException(status_code=404, detail="ไม่พบคลังสินค้า")

    if payload.code is not None:
        new_code = payload.code.strip().upper()
        dup = session.exec(
            select(Warehouse).where(
                Warehouse.code == new_code, Warehouse.id != warehouse_id
            )
        ).first()
        if dup:
            raise HTTPException(status_code=400, detail=f"รหัสคลังสินค้า {new_code} ซ้ำในระบบ")
        wh.code = new_code
    if payload.name is not None:
        wh.name = payload.name.strip()
    if payload.address is not None:
        wh.address = payload.address.strip() or None
    if payload.is_active is not None:
        wh.is_active = payload.is_active

    session.add(wh)
    session.commit()
    session.refresh(wh)

    loc_count = session.exec(
        select(func.count(Location.id)).where(Location.warehouse_id == wh.id)
    ).one()
    total_units = session.exec(
        select(func.coalesce(func.sum(StockBalance.quantity), 0))
        .join(Location, StockBalance.location_id == Location.id)
        .where(Location.warehouse_id == wh.id)
    ).one()

    return WarehouseRead(
        id=wh.id,  # type: ignore[arg-type]
        code=wh.code,
        name=wh.name,
        address=wh.address,
        is_active=wh.is_active,
        location_count=int(loc_count or 0),
        total_units=int(total_units or 0),
    )


@router.get("/api/locations", response_model=list[LocationRead])
def list_locations(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
    warehouse_id: Optional[int] = Query(default=None),
    active_only: bool = Query(default=False),
) -> list[LocationRead]:
    stmt = (
        select(Location, Warehouse)
        .join(Warehouse, Location.warehouse_id == Warehouse.id)
        .order_by(Warehouse.code, Location.bin_code)
    )
    if warehouse_id is not None:
        stmt = stmt.where(Location.warehouse_id == warehouse_id)
    if active_only:
        stmt = stmt.where(
            Location.is_active == True,  # noqa: E712
            Warehouse.is_active == True,  # noqa: E712
        )

    rows = session.exec(stmt).all()
    result: list[LocationRead] = []
    for loc, wh in rows:
        units = session.exec(
            select(func.coalesce(func.sum(StockBalance.quantity), 0)).where(
                StockBalance.location_id == loc.id
            )
        ).one()
        result.append(
            LocationRead(
                id=loc.id,  # type: ignore[arg-type]
                warehouse_id=loc.warehouse_id,
                warehouse_code=wh.code,
                warehouse_name=wh.name,
                zone=loc.zone,
                bin_code=loc.bin_code,
                description=loc.description,
                is_active=loc.is_active,
                total_units=int(units or 0),
            )
        )
    return result


@router.post("/api/locations", response_model=LocationRead, status_code=201)
def create_location(
    payload: LocationCreate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> LocationRead:
    wh = session.get(Warehouse, payload.warehouse_id)
    if not wh:
        raise HTTPException(status_code=404, detail="ไม่พบคลังสินค้าที่ระบุ")

    bin_code = payload.bin_code.strip().upper()
    dup = session.exec(
        select(Location).where(
            Location.warehouse_id == payload.warehouse_id,
            Location.bin_code == bin_code,
        )
    ).first()
    if dup:
        raise HTTPException(
            status_code=400, detail=f"รหัสชั้นวาง {bin_code} มีอยู่แล้วในคลัง {wh.code}"
        )

    loc = Location(
        warehouse_id=payload.warehouse_id,
        zone=payload.zone.strip(),
        bin_code=bin_code,
        description=(payload.description or "").strip() or None,
        is_active=payload.is_active,
    )
    session.add(loc)
    session.commit()
    session.refresh(loc)

    return LocationRead(
        id=loc.id,  # type: ignore[arg-type]
        warehouse_id=loc.warehouse_id,
        warehouse_code=wh.code,
        warehouse_name=wh.name,
        zone=loc.zone,
        bin_code=loc.bin_code,
        description=loc.description,
        is_active=loc.is_active,
        total_units=0,
    )


@router.patch("/api/locations/{location_id}", response_model=LocationRead)
def update_location(
    location_id: int,
    payload: LocationUpdate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> LocationRead:
    loc = session.get(Location, location_id)
    if not loc:
        raise HTTPException(status_code=404, detail="ไม่พบตำแหน่งชั้นวาง")
    wh = session.get(Warehouse, loc.warehouse_id)

    if payload.bin_code is not None:
        new_bin = payload.bin_code.strip().upper()
        dup = session.exec(
            select(Location).where(
                Location.warehouse_id == loc.warehouse_id,
                Location.bin_code == new_bin,
                Location.id != location_id,
            )
        ).first()
        if dup:
            raise HTTPException(status_code=400, detail=f"รหัสชั้นวาง {new_bin} ซ้ำในคลังนี้")
        loc.bin_code = new_bin
    if payload.zone is not None:
        loc.zone = payload.zone.strip()
    if payload.description is not None:
        loc.description = payload.description.strip() or None
    if payload.is_active is not None:
        loc.is_active = payload.is_active

    session.add(loc)
    session.commit()
    session.refresh(loc)

    units = session.exec(
        select(func.coalesce(func.sum(StockBalance.quantity), 0)).where(
            StockBalance.location_id == loc.id
        )
    ).one()

    return LocationRead(
        id=loc.id,  # type: ignore[arg-type]
        warehouse_id=loc.warehouse_id,
        warehouse_code=wh.code if wh else "",
        warehouse_name=wh.name if wh else "",
        zone=loc.zone,
        bin_code=loc.bin_code,
        description=loc.description,
        is_active=loc.is_active,
        total_units=int(units or 0),
    )
