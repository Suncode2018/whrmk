from datetime import date
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlmodel import Session, or_, select

from app.core.database import get_session
from app.core.media import (
    build_unsigned_lot_media_path,
    sign_lot_media_url,
    sign_media_url,
)
from app.core.permissions import (
    OPERATION_MENU_KEYS,
    has_any_permission,
    require_any_read,
    require_permission,
)
from app.core.rate_limit import extract_client_ip
from app.core.security import get_current_user
from app.models.entities import (
    Category,
    Client,
    Location,
    LotImage,
    Product,
    ProductionOrder,
    StockBalance,
    StockTransaction,
    User,
    Warehouse,
)
from app.routers.orders import build_order_read, sort_orders
from app.routers.products import build_products_read
from app.schemas.api_schemas import (
    DashboardSummary,
    FefoSuggestionItem,
    LotImageRead,
    LotQueueItemRead,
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
MAX_SEARCH_TOKENS = 8


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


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
    client_id: Optional[int] = None,
    item_type: Optional[str] = None,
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
    if client_id is not None:
        stmt = stmt.where(Product.client_id == client_id)
    if item_type and item_type.strip().upper() != "ALL":
        stmt = stmt.where(Product.item_type == item_type.strip().upper())
    if q and q.strip():
        tokens = [t.strip() for t in q.strip().split() if t.strip()][:MAX_SEARCH_TOKENS]
        for tok in tokens:
            kw = f"%{_escape_like(tok)}%"
            stmt = stmt.where(
                or_(
                    Product.sku.ilike(kw, escape="\\"),  # type: ignore[attr-defined]
                    Product.alt_codes.ilike(kw, escape="\\"),  # type: ignore[union-attr]
                    Product.name.ilike(kw, escape="\\"),  # type: ignore[attr-defined]
                    Product.barcode.ilike(kw, escape="\\"),  # type: ignore[union-attr]
                    Product.nickname.ilike(kw, escape="\\"),  # type: ignore[union-attr]
                    Product.thai_name.ilike(kw, escape="\\"),  # type: ignore[union-attr]
                    StockBalance.lot_number.ilike(kw, escape="\\"),  # type: ignore[attr-defined]
                    Location.bin_code.ilike(kw, escape="\\"),  # type: ignore[attr-defined]
                )
            )

    rows = session.exec(stmt).all()
    cat_cache: dict[int, str] = {}
    cli_cache: dict[int, str] = {}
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

        client_name: Optional[str] = None
        if prod.client_id:
            if prod.client_id not in cli_cache:
                cl = session.get(Client, prod.client_id)
                cli_cache[prod.client_id] = cl.name if cl else ""
            client_name = cli_cache[prod.client_id] or None

        items.append(
            StockBalanceRead(
                id=bal.id,  # type: ignore[arg-type]
                product_id=prod.id,  # type: ignore[arg-type]
                sku=prod.sku,
                barcode=prod.barcode,
                product_name=prod.name,
                product_nickname=prod.nickname,
                product_thai_name=prod.thai_name,
                category_name=cat_name,
                client_id=prod.client_id,
                client_name=client_name,
                item_type=prod.item_type or "FG",
                units_per_box=prod.units_per_box,
                boxes_per_carton=prod.boxes_per_carton,
                box_unit_name=prod.box_unit_name or "กล่อง",
                carton_unit_name=prod.carton_unit_name or "ลัง",
                cartons_per_pallet=prod.cartons_per_pallet,
                pallet_ti=prod.pallet_ti,
                pallet_hi=prod.pallet_hi,
                pallet_unit_name=prod.pallet_unit_name or "เลท",
                image_url=sign_media_url(prod.image_url),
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
                mfg_date=bal.mfg_date,
                expiry_date=bal.expiry_date,
                received_at=bal.received_at,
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
    _user: Annotated[User, Depends(require_any_read("inventory", "products", *OPERATION_MENU_KEYS))],
    q: Optional[str] = Query(default=None, max_length=120),
    warehouse_id: Optional[int] = Query(default=None),
    location_id: Optional[int] = Query(default=None),
    product_id: Optional[int] = Query(default=None),
    client_id: Optional[int] = Query(default=None),
    item_type: Optional[str] = Query(default=None),
    expiry_filter: str = Query(default="ALL"),
    hide_zero: bool = Query(default=True),
) -> list[StockBalanceRead]:
    return _query_balances(
        session=session,
        q=q,
        warehouse_id=warehouse_id,
        location_id=location_id,
        product_id=product_id,
        client_id=client_id,
        item_type=item_type,
        expiry_filter=expiry_filter.upper(),
        hide_zero=hide_zero,
    )


@router.get("/api/products/{product_id}/lots", response_model=list[LotQueueItemRead])
def list_product_lots_queue(
    product_id: int,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[
        User, Depends(require_any_read("products", "inventory", "orders", *OPERATION_MENU_KEYS))
    ],
    sort_mode: str = Query(default="FIFO"),
    include_zero: bool = Query(default=False),
) -> list[LotQueueItemRead]:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    mode = (sort_mode or "FIFO").strip().upper()
    if mode not in ("FIFO", "FEFO"):
        mode = "FIFO"

    stmt = (
        select(StockBalance, Location, Warehouse)
        .join(Location, StockBalance.location_id == Location.id)
        .join(Warehouse, Location.warehouse_id == Warehouse.id)
        .where(StockBalance.product_id == product_id)
    )
    if not include_zero:
        stmt = stmt.where(StockBalance.quantity > 0)
    rows = list(session.exec(stmt).all())

    # Single bulk query for all lot images of this product (no N+1)
    img_rows = list(
        session.exec(
            select(LotImage)
            .where(LotImage.product_id == product_id)
            .order_by(LotImage.id.asc())  # type: ignore[attr-defined]
        ).all()
    )
    imgs_by_lot: dict[str, list[LotImageRead]] = {}
    for im in img_rows:
        if im.id is None:
            continue
        full_p = build_unsigned_lot_media_path(im.product_id, im.file_name)
        thumb_p = build_unsigned_lot_media_path(im.product_id, im.thumb_name)
        imgs_by_lot.setdefault(im.lot_number, []).append(
            LotImageRead(
                id=im.id,
                product_id=im.product_id,
                lot_number=im.lot_number,
                url=sign_lot_media_url(full_p) or full_p,
                thumb_url=sign_lot_media_url(thumb_p) or thumb_p,
                tag=im.tag,
                caption=im.caption,
                file_size=im.file_size,
                width=im.width,
                height=im.height,
                uploaded_by=im.uploaded_by,
                created_at=im.created_at,
            )
        )

    def _sort_key(entry: tuple[StockBalance, Location, Warehouse, Optional[int], str]):
        bal, _loc, _wh, _days, exp_status = entry
        is_pickable = bal.quantity > 0 and exp_status != "EXPIRED"
        bucket = 0 if is_pickable else (1 if bal.quantity > 0 else 2)
        mfg_k = bal.mfg_date or date.max
        exp_k = bal.expiry_date or date.max
        rec_k = bal.received_at or bal.updated_at
        if mode == "FEFO":
            return (bucket, exp_k, mfg_k, rec_k, bal.lot_number)
        return (bucket, mfg_k, rec_k, exp_k, bal.lot_number)

    enriched = [
        (bal, loc, wh, *_compute_expiry_info(bal.expiry_date))
        for bal, loc, wh in rows
    ]
    enriched.sort(key=_sort_key)

    result: list[LotQueueItemRead] = []
    rank = 1
    for bal, loc, wh, days, exp_status in enriched:
        is_pickable = bal.quantity > 0 and exp_status != "EXPIRED"
        assigned_rank: Optional[int] = None
        if is_pickable:
            assigned_rank = rank
            rank += 1
        result.append(
            LotQueueItemRead(
                balance_id=bal.id,  # type: ignore[arg-type]
                product_id=bal.product_id,
                location_id=loc.id,  # type: ignore[arg-type]
                warehouse_id=wh.id,  # type: ignore[arg-type]
                warehouse_code=wh.code,
                warehouse_name=wh.name,
                zone=loc.zone,
                bin_code=loc.bin_code,
                lot_number=bal.lot_number,
                mfg_date=bal.mfg_date,
                expiry_date=bal.expiry_date,
                received_at=bal.received_at,
                updated_at=bal.updated_at,
                quantity=bal.quantity,
                days_until_expiry=days,
                expiry_status=exp_status,
                queue_rank=assigned_rank,
                is_pickable=is_pickable,
                images=imgs_by_lot.get(bal.lot_number, []),
            )
        )
    return result


@router.get("/api/stock/fefo-suggest", response_model=list[FefoSuggestionItem])
def get_fefo_suggestions(
    product_id: int,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[
        User,
        Depends(
            require_any_read(
                "production_issue",
                "outsource_issue",
                "dispatch",
                "transfer",
                "putaway",
                "returns",
                "cycle_count",
                "inventory",
            )
        ),
    ],
    qty: float = Query(default=1.0, gt=0),
    warehouse_id: Optional[int] = Query(default=None),
) -> list[FefoSuggestionItem]:
    return suggest_fefo_picks(session, product_id, qty, warehouse_id)


_TX_TYPE_CREATE_MENU_MAP: dict[str, tuple[tuple[str, ...], str]] = {
    "INBOUND": (("receiving", "returns"), "รับเข้า / รับคืน"),
    "OUTBOUND": (
        ("production_issue", "outsource_issue", "dispatch"),
        "เบิกผลิต / เบิกจ้างผลิต / จัดส่ง",
    ),
    "TRANSFER": (("putaway", "transfer", "returns"), "จัดเก็บ / โอนย้าย / กักกัน"),
}


@router.post("/api/stock/transactions", response_model=StockTransactionRead, status_code=201)
def submit_stock_transaction(
    payload: StockTransactionCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> StockTransactionRead:
    tx_type = (payload.tx_type or "").upper().strip()
    if tx_type == "ADJUSTMENT":
        if current_user.role != "admin":
            raise HTTPException(
                status_code=403,
                detail="เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่มีสิทธิ์ 'นับสต็อก / ปรับยอด'",
            )
    elif tx_type in _TX_TYPE_CREATE_MENU_MAP:
        allowed_keys, label_th = _TX_TYPE_CREATE_MENU_MAP[tx_type]
        if not has_any_permission(session, current_user, allowed_keys, "create"):
            raise HTTPException(
                status_code=403,
                detail=f"คุณไม่มีสิทธิ์บันทึกรายการในเมนู '{label_th}' กรุณาติดต่อผู้ดูแลระบบ (Admin)",
            )
    else:
        raise HTTPException(
            status_code=400,
            detail=f"ประเภทรายการไม่ถูกต้อง: {tx_type}",
        )

    return create_stock_transaction(
        session, payload, current_user, client_ip=extract_client_ip(request)
    )


MAX_SEARCH_TOKENS = 8


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/api/stock/transactions", response_model=list[StockTransactionRead])
def list_stock_transactions(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("ledger", "read"))],
    tx_type: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
) -> list[StockTransactionRead]:
    stmt = select(StockTransaction).order_by(StockTransaction.id.desc())
    if tx_type and tx_type.strip().upper() != "ALL":
        stmt = stmt.where(StockTransaction.tx_type == tx_type.strip().upper())
    if q and q.strip():
        tokens = [tok for tok in q.strip().split() if tok][:MAX_SEARCH_TOKENS]
        for tok in tokens:
            escaped = f"%{_escape_like(tok)}%"
            stmt = stmt.where(
                or_(
                    StockTransaction.doc_no.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                    StockTransaction.reference_no.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    StockTransaction.note.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                )
            )
    stmt = stmt.limit(limit)
    txs = session.exec(stmt).all()
    return [format_transaction_read(session, tx) for tx in txs]


@router.get("/api/stock/transactions/{tx_id}", response_model=StockTransactionRead)
def get_stock_transaction(
    tx_id: int,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("ledger", "read"))],
) -> StockTransactionRead:
    tx = session.get(StockTransaction, tx_id)
    if not tx:
        raise HTTPException(status_code=404, detail="ไม่พบเอกสารรายการสต็อก")
    return format_transaction_read(session, tx)


@router.get("/api/dashboard/summary", response_model=DashboardSummary)
def get_dashboard_summary(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_any_read("dashboard", "summary"))],
) -> DashboardSummary:
    total_products = int(
        session.exec(
            select(func.count(Product.id)).where(Product.is_active == True)  # noqa: E712
        ).one()
        or 0
    )

    low_stock_candidates = list(
        session.exec(
            select(Product)
            .where(
                Product.is_active == True,  # noqa: E712
                Product.min_stock_level > 0,
            )
            .order_by(Product.sku)
        ).all()
    )
    low_stock_items = [
        p for p in build_products_read(session, low_stock_candidates) if p.is_low_stock
    ]

    balances = _query_balances(session=session, hide_zero=True)
    total_units = round(sum(b.quantity for b in balances), 4)
    total_value = sum(b.quantity * b.cost_price for b in balances)

    near_expiry = [b for b in balances if b.expiry_status == "NEAR_EXPIRY"]
    expired = [b for b in balances if b.expiry_status == "EXPIRED"]
    alert_lots = sorted(
        expired + near_expiry,
        key=lambda b: (b.days_until_expiry if b.days_until_expiry is not None else 9999),
    )

    warehouse_count = int(
        session.exec(
            select(func.count(Warehouse.id)).where(Warehouse.is_active == True)  # noqa: E712
        ).one()
        or 0
    )
    client_count = int(
        session.exec(
            select(func.count(Client.id)).where(Client.is_active == True)  # noqa: E712
        ).one()
        or 0
    )

    fg_units = round(sum(b.quantity for b in balances if b.item_type == "FG"), 4)
    rm_units = round(sum(b.quantity for b in balances if b.item_type == "RM"), 4)
    pkg_units = round(sum(b.quantity for b in balances if b.item_type == "PKG"), 4)

    open_orders = sort_orders(
        list(
            session.exec(
                select(ProductionOrder).where(ProductionOrder.stage != "COMPLETED")
            ).all()
        )
    )
    urgent_count = sum(1 for o in open_orders if o.priority == "URGENT")
    urgent_orders = [build_order_read(session, o) for o in open_orders[:8]]

    recent_txs = session.exec(
        select(StockTransaction).order_by(StockTransaction.id.desc()).limit(8)
    ).all()
    formatted_recent = [format_transaction_read(session, tx) for tx in recent_txs]

    return DashboardSummary(
        total_products=total_products,
        total_units_in_stock=total_units,
        total_inventory_value=round(total_value, 2),
        low_stock_count=len(low_stock_items),
        near_expiry_count=len(near_expiry),
        expired_count=len(expired),
        warehouse_count=warehouse_count,
        client_count=client_count,
        active_orders_count=len(open_orders),
        urgent_backlog_count=urgent_count,
        fg_units=fg_units,
        rm_units=rm_units,
        pkg_units=pkg_units,
        low_stock_items=low_stock_items,
        near_expiry_items=alert_lots,
        recent_transactions=formatted_recent,
        urgent_orders=urgent_orders,
    )
