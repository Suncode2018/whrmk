from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlmodel import Session, select

from app.core.audit import log_security_event
from app.core.database import get_session
from app.core.permissions import require_permission
from app.core.rate_limit import extract_client_ip
from app.models.entities import (
    InboundOrder,
    InboundOrderLine,
    InboundReceipt,
    Location,
    Product,
    StockTransaction,
    Supplier,
    User,
    Warehouse,
    utc_now,
)
from app.schemas.api_schemas import (
    InboundCancelRequest,
    InboundOrderCreate,
    InboundOrderDetailRead,
    InboundOrderLineRead,
    InboundOrderListItem,
    InboundOrderListResponse,
    InboundReceiptRead,
    InboundReceiveConfirm,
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
RECEIVE_PREFIX_MAP = {"RM": "RM", "PKG": "PK", "SEMI": "SEMI", "FG": "FG"}
BANGKOK_TZ = timezone(timedelta(hours=7))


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
        if date_from:
            filtered = [
                o for o in filtered if _to_bangkok_date(o.created_at) >= date_from
            ]
        if date_to:
            filtered = [
                o for o in filtered if _to_bangkok_date(o.created_at) <= date_to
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
    elif smode == "PRODUCTION":
        if not sup_doc_no:
            raise HTTPException(
                status_code=400, detail="กรุณากรอกเลขที่เอกสารใบรับจากฝ่ายผลิต"
            )
        if not ref_no:
            raise HTTPException(
                status_code=400, detail="กรุณากรอกเลขใบสั่งผลิต (MO)"
            )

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

    receive_no = _generate_receive_no(session, rtype)
    order = InboundOrder(
        receive_no=receive_no,
        receive_type=rtype,
        source_mode=smode,
        warehouse_id=payload.warehouse_id,
        supplier_id=supplier.id if supplier else None,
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
        detail=f"type={rtype} mode={smode} ref={ref_no} lines={len(payload.lines)}",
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
    order = session.get(InboundOrder, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบใบรับสินค้านี้")

    # Idempotency guard: if this RequestId was already processed, return current detail
    existing_receipt = session.exec(
        select(InboundReceipt).where(
            InboundReceipt.request_id == payload.request_id.strip()
        )
    ).first()
    if existing_receipt:
        if existing_receipt.inbound_order_id != order_id:
            raise HTTPException(
                status_code=409,
                detail="Request ID นี้ถูกใช้งานในใบรับอื่นแล้ว กรุณาลองใหม่อีกครั้ง",
            )
        return _build_order_detail(session, order)

    if order.is_cancelled:
        raise HTTPException(status_code=400, detail="ใบรับนี้ถูกยกเลิกแล้ว ไม่สามารถตรวจรับได้")
    if order.status == "COMPLETED":
        raise HTTPException(status_code=400, detail="ใบรับนี้ตรวจรับครบแล้ว")

    line = session.get(InboundOrderLine, payload.line_id)
    if not line or line.inbound_order_id != order.id:
        raise HTTPException(status_code=404, detail="ไม่พบรายการสินค้าในใบรับนี้")

    remaining = round(line.ordered_qty - line.received_qty, 4)
    if payload.quantity > remaining + 1e-6:
        raise HTTPException(
            status_code=400,
            detail=f"จำนวนที่รับ ({payload.quantity}) เกินยอดคงค้างตามเอกสาร ({remaining})",
        )

    loc = session.get(Location, payload.location_id)
    if not loc or not loc.is_active or loc.warehouse_id != order.warehouse_id:
        raise HTTPException(
            status_code=400,
            detail="ตำแหน่งรับเข้าไม่ถูกต้องหรือไม่ได้อยู่ในคลังเดียวกับใบรับ",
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
            request_id=payload.request_id.strip(),
            stock_transaction_id=tx_read.id,
            location_id=loc.id,  # type: ignore[arg-type]
            quantity=round(payload.quantity, 4),
            lot_number=lot_no,
            mfg_date=payload.mfg_date,
            expiry_date=payload.expiry_date,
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
