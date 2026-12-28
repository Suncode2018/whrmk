from datetime import date, datetime, timezone
import math
from typing import Optional
from fastapi import HTTPException, status
from sqlmodel import Session, select

from app.core.audit import log_security_event
from app.core.database import is_sqlite
from app.models.entities import (
    Location,
    Product,
    StockBalance,
    StockTransaction,
    StockTransactionItem,
    Supplier,
    User,
    Warehouse,
)
from app.schemas.api_schemas import (
    FefoSuggestionItem,
    StockTransactionCreate,
    StockTransactionItemRead,
    StockTransactionRead,
)

PREFIX_MAP = {
    "INBOUND": "IN",
    "OUTBOUND": "OUT",
    "TRANSFER": "TRF",
    "ADJUSTMENT": "ADJ",
}

WEIGHT_VOLUME_UNITS = {
    "KG",
    "G",
    "MG",
    "L",
    "ML",
    "CC",
    "กก.",
    "กก",
    "ก.ก.",
    "ก.ก",
    "กรัม",
    "ลิตร",
    "มล.",
    "มล",
}
_WEIGHT_VOLUME_UNITS_UPPER = {u.upper() for u in WEIGHT_VOLUME_UNITS}


def get_effective_qty_decimals(
    item_type: Optional[str],
    unit: Optional[str],
    qty_decimals: Optional[int] = None,
) -> int:
    if qty_decimals is not None:
        return max(0, min(4, int(qty_decimals)))
    itype = (item_type or "").strip().upper()
    if itype in ("RM", "BULK"):
        return 4
    if itype == "SEMI":
        u_norm = (unit or "").strip().upper()
        if u_norm in _WEIGHT_VOLUME_UNITS_UPPER:
            return 4
    return 0


def _format_plain_decimal(value: float) -> str:
    text = f"{value:.6f}".rstrip("0").rstrip(".")
    return text if text and text != "-0" else "0"


def validate_qty_precision(
    value: float,
    decimals: int,
    sku: str,
    field_label: str = "จำนวน",
) -> None:
    if not math.isfinite(value):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{field_label}ของ {sku} ไม่ถูกต้อง",
        )
    rounded = round(float(value), decimals)
    if abs(float(value) - rounded) > 1e-7:
        val_txt = _format_plain_decimal(float(value))
        if decimals == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{field_label}ของ {sku} ต้องเป็นจำนวนเต็ม (ทศนิยม 0 ตำแหน่ง) แต่ได้รับ {val_txt}",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{field_label}ของ {sku} รองรับทศนิยมได้ไม่เกิน {decimals} ตำแหน่ง (ได้รับ {val_txt})",
        )


def normalize_lot(lot: Optional[str]) -> str:
    cleaned = (lot or "").strip()
    return cleaned if cleaned else "-"


def is_damage_location(loc: Optional[Location]) -> bool:
    if not loc:
        return False
    zone_u = (loc.zone or "").strip().upper()
    bin_u = (loc.bin_code or "").strip().upper()
    return zone_u == "DAMAGE" or "-DMG-" in bin_u or bin_u.endswith("-DMG")


def generate_doc_no(session: Session, tx_type: str) -> str:
    prefix = PREFIX_MAP.get(tx_type, "DOC")
    ym = datetime.now(timezone.utc).strftime("%Y%m")
    base = f"{prefix}-{ym}-"
    existing = session.exec(
        select(StockTransaction.doc_no)
        .where(StockTransaction.doc_no.startswith(base))
        .order_by(StockTransaction.id.desc())
    ).first()
    seq = 1
    if existing:
        try:
            seq = int(existing.split("-")[-1]) + 1
        except ValueError:
            seq = 1
    return f"{base}{seq:04d}"


def _select_balance(
    session: Session,
    product_id: int,
    location_id: int,
    lot_number: str,
    lock: bool = True,
) -> Optional[StockBalance]:
    stmt = select(StockBalance).where(
        StockBalance.product_id == product_id,
        StockBalance.location_id == location_id,
        StockBalance.lot_number == lot_number,
    )
    if lock and not is_sqlite:
        stmt = stmt.with_for_update()
    return session.exec(stmt).first()


def _get_or_create_balance(
    session: Session,
    product_id: int,
    location_id: int,
    lot_number: str,
    expiry_date: Optional[date],
    mfg_date: Optional[date] = None,
    received_at: Optional[datetime] = None,
) -> StockBalance:
    balance = _select_balance(
        session, product_id, location_id, lot_number, lock=True
    )
    if not balance:
        balance = StockBalance(
            product_id=product_id,
            location_id=location_id,
            lot_number=lot_number,
            mfg_date=mfg_date,
            expiry_date=expiry_date,
            received_at=received_at or datetime.now(timezone.utc),
            quantity=0,
        )
        session.add(balance)
        session.flush()
    else:
        if expiry_date is not None and balance.expiry_date is None:
            balance.expiry_date = expiry_date
        if mfg_date is not None and balance.mfg_date is None:
            balance.mfg_date = mfg_date
        if balance.received_at is None:
            balance.received_at = received_at or datetime.now(timezone.utc)
    return balance


def create_stock_transaction(
    session: Session,
    payload: StockTransactionCreate,
    current_user: User,
    client_ip: str = "internal",
) -> StockTransactionRead:
    tx_type = payload.tx_type.upper().strip()
    if tx_type not in PREFIX_MAP:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"ประเภทรายการไม่ถูกต้อง: {tx_type}",
        )

    if tx_type == "ADJUSTMENT" and current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถปรับปรุงยอดสต็อก (Adjustment) ได้",
        )

    if not payload.items:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="กรุณาระบุรายการสินค้าอย่างน้อย 1 รายการ",
        )

    doc_no = generate_doc_no(session, tx_type)
    tx = StockTransaction(
        doc_no=doc_no,
        tx_type=tx_type,
        supplier_id=payload.supplier_id,
        reference_no=(payload.reference_no or "").strip() or None,
        note=(payload.note or "").strip() or None,
        created_by=current_user.id,  # type: ignore[arg-type]
    )
    session.add(tx)
    session.flush()

    now = datetime.now(timezone.utc)
    removed_damage_bins: list[str] = []

    for idx, item in enumerate(payload.items, start=1):
        product = session.get(Product, item.product_id)
        if not product:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"รายการที่ {idx}: ไม่พบสินค้ารหัส ID {item.product_id}",
            )

        lot_no = normalize_lot(item.lot_number)
        eff_decimals = get_effective_qty_decimals(
            product.item_type, product.unit, product.qty_decimals
        )
        unit_cost = (
            item.unit_cost if item.unit_cost is not None else product.cost_price
        )

        if tx_type == "INBOUND":
            if not item.to_location_id:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): กรุณาระบุตำแหน่งชั้นวางปลายทาง",
                )
            if item.quantity <= 0:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): จำนวนรับเข้าต้องมากกว่า 0",
                )
            validate_qty_precision(
                item.quantity, eff_decimals, product.sku, f"รายการที่ {idx} จำนวนรับเข้า"
            )
            if product.track_lot_expiry and (lot_no == "-" or item.expiry_date is None):
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): สินค้านี้บังคับระบุเลข Lot และวันหมดอายุ",
                )
            loc = session.get(Location, item.to_location_id)
            if not loc:
                raise HTTPException(status_code=404, detail="ไม่พบชั้นวางปลายทาง")

            balance = _get_or_create_balance(
                session,
                product.id,  # type: ignore[arg-type]
                loc.id,  # type: ignore[arg-type]
                lot_no,
                item.expiry_date,
                mfg_date=item.mfg_date,
                received_at=now,
            )
            if item.expiry_date is not None:
                balance.expiry_date = item.expiry_date
            if item.mfg_date is not None:
                balance.mfg_date = item.mfg_date
            balance.quantity = round(balance.quantity + item.quantity, 4)
            balance.updated_at = now

            if item.unit_cost is not None and item.unit_cost > 0:
                product.cost_price = item.unit_cost

            tx_item = StockTransactionItem(
                transaction_id=tx.id,  # type: ignore[arg-type]
                product_id=product.id,  # type: ignore[arg-type]
                from_location_id=None,
                to_location_id=loc.id,
                lot_number=lot_no,
                expiry_date=balance.expiry_date,
                quantity=item.quantity,
                unit_cost=unit_cost,
                input_qty=item.input_qty,
                input_unit=(item.input_unit or "").strip() or None,
                units_per_input=item.units_per_input,
                calc_note=(item.calc_note or "").strip() or None,
            )
            session.add(tx_item)

        elif tx_type == "OUTBOUND":
            if not item.from_location_id:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): กรุณาระบุตำแหน่งชั้นวางต้นทาง",
                )
            if item.quantity <= 0:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): จำนวนเบิกออกต้องมากกว่า 0",
                )
            validate_qty_precision(
                item.quantity, eff_decimals, product.sku, f"รายการที่ {idx} จำนวนเบิกออก"
            )
            src_loc = session.get(Location, item.from_location_id)
            if is_damage_location(src_loc):
                if current_user.role != "admin":
                    log_security_event(
                        "DAMAGE_REMOVE_DENIED",
                        actor=current_user.username,
                        client_ip=client_ip,
                        target=src_loc.bin_code,  # type: ignore[union-attr]
                        detail=f"tx=OUTBOUND sku={product.sku} qty={item.quantity}",
                    )
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"ตำแหน่งสินค้าชำรุด ({src_loc.bin_code}) อนุญาตให้นำออกได้เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น",  # type: ignore[union-attr]
                    )
                removed_damage_bins.append(
                    f"{src_loc.bin_code}:{product.sku}:{item.quantity}"  # type: ignore[union-attr]
                )
            balance = _select_balance(
                session,
                product.id,  # type: ignore[arg-type]
                item.from_location_id,
                lot_no,
                lock=True,
            )
            available = balance.quantity if balance else 0
            if not balance or available < item.quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"สต็อกไม่เพียงพอสำหรับ {product.sku} (Lot: {lot_no}) คงเหลือ {available} {product.unit} แต่ต้องการเบิก {item.quantity} {product.unit}",
                )
            if balance.expiry_date is not None and balance.expiry_date < date.today():
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"ห้ามเบิก/จัดส่ง Lot หมดอายุ: {product.sku} "
                        f"(Lot: {lot_no}, หมดอายุ {balance.expiry_date.isoformat()}) "
                        "กรุณาย้ายเข้าพื้นที่กักกันหรือปรับยอดแทน"
                    ),
                )
            balance.quantity = round(balance.quantity - item.quantity, 4)
            balance.updated_at = now

            tx_item = StockTransactionItem(
                transaction_id=tx.id,  # type: ignore[arg-type]
                product_id=product.id,  # type: ignore[arg-type]
                from_location_id=item.from_location_id,
                to_location_id=None,
                lot_number=lot_no,
                expiry_date=balance.expiry_date,
                quantity=item.quantity,
                unit_cost=unit_cost,
                input_qty=item.input_qty,
                input_unit=(item.input_unit or "").strip() or None,
                units_per_input=item.units_per_input,
                calc_note=(item.calc_note or "").strip() or None,
            )
            session.add(tx_item)

        elif tx_type == "TRANSFER":
            if not item.from_location_id or not item.to_location_id:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): กรุณาระบุชั้นวางต้นทางและปลายทาง",
                )
            if item.from_location_id == item.to_location_id:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): ชั้นวางต้นทางและปลายทางต้องไม่ซ้ำกัน",
                )
            if item.quantity <= 0:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): จำนวนโอนย้ายต้องมากกว่า 0",
                )
            validate_qty_precision(
                item.quantity, eff_decimals, product.sku, f"รายการที่ {idx} จำนวนโอนย้าย"
            )
            src_loc = session.get(Location, item.from_location_id)
            if is_damage_location(src_loc):
                if current_user.role != "admin":
                    log_security_event(
                        "DAMAGE_REMOVE_DENIED",
                        actor=current_user.username,
                        client_ip=client_ip,
                        target=src_loc.bin_code,  # type: ignore[union-attr]
                        detail=f"tx=TRANSFER sku={product.sku} qty={item.quantity}",
                    )
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"ห้ามโอนย้ายสินค้าออกจากโซนชำรุด ({src_loc.bin_code}) — อนุญาตเฉพาะผู้ดูแลระบบ (Admin) เท่านั้น",  # type: ignore[union-attr]
                    )
                removed_damage_bins.append(
                    f"{src_loc.bin_code}:{product.sku}:{item.quantity}"  # type: ignore[union-attr]
                )
            src_balance = _select_balance(
                session,
                product.id,  # type: ignore[arg-type]
                item.from_location_id,
                lot_no,
                lock=True,
            )
            available = src_balance.quantity if src_balance else 0
            if not src_balance or available < item.quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"สต็อกต้นทางไม่เพียงพอสำหรับ {product.sku} (Lot: {lot_no}) คงเหลือ {available} {product.unit}",
                )
            dst_loc = session.get(Location, item.to_location_id)
            if not dst_loc:
                raise HTTPException(status_code=404, detail="ไม่พบชั้นวางปลายทาง")

            src_balance.quantity = round(src_balance.quantity - item.quantity, 4)
            src_balance.updated_at = now

            dst_balance = _get_or_create_balance(
                session,
                product.id,  # type: ignore[arg-type]
                dst_loc.id,  # type: ignore[arg-type]
                lot_no,
                src_balance.expiry_date,
                mfg_date=src_balance.mfg_date,
                received_at=src_balance.received_at,
            )
            dst_balance.quantity = round(dst_balance.quantity + item.quantity, 4)
            dst_balance.updated_at = now

            tx_item = StockTransactionItem(
                transaction_id=tx.id,  # type: ignore[arg-type]
                product_id=product.id,  # type: ignore[arg-type]
                from_location_id=item.from_location_id,
                to_location_id=item.to_location_id,
                lot_number=lot_no,
                expiry_date=src_balance.expiry_date,
                quantity=item.quantity,
                unit_cost=unit_cost,
                input_qty=item.input_qty,
                input_unit=(item.input_unit or "").strip() or None,
                units_per_input=item.units_per_input,
                calc_note=(item.calc_note or "").strip() or None,
            )
            session.add(tx_item)

        elif tx_type == "ADJUSTMENT":
            target_loc_id = item.to_location_id or item.from_location_id
            if not target_loc_id:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): กรุณาระบุตำแหน่งชั้นวางที่ต้องการปรับยอด",
                )
            loc = session.get(Location, target_loc_id)
            if not loc:
                raise HTTPException(status_code=404, detail="ไม่พบตำแหน่งชั้นวาง")

            balance = _get_or_create_balance(
                session,
                product.id,  # type: ignore[arg-type]
                loc.id,  # type: ignore[arg-type]
                lot_no,
                item.expiry_date,
                mfg_date=item.mfg_date,
                received_at=now,
            )
            if item.expiry_date is not None:
                balance.expiry_date = item.expiry_date
            if item.mfg_date is not None:
                balance.mfg_date = item.mfg_date

            if item.counted_quantity is not None:
                if item.counted_quantity < 0:
                    raise HTTPException(
                        status_code=400,
                        detail=f"รายการที่ {idx} ({product.sku}): ยอดตรวจนับจริงต้องไม่ติดลบ",
                    )
                validate_qty_precision(
                    item.counted_quantity,
                    eff_decimals,
                    product.sku,
                    f"รายการที่ {idx} ยอดตรวจนับจริง",
                )
                delta = round(item.counted_quantity - balance.quantity, 4)
            else:
                validate_qty_precision(
                    item.quantity,
                    eff_decimals,
                    product.sku,
                    f"รายการที่ {idx} จำนวนปรับปรุง",
                )
                delta = round(item.quantity, 4)

            if abs(delta) < 1e-6:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): ยอดปรับปรุงเป็น 0 (ไม่มีการเปลี่ยนแปลงสต็อก)",
                )
            if balance.quantity + delta < -1e-6:
                raise HTTPException(
                    status_code=400,
                    detail=f"รายการที่ {idx} ({product.sku}): ปรับลดเกินยอดคงเหลือปัจจุบัน ({balance.quantity})",
                )

            balance.quantity = round(balance.quantity + delta, 4)
            balance.updated_at = now

            tx_item = StockTransactionItem(
                transaction_id=tx.id,  # type: ignore[arg-type]
                product_id=product.id,  # type: ignore[arg-type]
                from_location_id=loc.id if delta < 0 else None,
                to_location_id=loc.id if delta > 0 else None,
                lot_number=lot_no,
                expiry_date=balance.expiry_date,
                quantity=delta,
                unit_cost=unit_cost,
                input_qty=item.input_qty,
                input_unit=(item.input_unit or "").strip() or None,
                units_per_input=item.units_per_input,
                calc_note=(item.calc_note or "").strip() or None,
            )
            session.add(tx_item)

    session.commit()
    session.refresh(tx)
    if tx_type == "ADJUSTMENT":
        log_security_event(
            "STOCK_ADJUSTMENT",
            actor=current_user.username,
            client_ip=client_ip,
            target=tx.doc_no,
            detail=f"items={len(payload.items)}",
        )
    if removed_damage_bins:
        log_security_event(
            "DAMAGE_STOCK_REMOVED",
            actor=current_user.username,
            client_ip=client_ip,
            target=tx.doc_no,
            detail=";".join(removed_damage_bins)[:300],
        )
    return format_transaction_read(session, tx)


def format_transaction_read(
    session: Session, tx: StockTransaction
) -> StockTransactionRead:
    user = session.get(User, tx.created_by)
    supplier = session.get(Supplier, tx.supplier_id) if tx.supplier_id else None
    raw_items = session.exec(
        select(StockTransactionItem).where(
            StockTransactionItem.transaction_id == tx.id
        )
    ).all()

    loc_cache: dict[int, str] = {}

    def get_loc_label(loc_id: Optional[int]) -> Optional[str]:
        if not loc_id:
            return None
        if loc_id not in loc_cache:
            loc = session.get(Location, loc_id)
            if loc:
                wh = session.get(Warehouse, loc.warehouse_id)
                wh_code = wh.code if wh else "WH"
                loc_cache[loc_id] = f"{wh_code} / {loc.bin_code}"
            else:
                loc_cache[loc_id] = f"LOC-{loc_id}"
        return loc_cache[loc_id]

    formatted_items: list[StockTransactionItemRead] = []
    for raw in raw_items:
        prod = session.get(Product, raw.product_id)
        formatted_items.append(
            StockTransactionItemRead(
                id=raw.id,  # type: ignore[arg-type]
                product_id=raw.product_id,
                sku=prod.sku if prod else "UNKNOWN",
                product_name=prod.name if prod else "Unknown Product",
                unit=prod.unit if prod else "",
                from_location_id=raw.from_location_id,
                from_location_label=get_loc_label(raw.from_location_id),
                to_location_id=raw.to_location_id,
                to_location_label=get_loc_label(raw.to_location_id),
                lot_number=raw.lot_number,
                expiry_date=raw.expiry_date,
                quantity=raw.quantity,
                unit_cost=raw.unit_cost,
                input_qty=raw.input_qty,
                input_unit=raw.input_unit,
                units_per_input=raw.units_per_input,
                calc_note=raw.calc_note,
            )
        )

    return StockTransactionRead(
        id=tx.id,  # type: ignore[arg-type]
        doc_no=tx.doc_no,
        tx_type=tx.tx_type,
        supplier_id=tx.supplier_id,
        supplier_name=supplier.name if supplier else None,
        reference_no=tx.reference_no,
        note=tx.note,
        created_by=tx.created_by,
        created_by_name=user.full_name if user else "System",
        created_at=tx.created_at,
        items=formatted_items,
    )


def suggest_fefo_picks(
    session: Session,
    product_id: int,
    requested_qty: float = 1.0,
    warehouse_id: Optional[int] = None,
) -> list[FefoSuggestionItem]:
    stmt = (
        select(StockBalance, Location, Warehouse)
        .join(Location, StockBalance.location_id == Location.id)
        .join(Warehouse, Location.warehouse_id == Warehouse.id)
        .where(
            StockBalance.product_id == product_id,
            StockBalance.quantity > 0,
            Location.is_active == True,  # noqa: E712
            Warehouse.is_active == True,  # noqa: E712
        )
    )
    if warehouse_id:
        stmt = stmt.where(Warehouse.id == warehouse_id)

    rows = session.exec(stmt).all()

    # Safety guard: never auto-suggest expired lots or DAMAGE locations for picking
    today = date.today()
    pickable_rows = [
        r
        for r in rows
        if (r[0].expiry_date is None or r[0].expiry_date >= today)
        and not is_damage_location(r[1])
    ]

    # Sort FEFO: items with expiry_date first (earliest expiry first), then MFG/received date
    sorted_rows = sorted(
        pickable_rows,
        key=lambda r: (
            r[0].expiry_date is None,
            r[0].expiry_date or date.max,
            r[0].mfg_date or date.max,
            r[0].received_at or r[0].updated_at,
            r[0].id or 0,
        ),
    )

    remaining = max(float(requested_qty), 0.0)
    suggestions: list[FefoSuggestionItem] = []

    for bal, loc, wh in sorted_rows:
        take = round(min(bal.quantity, remaining), 4) if remaining > 0 else 0.0
        remaining = round(remaining - take, 4)
        suggestions.append(
            FefoSuggestionItem(
                balance_id=bal.id,  # type: ignore[arg-type]
                product_id=bal.product_id,
                location_id=loc.id,  # type: ignore[arg-type]
                warehouse_code=wh.code,
                warehouse_name=wh.name,
                zone=loc.zone,
                bin_code=loc.bin_code,
                lot_number=bal.lot_number,
                expiry_date=bal.expiry_date,
                available_qty=bal.quantity,
                suggested_qty=take,
            )
        )

    return suggestions
