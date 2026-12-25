from datetime import date
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlmodel import Session, or_, select

from app.core.database import get_session
from app.core.rate_limit import extract_client_ip
from app.core.security import get_current_user
from app.models.entities import (
    Category,
    Location,
    Product,
    StockBalance,
    StockTransaction,
    User,
    Warehouse,
)
from app.routers.products import build_product_read
from app.schemas.api_schemas import (
    DashboardSummary,
    FefoSuggestionItem,
    StockBalanceRead,
    StockTransactionCreate,
    StockTransactionRead,
)
from app.services.stock_service import (
    create_stock_transaction,
    format_transaction_read,
    suggest_fefo_picks,
)

router = APIRouter(tags=["Stock & Dashboard"])

NEAR_EXPIRY_DAYS = 30


def _compute_expiry_info(expiry_date: Optional[date]) -> tuple[Optional[int], str]:
    if expiry_date is None:
        return None, "NO_EXPIRY"
    days = (expiry_date - date.today()).days
    if days < 0:
        return days, "EXPIRED"
    if days <= NEAR_EXPIRY_DAYS:
        return days, "NEAR_EXPIRY"
    return days, "NORMAL"


def _query_balances(
    session: Session,
    q: Optional[str] = None,
    warehouse_id: Optional[int] = None,
    location_id: Optional[int] = None,
    product_id: Optional[int] = None,
    expiry_filter: str = "ALL",
    hide_zero: bool = True,
) -> list[StockBalanceRead]:
    stmt = (
        select(StockBalance, Product, Location, Warehouse)
        .join(Product, StockBalance.product_id == Product.id)
        .join(Location, StockBalance.location_id == Location.id)
        .join(Warehouse, Location.warehouse_id == Warehouse.id)
        .order_by(Warehouse.code, Location.bin_code, Product.sku, StockBalance.lot_number)
    )
    if hide_zero:
        stmt = stmt.where(StockBalance.quantity > 0)
    if warehouse_id is not None:
        stmt = stmt.where(Warehouse.id == warehouse_id)
    if location_id is not None:
        stmt = stmt.where(Location.id == location_id)
    if product_id is not None:
        stmt = stmt.where(Product.id == product_id)
    if q and q.strip():
        kw = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Product.sku.ilike(kw),  # type: ignore[attr-defined]
                Product.name.ilike(kw),  # type: ignore[attr-defined]
                Product.barcode.ilike(kw),  # type: ignore[union-attr]
                StockBalance.lot_number.ilike(kw),  # type: ignore[attr-defined]
                Location.bin_code.ilike(kw),  # type: ignore[attr-defined]
            )
        )

    rows = session.exec(stmt).all()
    cat_cache: dict[int, str] = {}
    items: list[StockBalanceRead] = []

    for bal, prod, loc, wh in rows:
        days, exp_status = _compute_expiry_info(bal.expiry_date)
        if expiry_filter == "NEAR_EXPIRY" and exp_status != "NEAR_EXPIRY":
            continue
        if expiry_filter == "EXPIRED" and exp_status != "EXPIRED":
            continue
        if expiry_filter == "ALERT" and exp_status not in ("NEAR_EXPIRY", "EXPIRED"):
            continue

        cat_name: Optional[str] = None
        if prod.category_id:
            if prod.category_id not in cat_cache:
                c = session.get(Category, prod.category_id)
                cat_cache[prod.category_id] = c.name if c else ""
            cat_name = cat_cache[prod.category_id] or None

        items.append(
            StockBalanceRead(
                id=bal.id,  # type: ignore[arg-type]
                product_id=prod.id,  # type: ignore[arg-type]
                sku=prod.sku,
                barcode=prod.barcode,
                product_name=prod.name,
                category_name=cat_name,
                unit=prod.unit,
                cost_price=prod.cost_price,
                min_stock_level=prod.min_stock_level,
                track_lot_expiry=prod.track_lot_expiry,
                location_id=loc.id,  # type: ignore[arg-type]
                warehouse_id=wh.id,  # type: ignore[arg-type]
                warehouse_code=wh.code,
                warehouse_name=wh.name,
                zone=loc.zone,
                bin_code=loc.bin_code,
                lot_number=bal.lot_number,
                expiry_date=bal.expiry_date,
                quantity=bal.quantity,
                days_until_expiry=days,
                expiry_status=exp_status,
                updated_at=bal.updated_at,
            )
        )
    return items


@router.get("/api/stock/balances", response_model=list[StockBalanceRead])
def list_stock_balances(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
    q: Optional[str] = Query(default=None),
    warehouse_id: Optional[int] = Query(default=None),
    location_id: Optional[int] = Query(default=None),
    product_id: Optional[int] = Query(default=None),
    expiry_filter: str = Query(default="ALL"),
    hide_zero: bool = Query(default=True),
) -> list[StockBalanceRead]:
    return _query_balances(
        session=session,
        q=q,
        warehouse_id=warehouse_id,
        location_id=location_id,
        product_id=product_id,
        expiry_filter=expiry_filter.upper(),
        hide_zero=hide_zero,
    )


@router.get("/api/stock/fefo-suggest", response_model=list[FefoSuggestionItem])
def get_fefo_suggestions(
    product_id: int,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
    qty: int = Query(default=1, ge=1),
    warehouse_id: Optional[int] = Query(default=None),
) -> list[FefoSuggestionItem]:
    return suggest_fefo_picks(session, product_id, qty, warehouse_id)


@router.post("/api/stock/transactions", response_model=StockTransactionRead, status_code=201)
def submit_stock_transaction(
    payload: StockTransactionCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> StockTransactionRead:
    return create_stock_transaction(
        session, payload, current_user, client_ip=extract_client_ip(request)
    )


@router.get("/api/stock/transactions", response_model=list[StockTransactionRead])
def list_stock_transactions(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
    tx_type: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
) -> list[StockTransactionRead]:
    stmt = select(StockTransaction).order_by(StockTransaction.id.desc())
    if tx_type and tx_type.strip().upper() != "ALL":
        stmt = stmt.where(StockTransaction.tx_type == tx_type.strip().upper())
    if q and q.strip():
        kw = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                StockTransaction.doc_no.ilike(kw),  # type: ignore[attr-defined]
                StockTransaction.reference_no.ilike(kw),  # type: ignore[union-attr]
                StockTransaction.note.ilike(kw),  # type: ignore[union-attr]
            )
        )
    stmt = stmt.limit(limit)
    txs = session.exec(stmt).all()
    return [format_transaction_read(session, tx) for tx in txs]


@router.get("/api/stock/transactions/{tx_id}", response_model=StockTransactionRead)
def get_stock_transaction(
    tx_id: int,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
) -> StockTransactionRead:
    tx = session.get(StockTransaction, tx_id)
    if not tx:
        raise HTTPException(status_code=404, detail="ไม่พบเอกสารรายการสต็อก")
    return format_transaction_read(session, tx)


@router.get("/api/dashboard/summary", response_model=DashboardSummary)
def get_dashboard_summary(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
) -> DashboardSummary:
    products = session.exec(
        select(Product).where(Product.is_active == True).order_by(Product.sku)  # noqa: E712
    ).all()
    product_reads = [build_product_read(session, p) for p in products]
    low_stock_items = [p for p in product_reads if p.is_low_stock]

    balances = _query_balances(session=session, hide_zero=True)
    total_units = sum(b.quantity for b in balances)
    total_value = sum(b.quantity * b.cost_price for b in balances)

    near_expiry = [b for b in balances if b.expiry_status == "NEAR_EXPIRY"]
    expired = [b for b in balances if b.expiry_status == "EXPIRED"]
    alert_lots = sorted(
        expired + near_expiry,
        key=lambda b: (b.days_until_expiry if b.days_until_expiry is not None else 9999),
    )

    warehouses = session.exec(
        select(Warehouse).where(Warehouse.is_active == True)  # noqa: E712
    ).all()

    recent_txs = session.exec(
        select(StockTransaction).order_by(StockTransaction.id.desc()).limit(8)
    ).all()
    formatted_recent = [format_transaction_read(session, tx) for tx in recent_txs]

    return DashboardSummary(
        total_products=len(product_reads),
        total_units_in_stock=total_units,
        total_inventory_value=round(total_value, 2),
        low_stock_count=len(low_stock_items),
        near_expiry_count=len(near_expiry),
        expired_count=len(expired),
        warehouse_count=len(warehouses),
        low_stock_items=low_stock_items,
        near_expiry_items=alert_lots,
        recent_transactions=formatted_recent,
    )
