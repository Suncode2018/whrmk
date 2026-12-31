import calendar
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func
from sqlmodel import Session, or_, select

from app.core.audit import log_security_event
from app.core.database import get_session
from app.core.permissions import require_permission
from app.core.rate_limit import extract_client_ip
from app.models.entities import (
    Client,
    InboundOrder,
    InboundOrderLine,
    InboundReceipt,
    Location,
    Product,
    ProductionOrder,
    StockTransaction,
    Supplier,
    User,
    Warehouse,
    utc_now,
)
from app.routers.products import build_products_read
from app.schemas.api_schemas import (
    InboundCancelRequest,
    InboundJobOptionRead,
    InboundOrderCreate,
    InboundOrderDetailRead,
    InboundOrderLineRead,
    InboundOrderListItem,
    InboundOrderListResponse,
    InboundReceiptRead,
    InboundReceiveConfirm,
    InboundScanResolveRead,
    InboundScanResolveRequest,
    InboundStagingLocationRead,
    StockTransactionCreate,
)
from app.services.stock_service import (
    create_stock_transaction,
    get_effective_qty_decimals,
    normalize_lot,
    validate_qty_precision,
)

router = APIRouter(tags=["Inbound Receiving"])

VALID_RECEIVE_TYPES = {"RM", "PKG", "SEMI", "FG"}
VALID_SOURCE_MODES = {"EXISTING_PO", "NEW_PO", "PRODUCTION"}
VALID_RECEIVE_CHANNELS = {"DESKTOP", "EOB"}
RECEIVE_PREFIX_MAP = {"RM": "RM", "PKG": "PK", "SEMI": "SEMI", "FG": "FG"}
BANGKOK_TZ = timezone(timedelta(hours=7))
MAX_HISTORY_RANGE_DAYS = 93


def _subtract_months(d: date, months: int) -> date:
    total = d.year * 12 + (d.month - 1) - months
    year = total // 12
    month = (total % 12) + 1
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(d.day, last_day))


def _is_sqlite_session(session: Session) -> bool:
    try:
        bind = session.get_bind()
        return bind.dialect.name == "sqlite"
    except Exception:
        return True


def _is_rcv_location(loc: Location) -> bool:
    return (
        "RCV" in (loc.zone or "").upper()
        or "RCV" in (loc.bin_code or "").upper()
    )


def _bangkok_today() -> date:
    return datetime.now(BANGKOK_TZ).date()


def _to_bangkok_date(dt: datetime) -> date:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(BANGKOK_TZ).date()


def _generate_receive_no(session: Session, receive_type: str) -> str:
    prefix = RECEIVE_PREFIX_MAP.get(receive_type, "RM")
    ym = datetime.now(BANGKOK_TZ).strftime("%Y%m")
    base = f"RCV-{prefix}-{ym}-"
    existing = session.exec(
        select(InboundOrder.receive_no)
        .where(InboundOrder.receive_no.startswith(base))
        .order_by(InboundOrder.id.desc())
    ).first()
    seq = 1
    if existing:
        try:
            seq = int(existing.split("-")[-1]) + 1
        except ValueError:
            seq = 1
    return f"{base}{seq:04d}"


def _generate_po_no(session: Session) -> str:
    ym = datetime.now(BANGKOK_TZ).strftime("%Y%m")
    base = f"PO-{ym}-"
    existing = session.exec(
        select(InboundOrder.reference_no)
        .where(InboundOrder.reference_no.startswith(base))
        .order_by(InboundOrder.id.desc())
    ).first()
    seq = 1
    if existing:
        try:
            seq = int(existing.split("-")[-1]) + 1
        except ValueError:
            seq = 1
    return f"{base}{seq:04d}"


def _matches_receive_type(item_type: str, receive_type: str) -> bool:
    it = (item_type or "").upper().strip()
    if receive_type == "RM":
        return it in ("RM", "BULK")
    return it == receive_type


def _resolve_job_meta(
    session: Session, job_ids: list[int]
) -> dict[int, tuple[str, str]]:
    unique_ids = list({int(jid) for jid in job_ids if jid})
    if not unique_ids:
        return {}
    jobs = list(
        session.exec(
            select(ProductionOrder).where(
                ProductionOrder.id.in_(unique_ids)  # type: ignore[union-attr]
            )
        ).all()
    )
    client_ids = list({j.client_id for j in jobs if j.client_id})
    client_map = (
        {
            c.id: c.name
            for c in session.exec(
                select(Client).where(Client.id.in_(client_ids))  # type: ignore[union-attr]
            ).all()
            if c.id is not None
        }
        if client_ids
        else {}
    )
    return {
        int(j.id): (j.order_no, client_map.get(j.client_id, "-"))
        for j in jobs
        if j.id is not None
    }


def _get_over_receive_pct(session: Session, order: InboundOrder) -> float:
    if order.production_order_id:
        job = session.get(ProductionOrder, order.production_order_id)
        if job is not None:
            val = getattr(job, "over_receive_pct", None)
            if val is not None:
                return float(val)
    return 10.0


def _build_order_detail(
    session: Session, order: InboundOrder
) -> InboundOrderDetailRead:
    wh = session.get(Warehouse, order.warehouse_id)
    supplier = session.get(Supplier, order.supplier_id) if order.supplier_id else None
    creator = session.get(User, order.created_by)

    lines = list(
        session.exec(
            select(InboundOrderLine)
            .where(InboundOrderLine.inbound_order_id == order.id)
            .order_by(InboundOrderLine.id)
        ).all()
    )
    prod_ids = list({ln.product_id for ln in lines})
    prod_map = (
        {
            p.id: p
            for p in session.exec(
                select(Product).where(Product.id.in_(prod_ids))  # type: ignore[union-attr]
            ).all()
            if p.id is not None
        }
        if prod_ids
        else {}
    )

    line_reads: list[InboundOrderLineRead] = []
    subtotal = 0.0
    total_received_qty = 0.0
    line_map: dict[int, InboundOrderLine] = {}
    for ln in lines:
        if ln.id is not None:
            line_map[ln.id] = ln
        p = prod_map.get(ln.product_id)
        rem = max(0.0, round(ln.ordered_qty - ln.received_qty, 4))
        over_qty = max(0.0, round(ln.received_qty - ln.ordered_qty, 4))
        line_total = round(ln.ordered_qty * ln.unit_price, 4)
        subtotal += line_total
        total_received_qty += ln.received_qty
        line_reads.append(
            InboundOrderLineRead(
                id=ln.id,  # type: ignore[arg-type]
                inbound_order_id=ln.inbound_order_id,
                product_id=ln.product_id,
                sku=p.sku if p else f"ID:{ln.product_id}",
                product_name=p.name if p else "ไม่พบข้อมูลสินค้า",
                product_nickname=p.nickname if p else None,
                item_type=p.item_type if p else order.receive_type,
                unit=p.unit if p else "PCS",
                qty_decimals=p.qty_decimals if p else None,
                effective_qty_decimals=get_effective_qty_decimals(
                    p.item_type if p else order.receive_type,
                    p.unit if p else "PCS",
                    p.qty_decimals if p else None,
                ),
                barcode=p.barcode if p else None,
                track_lot_expiry=bool(p.track_lot_expiry) if p else False,
                units_per_box=p.units_per_box if p else None,
                boxes_per_carton=p.boxes_per_carton if p else None,
                box_unit_name=p.box_unit_name if p else "กล่อง",
                carton_unit_name=p.carton_unit_name if p else "ลัง",
                cartons_per_pallet=p.cartons_per_pallet if p else None,
                pallet_ti=p.pallet_ti if p else None,
                pallet_hi=p.pallet_hi if p else None,
                pallet_unit_name=p.pallet_unit_name if p else "เลท",
                supplier_product_code=ln.supplier_product_code,
                ordered_qty=ln.ordered_qty,
                received_qty=ln.received_qty,
                remaining_qty=rem,
                over_qty=over_qty,
                unit_price=ln.unit_price,
                line_total=line_total,
                ana_no=ln.ana_no,
                production_lot_no=ln.production_lot_no,
                calc_note=ln.calc_note,
            )
        )

    subtotal = round(subtotal, 2)
    vat_amount = round(subtotal * (order.vat_percent / 100.0), 2)
    grand_total = round(subtotal + vat_amount, 2)

    receipts = list(
        session.exec(
            select(InboundReceipt)
            .where(InboundReceipt.inbound_order_id == order.id)
            .order_by(InboundReceipt.id.desc())
        ).all()
    )
    tx_ids = list({r.stock_transaction_id for r in receipts})
    loc_ids = list({r.location_id for r in receipts})
    user_ids = list({r.received_by for r in receipts})

    tx_map = (
        {
            t.id: t
            for t in session.exec(
                select(StockTransaction).where(StockTransaction.id.in_(tx_ids))  # type: ignore[union-attr]
            ).all()
            if t.id is not None
        }
        if tx_ids
        else {}
    )
    loc_map = (
        {
            l.id: l
            for l in session.exec(
                select(Location).where(Location.id.in_(loc_ids))  # type: ignore[union-attr]
            ).all()
            if l.id is not None
        }
        if loc_ids
        else {}
    )
    user_map = (
        {
            u.id: u
            for u in session.exec(
                select(User).where(User.id.in_(user_ids))  # type: ignore[union-attr]
            ).all()
            if u.id is not None
        }
        if user_ids
        else {}
    )

    receipt_reads: list[InboundReceiptRead] = []
    for r in receipts:
        ln = line_map.get(r.line_id)
        p = prod_map.get(ln.product_id) if ln else None
        tx = tx_map.get(r.stock_transaction_id)
        loc = loc_map.get(r.location_id)
        usr = user_map.get(r.received_by)
        receipt_reads.append(
            InboundReceiptRead(
                id=r.id,  # type: ignore[arg-type]
                inbound_order_id=r.inbound_order_id,
                line_id=r.line_id,
                request_id=r.request_id,
                stock_transaction_id=r.stock_transaction_id,
                doc_no=tx.doc_no if tx else f"TX-{r.stock_transaction_id}",
                product_id=ln.product_id if ln else 0,
                sku=p.sku if p else "-",
                product_name=p.name if p else "-",
                unit=p.unit if p else "PCS",
                location_id=r.location_id,
                warehouse_code=wh.code if wh else "-",
                zone=loc.zone if loc else "-",
                bin_code=loc.bin_code if loc else "-",
                quantity=r.quantity,
                lot_number=r.lot_number,
                mfg_date=r.mfg_date,
                expiry_date=r.expiry_date,
                receive_channel=getattr(r, "receive_channel", "DESKTOP") or "DESKTOP",
                received_by=r.received_by,
                received_by_name=usr.full_name if usr else "-",
                received_at=r.received_at,
            )
        )

    wh_locs = list(
        session.exec(
            select(Location)
            .where(
                Location.warehouse_id == order.warehouse_id,
                Location.is_active == True,  # noqa: E712
            )
            .order_by(Location.bin_code)
        ).all()
    )
    rcv_locs = [
        l
        for l in wh_locs
        if "RCV" in (l.zone or "").upper() or "RCV" in (l.bin_code or "").upper()
    ]
    staging = rcv_locs if rcv_locs else wh_locs
    staging_reads = [
        InboundStagingLocationRead(
            id=l.id,  # type: ignore[arg-type]
            warehouse_id=l.warehouse_id,
            zone=l.zone,
            bin_code=l.bin_code,
            description=l.description,
        )
        for l in staging
    ]

    can_cancel = (not order.is_cancelled) and (total_received_qty <= 1e-6)
    cancel_block_reason = None
    if order.is_cancelled:
        cancel_block_reason = "ใบรับนี้ถูกยกเลิกแล้ว"
    elif total_received_qty > 1e-6:
        cancel_block_reason = "รับเข้าสต็อกแล้ว · ยกเลิกใบรับไม่ได้"

    supplier_name = (
        "ฝ่ายผลิต"
        if order.source_mode == "PRODUCTION"
        else (supplier.name if supplier else "-")
    )
    job_no: Optional[str] = None
    job_client_name: Optional[str] = None
    if order.production_order_id:
        job_meta = _resolve_job_meta(session, [order.production_order_id]).get(
            order.production_order_id
        )
        if job_meta:
            job_no, job_client_name = job_meta

    return InboundOrderDetailRead(
        id=order.id,  # type: ignore[arg-type]
        receive_no=order.receive_no,
        receive_type=order.receive_type,
        source_mode=order.source_mode,
        warehouse_id=order.warehouse_id,
        warehouse_code=wh.code if wh else "-",
        warehouse_name=wh.name if wh else "-",
        supplier_id=order.supplier_id,
        supplier_name=supplier_name,
        production_order_id=order.production_order_id,
        job_no=job_no,
        job_client_name=job_client_name,
        reference_no=order.reference_no,
        supplier_doc_no=order.supplier_doc_no,
        document_date=order.document_date,
        vat_percent=order.vat_percent,
        subtotal=subtotal,
        vat_amount=vat_amount,
        grand_total=grand_total,
        formula_code=order.formula_code,
        formula_name=order.formula_name,
        production_sender=order.production_sender,
        remark=order.remark,
        status=order.status,
        is_closed=bool(getattr(order, "is_closed", False)),
        over_receive_pct=_get_over_receive_pct(session, order),
        is_cancelled=order.is_cancelled,
        can_cancel=can_cancel,
        cancel_block_reason=cancel_block_reason,
        cancel_reason=order.cancel_reason,
        cancelled_at=order.cancelled_at,
        created_by=order.created_by,
        created_by_name=creator.full_name if creator else "-",
        created_at=order.created_at,
        updated_at=order.updated_at,
        lines=line_reads,
        receipts=receipt_reads,
        staging_locations=staging_reads,
    )


@router.get("/api/inbound/orders", response_model=InboundOrderListResponse)
def list_inbound_orders(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("receiving", "read"))],
    receive_type: str = Query(default="ALL"),
    tab: str = Query(default="today"),
    q: Optional[str] = Query(default=None, max_length=120),
    order_status: str = Query(default="ALL", alias="status"),
    date_from: Optional[date] = Query(default=None),
    date_to: Optional[date] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
) -> InboundOrderListResponse:
    rtype = (receive_type or "ALL").strip().upper()
    tab_norm = (tab or "today").strip().lower()
    st_norm = (order_status or "ALL").strip().upper()
    today_bkk = _bangkok_today()

    all_orders = list(
        session.exec(select(InboundOrder).order_by(InboundOrder.id.desc())).all()
    )

    counts = {"RM": 0, "PKG": 0, "SEMI": 0, "FG": 0}
    for o in all_orders:
        if not o.is_cancelled and o.receive_type in counts:
            counts[o.receive_type] += 1

    type_scoped = (
        [o for o in all_orders if o.receive_type == rtype]
        if rtype in VALID_RECEIVE_TYPES
        else all_orders
    )

    tab_counts = {
        "today": sum(
            1 for o in type_scoped if _to_bangkok_date(o.created_at) == today_bkk
        ),
        "open": sum(
            1
            for o in type_scoped
            if not o.is_cancelled and o.status in ("OPEN", "PARTIAL")
        ),
    }

    if tab_norm == "today":
        filtered = [
            o for o in type_scoped if _to_bangkok_date(o.created_at) == today_bkk
        ]
    elif tab_norm == "open":
        filtered = [
            o
            for o in type_scoped
            if not o.is_cancelled and o.status in ("OPEN", "PARTIAL")
        ]
    else:
        filtered = list(type_scoped)
        if date_from is None and date_to is None:
            eff_to = today_bkk
            eff_from = _subtract_months(today_bkk, 3) + timedelta(days=1)
        elif date_from is not None and date_to is None:
            eff_from = date_from
            eff_to = min(today_bkk, date_from + timedelta(days=MAX_HISTORY_RANGE_DAYS - 1)) if date_from <= today_bkk else date_from + timedelta(days=MAX_HISTORY_RANGE_DAYS - 1)
        elif date_from is None and date_to is not None:
            eff_to = date_to
            eff_from = _subtract_months(date_to, 3) + timedelta(days=1)
        else:
            assert date_from is not None and date_to is not None
            if date_from > date_to:
                raise HTTPException(
                    status_code=400, detail="วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด"
                )
            if (date_to - date_from).days > MAX_HISTORY_RANGE_DAYS:
                raise HTTPException(
                    status_code=400,
                    detail="ค้นหาย้อนหลังได้ครั้งละไม่เกิน 3 เดือน กรุณาเลือกช่วงละ 3 เดือน",
                )
            eff_from = date_from
            eff_to = date_to
        filtered = [
            o for o in filtered if eff_from <= _to_bangkok_date(o.created_at) <= eff_to
        ]

    if st_norm == "CANCELLED":
        filtered = [o for o in filtered if o.is_cancelled]
    elif st_norm in ("OPEN", "PARTIAL", "COMPLETED"):
        filtered = [
            o for o in filtered if not o.is_cancelled and o.status == st_norm
        ]

    wh_ids = list({o.warehouse_id for o in all_orders})
    sup_ids = list({o.supplier_id for o in all_orders if o.supplier_id is not None})
    usr_ids = list({o.created_by for o in all_orders})

    wh_map = (
        {
            w.id: w
            for w in session.exec(
                select(Warehouse).where(Warehouse.id.in_(wh_ids))  # type: ignore[union-attr]
            ).all()
            if w.id is not None
        }
        if wh_ids
        else {}
    )
    sup_map = (
        {
            s.id: s
            for s in session.exec(
                select(Supplier).where(Supplier.id.in_(sup_ids))  # type: ignore[union-attr]
            ).all()
            if s.id is not None
        }
        if sup_ids
        else {}
    )
    usr_map = (
        {
            u.id: u
            for u in session.exec(
                select(User).where(User.id.in_(usr_ids))  # type: ignore[union-attr]
            ).all()
            if u.id is not None
        }
        if usr_ids
        else {}
    )

    job_map = _resolve_job_meta(
        session, [o.production_order_id for o in filtered if o.production_order_id]
    )
    job_ids_for_pct = list({o.production_order_id for o in filtered if o.production_order_id})
    job_over_pct_map: dict[int, float] = (
        {
            int(j.id): float(getattr(j, "over_receive_pct", 10.0) or 10.0)
            for j in session.exec(
                select(ProductionOrder).where(
                    ProductionOrder.id.in_(job_ids_for_pct)  # type: ignore[union-attr]
                )
            ).all()
            if j.id is not None
        }
        if job_ids_for_pct
        else {}
    )

    if q and q.strip():
        kw = q.strip().lower()
        filtered = [
            o
            for o in filtered
            if kw in o.receive_no.lower()
            or kw in o.reference_no.lower()
            or kw in (o.supplier_doc_no or "").lower()
            or kw in (o.production_sender or "").lower()
            or (
                o.supplier_id in sup_map
                and kw in sup_map[o.supplier_id].name.lower()
            )
            or (
                o.production_order_id in job_map
                and (
                    kw in job_map[o.production_order_id][0].lower()
                    or kw in job_map[o.production_order_id][1].lower()
                )
            )
            or (o.source_mode == "PRODUCTION" and kw in "ฝ่ายผลิต")
        ]

    total = len(filtered)
    start = (page - 1) * page_size
    page_orders = filtered[start : start + page_size]

    page_ids = [o.id for o in page_orders if o.id is not None]
    lines_by_order: dict[int, list[InboundOrderLine]] = {}
    if page_ids:
        for ln in session.exec(
            select(InboundOrderLine).where(
                InboundOrderLine.inbound_order_id.in_(page_ids)  # type: ignore[union-attr]
            )
        ).all():
            lines_by_order.setdefault(ln.inbound_order_id, []).append(ln)

    items: list[InboundOrderListItem] = []
    for o in page_orders:
        ol = lines_by_order.get(o.id or 0, [])
        total_lines = len(ol)
        total_ordered = round(sum(ln.ordered_qty for ln in ol), 4)
        total_received = round(sum(ln.received_qty for ln in ol), 4)
        subtotal = round(sum(ln.ordered_qty * ln.unit_price for ln in ol), 2)
        vat_amt = round(subtotal * (o.vat_percent / 100.0), 2)
        grand = round(subtotal + vat_amt, 2)
        wh = wh_map.get(o.warehouse_id)
        sup = sup_map.get(o.supplier_id) if o.supplier_id else None
        usr = usr_map.get(o.created_by)
        can_cancel = (not o.is_cancelled) and (total_received <= 1e-6)
        block_reason = (
            "ใบรับนี้ถูกยกเลิกแล้ว"
            if o.is_cancelled
            else ("รับเข้าสต็อกแล้ว · ยกเลิกใบรับไม่ได้" if total_received > 1e-6 else None)
        )

        job_info = (
            job_map.get(o.production_order_id) if o.production_order_id else None
        )
        items.append(
            InboundOrderListItem(
                id=o.id,  # type: ignore[arg-type]
                receive_no=o.receive_no,
                receive_type=o.receive_type,
                source_mode=o.source_mode,
                warehouse_id=o.warehouse_id,
                warehouse_code=wh.code if wh else "-",
                warehouse_name=wh.name if wh else "-",
                supplier_id=o.supplier_id,
                supplier_name=(
                    "ฝ่ายผลิต"
                    if o.source_mode == "PRODUCTION"
                    else (sup.name if sup else "-")
                ),
                production_order_id=o.production_order_id,
                job_no=job_info[0] if job_info else None,
                job_client_name=job_info[1] if job_info else None,
                reference_no=o.reference_no,
                supplier_doc_no=o.supplier_doc_no,
                document_date=o.document_date,
                vat_percent=o.vat_percent,
                subtotal=subtotal,
                vat_amount=vat_amt,
                grand_total=grand,
                total_lines=total_lines,
                total_ordered_qty=total_ordered,
                total_received_qty=total_received,
                status=o.status,
                is_closed=bool(getattr(o, "is_closed", False)),
                over_receive_pct=(
                    job_over_pct_map.get(o.production_order_id, 10.0)
                    if o.production_order_id
                    else 10.0
                ),
                is_cancelled=o.is_cancelled,
                can_cancel=can_cancel,
                cancel_block_reason=block_reason,
                created_by=o.created_by,
                created_by_name=usr.full_name if usr else "-",
                created_at=o.created_at,
                updated_at=o.updated_at,
            )
        )

    return InboundOrderListResponse(
        total=total,
        page=page,
        page_size=page_size,
        counts=counts,
        tab_counts=tab_counts,
        data=items,
    )


@router.get("/api/inbound/job-options", response_model=list[InboundJobOptionRead])
def list_inbound_job_options(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("receiving", "read"))],
    include_completed: bool = Query(default=False),
    q: Optional[str] = Query(default=None, max_length=120),
) -> list[InboundJobOptionRead]:
    stmt = select(ProductionOrder).order_by(ProductionOrder.id.desc())
    if not include_completed:
        stmt = stmt.where(ProductionOrder.stage != "COMPLETED")
    if q and q.strip():
        tokens = [tok for tok in q.strip().split() if tok][:8]
        for tok in tokens:
            escaped = f"%{_escape_like(tok)}%"
            stmt = stmt.where(
                or_(
                    ProductionOrder.order_no.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                    ProductionOrder.po_reference.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                )
            )
    jobs = list(session.exec(stmt.limit(100)).all())
    if not jobs:
        return []
    client_ids = list({j.client_id for j in jobs if j.client_id})
    prod_ids = list({j.product_id for j in jobs if j.product_id})
    client_map = (
        {
            c.id: c.name
            for c in session.exec(
                select(Client).where(Client.id.in_(client_ids))  # type: ignore[union-attr]
            ).all()
            if c.id is not None
        }
        if client_ids
        else {}
    )
    prod_map = (
        {
            p.id: p
            for p in session.exec(
                select(Product).where(Product.id.in_(prod_ids))  # type: ignore[union-attr]
            ).all()
            if p.id is not None
        }
        if prod_ids
        else {}
    )
    return [
        InboundJobOptionRead(
            id=j.id,  # type: ignore[arg-type]
            order_no=j.order_no,
            po_reference=j.po_reference,
            client_name=client_map.get(j.client_id, "-"),
            product_id=j.product_id,
            product_sku=prod_map[j.product_id].sku if j.product_id in prod_map else "-",
            product_name=prod_map[j.product_id].name if j.product_id in prod_map else "-",
            target_qty=j.target_qty,
            delivered_qty=j.delivered_qty,
            stage=j.stage,
            priority=j.priority,
        )
        for j in jobs
    ]


@router.post(
    "/api/inbound/orders",
    response_model=InboundOrderDetailRead,
    status_code=status.HTTP_201_CREATED,
)
def create_inbound_order(
    payload: InboundOrderCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("receiving", "create"))],
) -> InboundOrderDetailRead:
    rtype = (payload.receive_type or "").strip().upper()
    smode = (payload.source_mode or "").strip().upper()
    if rtype not in VALID_RECEIVE_TYPES:
        raise HTTPException(
            status_code=400, detail=f"ประเภทใบรับไม่ถูกต้อง: {rtype}"
        )
    if smode not in VALID_SOURCE_MODES:
        raise HTTPException(
            status_code=400, detail=f"โหมดการรับเข้าไม่ถูกต้อง: {smode}"
        )
    if rtype == "FG" and smode != "PRODUCTION":
        raise HTTPException(
            status_code=400,
            detail="การรับสินค้า FG ต้องใช้โหมดใบรับจากการผลิต (PRODUCTION)",
        )
    if rtype != "FG" and smode == "PRODUCTION":
        raise HTTPException(
            status_code=400,
            detail="โหมดรับจากการผลิตใช้ได้เฉพาะสินค้าสำเร็จรูป (FG)",
        )

    wh = session.get(Warehouse, payload.warehouse_id)
    if not wh or not wh.is_active:
        raise HTTPException(status_code=400, detail="ไม่พบคลังสินค้าที่เลือกหรือคลังถูกปิดใช้งาน")

    supplier: Optional[Supplier] = None
    if smode in ("EXISTING_PO", "NEW_PO"):
        if not payload.supplier_id:
            raise HTTPException(
                status_code=400, detail="กรุณาเลือกผู้จำหน่าย / คู่ค้า (Supplier)"
            )
        supplier = session.get(Supplier, payload.supplier_id)
        if not supplier or not supplier.is_active:
            raise HTTPException(
                status_code=400, detail="ไม่พบข้อมูลผู้จำหน่ายที่เลือกหรือถูกปิดใช้งาน"
            )

    ref_no = (payload.reference_no or "").strip()
    sup_doc_no = (payload.supplier_doc_no or "").strip() or None

    if smode == "NEW_PO":
        ref_no = _generate_po_no(session)
    elif smode == "EXISTING_PO":
        if not ref_no:
            raise HTTPException(status_code=400, detail="กรุณากรอกเลขที่ PO ที่มีอยู่")
        if rtype == "PKG" and not sup_doc_no:
            raise HTTPException(
                status_code=400,
                detail="รับบรรจุภัณฑ์ (PK) แบบมี PO กรุณากรอกเลขใบส่งสินค้า / ใบกำกับ",
            )
    elif smode == "PRODUCTION":
        if not sup_doc_no:
            raise HTTPException(
                status_code=400, detail="กรุณากรอกเลขที่เอกสารใบรับจากฝ่ายผลิต"
            )
        if not ref_no:
            raise HTTPException(
                status_code=400, detail="กรุณากรอกเลขใบสั่งผลิต (MO)"
            )

    # Duplicate-line guard (PO: unique product_id; PRODUCTION: unique product_id+ana_no+production_lot_no)
    seen_line_keys: set[object] = set()
    for ln in payload.lines:
        if smode == "PRODUCTION":
            lkey: object = (
                ln.product_id,
                (ln.ana_no or "").strip().upper(),
                (ln.production_lot_no or "").strip().upper(),
            )
            if lkey in seen_line_keys:
                raise HTTPException(
                    status_code=400,
                    detail="พบรายการสินค้าและ ANA/Lot ซ้ำในใบรับเดียวกัน กรุณารวมจำนวนหรือแยก ANA/Lot",
                )
        else:
            lkey = ln.product_id
            if lkey in seen_line_keys:
                raise HTTPException(
                    status_code=400,
                    detail="พบสินค้าซ้ำบรรทัดในใบรับ PO เดียวกัน กรุณารวมจำนวนให้อยู่ในบรรทัดเดียว",
                )
        seen_line_keys.add(lkey)

    # Strict Idempotency guard (request_id + payload match)
    req_id = (payload.request_id or "").strip() or None
    if req_id:
        existing_stmt = select(InboundOrder).where(InboundOrder.request_id == req_id)
        if not _is_sqlite_session(session):
            existing_stmt = existing_stmt.with_for_update()
        existing_order = session.exec(existing_stmt).first()
        if existing_order:
            if existing_order.is_cancelled:
                raise HTTPException(
                    status_code=409,
                    detail="ใบรับจากรหัสคำขอนี้ถูกยกเลิกแล้ว กรุณาสร้างรายการใหม่",
                )
            existing_lines = list(
                session.exec(
                    select(InboundOrderLine).where(
                        InboundOrderLine.inbound_order_id == existing_order.id
                    )
                ).all()
            )
            canon_existing = sorted(
                (
                    l.product_id,
                    round(l.ordered_qty, 4),
                    0.0 if smode == "PRODUCTION" else round(l.unit_price, 4),
                    (l.ana_no or "").strip(),
                    (l.production_lot_no or "").strip(),
                )
                for l in existing_lines
            )
            canon_payload = sorted(
                (
                    l.product_id,
                    round(l.ordered_qty, 4),
                    0.0 if smode == "PRODUCTION" else round(l.unit_price, 4),
                    (l.ana_no or "").strip(),
                    (l.production_lot_no or "").strip(),
                )
                for l in payload.lines
            )
            expected_vat = 0.0 if smode == "PRODUCTION" else round(payload.vat_percent, 2)
            expected_sup = supplier.id if supplier else None
            header_mismatch = (
                existing_order.receive_type != rtype
                or existing_order.source_mode != smode
                or existing_order.warehouse_id != payload.warehouse_id
                or existing_order.supplier_id != expected_sup
                or existing_order.production_order_id != payload.production_order_id
                or (smode != "NEW_PO" and existing_order.reference_no != ref_no)
                or (existing_order.supplier_doc_no or None) != sup_doc_no
                or existing_order.document_date != payload.document_date
                or round(existing_order.vat_percent, 2) != expected_vat
            )
            if header_mismatch or canon_existing != canon_payload:
                raise HTTPException(
                    status_code=409,
                    detail="รหัสคำขอ (request_id) ถูกใช้กับใบรับข้อมูลอื่นแล้ว กรุณาตรวจสอบรายการเดิม",
                )
            return _build_order_detail(session, existing_order)

    # Validate products freely by category (no manufacturer-link table required)
    for idx, ln in enumerate(payload.lines, start=1):
        product = session.get(Product, ln.product_id)
        if not product or not product.is_active:
            raise HTTPException(
                status_code=400,
                detail=f"รายการที่ {idx}: ไม่พบสินค้าหรือสินค้าถูกปิดใช้งาน",
            )
        if not _matches_receive_type(product.item_type, rtype):
            disp_type = "PK" if rtype == "PKG" else rtype
            raise HTTPException(
                status_code=400,
                detail=f"รายการที่ {idx} ({product.sku}): ไม่ใช่สินค้าในหมวด {disp_type}",
            )
        eff_decimals = get_effective_qty_decimals(
            product.item_type, product.unit, product.qty_decimals
        )
        validate_qty_precision(
            ln.ordered_qty,
            eff_decimals,
            product.sku,
            f"รายการที่ {idx} จำนวนตามเอกสาร",
        )
        if smode == "NEW_PO" and ln.unit_price <= 0:
            raise HTTPException(
                status_code=400,
                detail=f"รายการที่ {idx} ({product.sku}): โหมดสร้าง PO กรุณาระบุราคาต่อหน่วยมากกว่า 0",
            )

    linked_job: Optional[ProductionOrder] = None
    if payload.production_order_id is not None:
        linked_job = session.get(ProductionOrder, payload.production_order_id)
        if not linked_job:
            raise HTTPException(
                status_code=400, detail="ไม่พบใบงานผลิต (Job) ที่เลือก"
            )

    receive_no = _generate_receive_no(session, rtype)
    order = InboundOrder(
        receive_no=receive_no,
        request_id=req_id,
        receive_type=rtype,
        source_mode=smode,
        warehouse_id=payload.warehouse_id,
        supplier_id=supplier.id if supplier else None,
        production_order_id=linked_job.id if linked_job else None,
        reference_no=ref_no,
        supplier_doc_no=sup_doc_no,
        document_date=payload.document_date,
        vat_percent=0.0 if smode == "PRODUCTION" else round(payload.vat_percent, 2),
        formula_code=(payload.formula_code or "").strip() or None,
        formula_name=(payload.formula_name or "").strip() or None,
        production_sender=(payload.production_sender or "").strip() or None,
        remark=(payload.remark or "").strip() or None,
        status="OPEN",
        is_cancelled=False,
        created_by=current_user.id,  # type: ignore[arg-type]
    )
    session.add(order)
    session.flush()

    for ln in payload.lines:
        session.add(
            InboundOrderLine(
                inbound_order_id=order.id,  # type: ignore[arg-type]
                product_id=ln.product_id,
                supplier_product_code=(ln.supplier_product_code or "").strip() or None,
                ordered_qty=round(ln.ordered_qty, 4),
                received_qty=0.0,
                unit_price=0.0 if smode == "PRODUCTION" else round(ln.unit_price, 4),
                ana_no=(ln.ana_no or "").strip() or None,
                production_lot_no=(ln.production_lot_no or "").strip() or None,
                calc_note=(ln.calc_note or "").strip() or None,
            )
        )

    session.commit()
    session.refresh(order)

    log_security_event(
        "INBOUND_ORDER_CREATED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.receive_no,
        detail=(
            f"type={rtype} mode={smode} ref={ref_no} "
            f"job={linked_job.order_no if linked_job else '-'} lines={len(payload.lines)}"
        ),
    )

    return _build_order_detail(session, order)


@router.get("/api/inbound/orders/{order_id}", response_model=InboundOrderDetailRead)
def get_inbound_order_detail(
    order_id: int,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("receiving", "read"))],
) -> InboundOrderDetailRead:
    order = session.get(InboundOrder, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบใบรับสินค้านี้")
    return _build_order_detail(session, order)


@router.post(
    "/api/inbound/orders/{order_id}/receive",
    response_model=InboundOrderDetailRead,
)
def confirm_inbound_receive(
    order_id: int,
    payload: InboundReceiveConfirm,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("receiving", "create"))],
) -> InboundOrderDetailRead:
    channel = (payload.receive_channel or "DESKTOP").strip().upper()
    if channel not in VALID_RECEIVE_CHANNELS:
        raise HTTPException(
            status_code=400,
            detail=f"ช่องทางการรับไม่ถูกต้อง: {payload.receive_channel}",
        )

    is_sqlite = _is_sqlite_session(session)
    order_stmt = select(InboundOrder).where(InboundOrder.id == order_id)
    if not is_sqlite:
        order_stmt = order_stmt.with_for_update()
    order = session.exec(order_stmt).first()
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบใบรับสินค้านี้")

    line_stmt = select(InboundOrderLine).where(
        InboundOrderLine.id == payload.line_id,
        InboundOrderLine.inbound_order_id == order_id,
    )
    if not is_sqlite:
        line_stmt = line_stmt.with_for_update()
    line = session.exec(line_stmt).first()

    # Idempotency guard (request_id + payload match)
    req_id = payload.request_id.strip()
    existing_receipt = session.exec(
        select(InboundReceipt).where(InboundReceipt.request_id == req_id)
    ).first()
    if existing_receipt:
        expected_raw_lot = (
            line.production_lot_no
            if line and order.source_mode == "PRODUCTION" and line.production_lot_no
            else payload.lot_number
        )
        expected_lot = normalize_lot(expected_raw_lot)
        mismatch = (
            existing_receipt.inbound_order_id != order_id
            or existing_receipt.line_id != payload.line_id
            or existing_receipt.location_id != payload.location_id
            or abs(round(existing_receipt.quantity, 4) - round(payload.quantity, 4)) > 1e-6
            or (existing_receipt.lot_number or "-") != expected_lot
            or existing_receipt.mfg_date != payload.mfg_date
            or existing_receipt.expiry_date != payload.expiry_date
        )
        if mismatch:
            raise HTTPException(
                status_code=409,
                detail="รหัสคำขอนี้ถูกใช้กับข้อมูลรับสินค้าอื่นแล้ว กรุณาตรวจประวัติ",
            )
        return _build_order_detail(session, order)

    if order.is_cancelled:
        raise HTTPException(status_code=400, detail="ใบรับนี้ถูกยกเลิกแล้ว ไม่สามารถตรวจรับได้")
    if bool(getattr(order, "is_closed", False)):
        raise HTTPException(
            status_code=400, detail="ใบรับนี้ถูกปิดถาวรแล้ว ไม่สามารถตรวจรับเพิ่มได้"
        )
    if not line:
        raise HTTPException(status_code=404, detail="ไม่พบรายการสินค้าในใบรับนี้")

    is_production = order.source_mode == "PRODUCTION"
    remaining = round(line.ordered_qty - line.received_qty, 4)
    new_total = round(line.received_qty + payload.quantity, 4)
    over_qty = 0.0
    over_pct = 0.0
    allowed_over_pct = _get_over_receive_pct(session, order)

    if not is_production:
        if order.status == "COMPLETED":
            raise HTTPException(status_code=400, detail="ใบรับนี้ตรวจรับครบแล้ว")
        if payload.quantity > remaining + 1e-6:
            raise HTTPException(
                status_code=400,
                detail=f"จำนวนที่รับ ({payload.quantity}) เกินยอดคงค้างตามเอกสาร ({remaining})",
            )
    elif new_total > line.ordered_qty + 1e-6:
        over_qty = round(new_total - line.ordered_qty, 4)
        over_pct = (
            round((over_qty / line.ordered_qty) * 100.0, 2)
            if line.ordered_qty > 0
            else 100.0
        )
        if not (payload.note and payload.note.strip()):
            raise HTTPException(
                status_code=400,
                detail="การรับสินค้า FG เกินแผนผลิต กรุณาระบุหมายเหตุ/เหตุผลก่อนยืนยัน",
            )
        if over_pct > allowed_over_pct + 1e-6 and current_user.role != "admin":
            log_security_event(
                "INBOUND_OVER_RECEIVE_DENIED",
                actor=current_user.username,
                client_ip=extract_client_ip(request),
                target=order.receive_no,
                detail=(
                    f"channel={channel} line={line.id} over_qty={over_qty} "
                    f"over_pct={over_pct} allowed_pct={allowed_over_pct}"
                ),
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"ยอดเกินแผน +{over_pct:.1f}% เกินเพดานที่กำหนด ({allowed_over_pct:.1f}%) "
                    "ต้องให้ผู้ดูแลระบบ (Admin) อนุมัติ"
                ),
            )

    loc = session.get(Location, payload.location_id)
    if not loc or not loc.is_active or loc.warehouse_id != order.warehouse_id:
        raise HTTPException(
            status_code=400,
            detail="ตำแหน่งรับเข้าไม่ถูกต้องหรือไม่ได้อยู่ในคลังเดียวกับใบรับ",
        )

    # Strict RCV zone guard when warehouse has active RCV staging locations
    wh_active_locs = list(
        session.exec(
            select(Location).where(
                Location.warehouse_id == order.warehouse_id,
                Location.is_active == True,  # noqa: E712
            )
        ).all()
    )
    if any(_is_rcv_location(wl) for wl in wh_active_locs) and not _is_rcv_location(loc):
        raise HTTPException(
            status_code=400,
            detail="กรุณาเลือกตำแหน่งจุดพักรับเข้า (โซน RCV) ในคลังนี้เท่านั้น",
        )

    product = session.get(Product, line.product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้าในระบบ")

    eff_decimals = get_effective_qty_decimals(
        product.item_type, product.unit, product.qty_decimals
    )
    validate_qty_precision(
        payload.quantity, eff_decimals, product.sku, "จำนวนที่ตรวจรับ"
    )

    raw_lot = (
        line.production_lot_no
        if order.source_mode == "PRODUCTION" and line.production_lot_no
        else payload.lot_number
    )
    lot_no = normalize_lot(raw_lot)

    note_parts = [f"[ตรวจรับ {order.receive_no}]"]
    if order.source_mode == "PRODUCTION" and line.ana_no:
        note_parts.append(f"ANA:{line.ana_no}")
    if over_qty > 0:
        note_parts.append(f"[รับเกินแผน +{over_qty} (+{over_pct:.1f}%)]")
    if payload.note and payload.note.strip():
        note_parts.append(payload.note.strip())

    tx_payload = StockTransactionCreate(
        tx_type="INBOUND",
        supplier_id=order.supplier_id,
        reference_no=f"{order.receive_no} · {order.reference_no}"[:80],
        note=" ".join(note_parts)[:300],
        items=[
            {
                "product_id": line.product_id,
                "to_location_id": loc.id,
                "lot_number": lot_no,
                "mfg_date": payload.mfg_date,
                "expiry_date": payload.expiry_date,
                "quantity": round(payload.quantity, 4),
                "unit_cost": (
                    line.unit_price if line.unit_price > 0 else product.cost_price
                ),
                "calc_note": line.calc_note,
            }
        ],
    )

    tx_read = create_stock_transaction(
        session,
        tx_payload,
        current_user,
        client_ip=extract_client_ip(request),
    )

    line.received_qty = round(line.received_qty + payload.quantity, 4)
    session.add(
        InboundReceipt(
            inbound_order_id=order.id,  # type: ignore[arg-type]
            line_id=line.id,  # type: ignore[arg-type]
            request_id=req_id,
            stock_transaction_id=tx_read.id,
            location_id=loc.id,  # type: ignore[arg-type]
            quantity=round(payload.quantity, 4),
            lot_number=lot_no,
            mfg_date=payload.mfg_date,
            expiry_date=payload.expiry_date,
            receive_channel=channel,
            received_by=current_user.id,  # type: ignore[arg-type]
        )
    )

    all_lines = list(
        session.exec(
            select(InboundOrderLine).where(
                InboundOrderLine.inbound_order_id == order.id
            )
        ).all()
    )
    all_complete = all(ln.received_qty >= ln.ordered_qty - 1e-6 for ln in all_lines)
    order.status = "COMPLETED" if all_complete else "PARTIAL"
    order.updated_at = utc_now()
    session.commit()
    session.refresh(order)

    log_security_event(
        "INBOUND_RECEIVED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.receive_no,
        detail=(
            f"channel={channel} sku={product.sku} qty={round(payload.quantity, 4)} "
            f"loc={loc.bin_code} lot={lot_no}"
            + (f" over_qty={over_qty} over_pct={over_pct}" if over_qty > 0 else "")
        ),
    )
    if over_qty > 0:
        log_security_event(
            "INBOUND_OVER_RECEIVED",
            actor=current_user.username,
            client_ip=extract_client_ip(request),
            target=order.receive_no,
            detail=(
                f"channel={channel} sku={product.sku} role={current_user.role} "
                f"ordered={line.ordered_qty} new_total={new_total} "
                f"over_qty={over_qty} over_pct={over_pct} allowed={allowed_over_pct} "
                f"note={(payload.note or '').strip()[:120]}"
            ),
        )

    return _build_order_detail(session, order)


@router.post(
    "/api/inbound/orders/{order_id}/close",
    response_model=InboundOrderDetailRead,
)
def close_inbound_order(
    order_id: int,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("receiving", "create"))],
) -> InboundOrderDetailRead:
    is_sqlite = _is_sqlite_session(session)
    stmt = select(InboundOrder).where(InboundOrder.id == order_id)
    if not is_sqlite:
        stmt = stmt.with_for_update()
    order = session.exec(stmt).first()
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบใบรับสินค้านี้")
    if order.is_cancelled:
        raise HTTPException(status_code=400, detail="ใบรับนี้ถูกยกเลิกไปแล้ว")
    if bool(getattr(order, "is_closed", False)):
        raise HTTPException(status_code=400, detail="ใบรับนี้ถูกปิดถาวรแล้ว")

    order.is_closed = True
    order.updated_at = utc_now()
    session.add(order)
    session.commit()
    session.refresh(order)

    log_security_event(
        "INBOUND_ORDER_CLOSED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.receive_no,
        detail=f"status={order.status}",
    )

    return _build_order_detail(session, order)


@router.post(
    "/api/inbound/orders/{order_id}/cancel",
    response_model=InboundOrderDetailRead,
)
def cancel_inbound_order(
    order_id: int,
    payload: InboundCancelRequest,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("receiving", "create"))],
) -> InboundOrderDetailRead:
    order = session.get(InboundOrder, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบใบรับสินค้านี้")
    if order.is_cancelled:
        raise HTTPException(status_code=400, detail="ใบรับนี้ถูกยกเลิกไปแล้ว")

    lines = list(
        session.exec(
            select(InboundOrderLine).where(
                InboundOrderLine.inbound_order_id == order.id
            )
        ).all()
    )
    if any(ln.received_qty > 1e-6 for ln in lines):
        raise HTTPException(
            status_code=400,
            detail="ไม่สามารถยกเลิกได้ เนื่องจากมีการตรวจรับสินค้าเข้าสต็อกไปแล้ว",
        )

    order.is_cancelled = True
    order.status = "CANCELLED"
    order.cancelled_by = current_user.id
    order.cancelled_at = utc_now()
    order.cancel_reason = (payload.reason or "").strip() or None
    order.updated_at = utc_now()
    session.commit()
    session.refresh(order)

    log_security_event(
        "INBOUND_ORDER_CANCELLED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.receive_no,
        detail=f"reason={order.cancel_reason or '-'}",
    )

    return _build_order_detail(session, order)


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.post("/api/inbound/scan-resolve", response_model=InboundScanResolveRead)
def resolve_inbound_scan(
    payload: InboundScanResolveRequest,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("receiving", "read"))],
) -> InboundScanResolveRead:
    cleaned = payload.raw_code.strip()
    if not cleaned:
        return InboundScanResolveRead(
            match_type="NOT_FOUND",
            normalized_code="",
            message="ไม่พบข้อความจากการสแกน",
        )

    upper = cleaned.upper()
    lower = cleaned.lower()

    active_order: Optional[InboundOrder] = None
    target_wh_id: Optional[int] = payload.warehouse_id
    if payload.order_id is not None:
        active_order = session.get(InboundOrder, payload.order_id)
        if active_order is not None:
            target_wh_id = active_order.warehouse_id

    # 1. Check ORDER (Document: RCV-, PO-, MO-, supplier_doc_no, or linked Job ORD-/JOB-)
    matched_job: Optional[ProductionOrder] = session.exec(
        select(ProductionOrder).where(func.upper(ProductionOrder.order_no) == upper)
    ).first()

    if payload.order_id is None or upper.startswith(("RCV-", "PO-", "MO-", "ORD-", "JOB-")):
        order_clauses = [
            func.upper(InboundOrder.receive_no) == upper,
            func.upper(InboundOrder.reference_no) == upper,
            func.upper(InboundOrder.supplier_doc_no) == upper,
        ]
        if matched_job is not None and matched_job.id is not None:
            order_clauses.append(InboundOrder.production_order_id == matched_job.id)
        matching_orders = list(
            session.exec(
                select(InboundOrder)
                .where(
                    InboundOrder.is_cancelled == False,  # noqa: E712
                    or_(*order_clauses),
                )
                .order_by(InboundOrder.id.desc())
            ).all()
        )
        if matching_orders:
            chosen = next(
                (o for o in matching_orders if o.status in ("OPEN", "PARTIAL")),
                matching_orders[0],
            )
            chosen_job_no: Optional[str] = None
            if chosen.production_order_id:
                j_meta = _resolve_job_meta(session, [chosen.production_order_id]).get(
                    chosen.production_order_id
                )
                if j_meta:
                    chosen_job_no = j_meta[0]
            return InboundScanResolveRead(
                match_type="ORDER",
                normalized_code=upper,
                order_id=chosen.id,
                receive_no=chosen.receive_no,
                receive_type=chosen.receive_type,
                order_status=chosen.status,
                production_order_id=chosen.production_order_id,
                job_no=chosen_job_no,
                warehouse_id=chosen.warehouse_id,
                message=f"พบใบรับสินค้า {chosen.receive_no}",
            )

    # 2. Check LOCATION (Bin Code)
    loc_stmt = select(Location).where(
        Location.is_active == True,  # noqa: E712
        func.upper(Location.bin_code) == upper,
    )
    if target_wh_id is not None:
        loc_stmt = loc_stmt.where(Location.warehouse_id == target_wh_id)
    loc = session.exec(loc_stmt).first()
    if loc:
        return InboundScanResolveRead(
            match_type="LOCATION",
            normalized_code=loc.bin_code,
            location_id=loc.id,
            bin_code=loc.bin_code,
            zone=loc.zone,
            warehouse_id=loc.warehouse_id,
            message=f"พบตำแหน่ง {loc.bin_code}",
        )

    # 3. Check PRODUCT (active only: barcode/sku -> nickname -> alt_codes exact token)
    product = session.exec(
        select(Product).where(
            Product.is_active == True,  # noqa: E712
            or_(
                Product.barcode == cleaned,
                Product.sku == upper,
                Product.sku == cleaned,
            ),
        )
    ).first()
    if not product:
        product = session.exec(
            select(Product).where(
                Product.is_active == True,  # noqa: E712
                func.lower(Product.nickname) == lower,  # type: ignore[arg-type]
            )
        ).first()
    if not product:
        escaped = _escape_like(cleaned)
        alt_candidates = session.exec(
            select(Product).where(
                Product.is_active == True,  # noqa: E712
                Product.alt_codes.ilike(f"%{escaped}%", escape="\\"),  # type: ignore[union-attr]
            )
        ).all()
        for cand in alt_candidates:
            tokens = {
                tok.strip().lower()
                for tok in (cand.alt_codes or "").split(",")
                if tok.strip()
            }
            if lower in tokens:
                product = cand
                break

    if product:
        prod_read = build_products_read(session, [product])[0]
        check_rtype = (
            active_order.receive_type
            if active_order is not None
            else (payload.receive_type.strip().upper() if payload.receive_type else None)
        )
        category_mismatch = bool(
            check_rtype and not _matches_receive_type(product.item_type, check_rtype)
        )
        matched_line_id: Optional[int] = None
        remaining_qty: Optional[float] = None
        if active_order is not None and active_order.id is not None:
            order_lines = list(
                session.exec(
                    select(InboundOrderLine)
                    .where(
                        InboundOrderLine.inbound_order_id == active_order.id,
                        InboundOrderLine.product_id == product.id,
                    )
                    .order_by(InboundOrderLine.id)
                ).all()
            )
            if order_lines:
                chosen_line = next(
                    (ln for ln in order_lines if ln.ordered_qty - ln.received_qty > 1e-6),
                    order_lines[0],
                )
                matched_line_id = chosen_line.id
                remaining_qty = max(
                    0.0, round(chosen_line.ordered_qty - chosen_line.received_qty, 4)
                )

        if category_mismatch:
            disp_type = "PK" if check_rtype == "PKG" else (check_rtype or "-")
            msg = f"สินค้า {product.sku} ไม่อยู่ในหมวด {disp_type}"
        elif active_order is not None and matched_line_id is None:
            msg = f"ไม่พบสินค้า {product.sku} ในใบรับ {active_order.receive_no}"
        else:
            msg = f"พบสินค้า {product.sku} · {product.name}"

        return InboundScanResolveRead(
            match_type="PRODUCT",
            normalized_code=product.sku,
            product=prod_read,
            matched_line_id=matched_line_id,
            remaining_qty=remaining_qty,
            category_mismatch=category_mismatch,
            message=msg,
        )

    if matched_job is not None and matched_job.id is not None:
        return InboundScanResolveRead(
            match_type="JOB",
            normalized_code=matched_job.order_no,
            production_order_id=matched_job.id,
            job_no=matched_job.order_no,
            message=f"พบใบงานผลิต {matched_job.order_no}",
        )

    return InboundScanResolveRead(
        match_type="NOT_FOUND",
        normalized_code=cleaned,
        message=f"ไม่พบรหัส '{cleaned}' ในระบบ",
    )
