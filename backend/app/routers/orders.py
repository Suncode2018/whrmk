import math
from datetime import date, datetime, timezone
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlmodel import Session, or_, select

from app.core.audit import log_security_event
from app.core.database import get_session
from app.core.permissions import require_permission
from app.core.rate_limit import extract_client_ip
from app.core.security import require_admin
from app.models.entities import (
    Client,
    InboundOrder,
    InboundOrderLine,
    Location,
    Product,
    ProductComponent,
    ProductionMilestone,
    ProductionOrder,
    ProductionPlanMaterial,
    StockBalance,
    User,
)
from app.schemas.api_schemas import (
    NextDummyPoRead,
    ProductionMilestoneCreate,
    ProductionMilestoneRead,
    ProductionOrderCreate,
    ProductionOrderRead,
    ProductionOrderUpdate,
    ProductionPlanCreate,
    ProductionPlanMaterialInput,
    ProductionPlanMaterialRead,
    ProductionPlanMaterialsUpdate,
    ProductionPlanProgressCreate,
    ProductionPlanRead,
    ProductionPlanReplaceClientRequest,
    ProductionPlanReplacePoRequest,
)
from app.services.stock_service import get_effective_qty_decimals

router = APIRouter(tags=["Production Orders & Backlog"])

MAX_SEARCH_TOKENS = 8


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

VALID_STAGES = {
    "BACKLOG",
    "RM_WAIT",
    "PM_WAIT",
    "WEIGHING",
    "MIXING",
    "MICRO_QC",
    "PACKING",
    "READY_TO_SHIP",
    "PARTIAL_SHIPPED",
    "COMPLETED",
}
VALID_PRIORITIES = {"URGENT", "HIGH", "NORMAL"}
PRIORITY_RANK = {"URGENT": 0, "HIGH": 1, "NORMAL": 2}
ADMIN_ONLY_UPDATE_FIELDS = {
    "target_qty",
    "due_date",
    "priority",
    "client_id",
    "product_id",
    "po_reference",
    "packaging_spec",
    "subcontractor",
    "over_receive_pct",
}


def generate_order_no(session: Session) -> str:
    ym = datetime.now(timezone.utc).strftime("%Y%m")
    base = f"JOB-{ym}-"
    existing = session.exec(
        select(ProductionOrder.order_no)
        .where(ProductionOrder.order_no.startswith(base))
        .order_by(ProductionOrder.id.desc())
    ).first()
    seq = 1
    if existing:
        try:
            seq = int(existing.split("-")[-1]) + 1
        except ValueError:
            seq = 1
    return f"{base}{seq:04d}"


def build_order_read(session: Session, order: ProductionOrder) -> ProductionOrderRead:
    client = session.get(Client, order.client_id)
    product = session.get(Product, order.product_id)
    creator = session.get(User, order.created_by)

    raw_ms = session.exec(
        select(ProductionMilestone)
        .where(ProductionMilestone.order_id == order.id)
        .order_by(ProductionMilestone.milestone_date, ProductionMilestone.id)
    ).all()
    user_cache: dict[int, str] = {}
    milestones: list[ProductionMilestoneRead] = []
    for ms in raw_ms:
        if ms.created_by not in user_cache:
            u = session.get(User, ms.created_by)
            user_cache[ms.created_by] = u.full_name if u else "System"
        milestones.append(
            ProductionMilestoneRead(
                id=ms.id,  # type: ignore[arg-type]
                order_id=ms.order_id,
                title=ms.title,
                stage=ms.stage,
                milestone_date=ms.milestone_date,
                qty=ms.qty,
                note=ms.note,
                created_by=ms.created_by,
                created_by_name=user_cache[ms.created_by],
                created_at=ms.created_at,
            )
        )

    return ProductionOrderRead(
        id=order.id,  # type: ignore[arg-type]
        order_no=order.order_no,
        client_id=order.client_id,
        is_dummy_client=bool(getattr(order, "is_dummy_client", False)),
        client_code=client.code if client else "-",
        client_name=client.name if client else "Unknown Brand",
        product_id=order.product_id,
        product_sku=product.sku if product else "-",
        product_name=product.name if product else "Unknown Product",
        product_unit=product.unit if product else "ชิ้น",
        product_image_url=product.image_url if product else None,
        units_per_box=product.units_per_box if product else None,
        boxes_per_carton=product.boxes_per_carton if product else None,
        po_reference=order.po_reference,
        is_dummy_po=bool(getattr(order, "is_dummy_po", False)),
        dummy_po_reference=getattr(order, "dummy_po_reference", None),
        sales_channel=order.sales_channel,
        target_qty=order.target_qty,
        delivered_qty=order.delivered_qty,
        remaining_qty=max(order.target_qty - order.delivered_qty, 0),
        stage=order.stage,
        priority=order.priority,
        packaging_spec=order.packaging_spec,
        subcontractor=order.subcontractor,
        rm_ready_date=order.rm_ready_date,
        pm_ready_date=order.pm_ready_date,
        planned_start_date=getattr(order, "planned_start_date", None),
        due_date=order.due_date,
        over_receive_pct=float(getattr(order, "over_receive_pct", 10.0) or 10.0),
        note=order.note,
        created_by=order.created_by,
        created_by_name=creator.full_name if creator else "System",
        created_at=order.created_at,
        updated_at=order.updated_at,
        milestones=milestones,
    )


def sort_orders(orders: list[ProductionOrder]) -> list[ProductionOrder]:
    return sorted(
        orders,
        key=lambda o: (
            1 if o.stage == "COMPLETED" else 0,
            PRIORITY_RANK.get(o.priority, 9),
            o.due_date is None,
            o.due_date or date.max,
            -(o.id or 0),
        ),
    )


@router.get("/api/orders", response_model=list[ProductionOrderRead])
def list_orders(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("orders", "read"))],
    client_id: Optional[int] = Query(default=None),
    stage: Optional[str] = Query(default=None),
    priority: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    include_completed: bool = Query(default=True),
) -> list[ProductionOrderRead]:
    stmt = select(ProductionOrder)
    if client_id is not None:
        stmt = stmt.where(ProductionOrder.client_id == client_id)
    if stage and stage.strip().upper() != "ALL":
        stmt = stmt.where(ProductionOrder.stage == stage.strip().upper())
    elif not include_completed:
        stmt = stmt.where(ProductionOrder.stage != "COMPLETED")
    if priority and priority.strip().upper() != "ALL":
        stmt = stmt.where(ProductionOrder.priority == priority.strip().upper())
    if q and q.strip():
        tokens = [tok for tok in q.strip().split() if tok][:MAX_SEARCH_TOKENS]
        for tok in tokens:
            escaped = f"%{_escape_like(tok)}%"
            stmt = stmt.where(
                or_(
                    ProductionOrder.order_no.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                    ProductionOrder.po_reference.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    ProductionOrder.packaging_spec.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    ProductionOrder.subcontractor.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                    ProductionOrder.note.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                )
            )

    orders = sort_orders(list(session.exec(stmt).all()))
    return [build_order_read(session, o) for o in orders]


@router.post("/api/orders", response_model=ProductionOrderRead, status_code=201)
def create_order(
    payload: ProductionOrderCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_permission("orders", "create"))],
) -> ProductionOrderRead:
    if not session.get(Client, payload.client_id):
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลแบรนด์ลูกค้า")
    if not session.get(Product, payload.product_id):
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    stage = payload.stage.strip().upper()
    if stage not in VALID_STAGES:
        raise HTTPException(status_code=400, detail=f"สถานะงานไม่ถูกต้อง: {stage}")
    priority = payload.priority.strip().upper()
    if priority not in VALID_PRIORITIES:
        raise HTTPException(status_code=400, detail=f"ระดับความเร่งด่วนไม่ถูกต้อง: {priority}")
    if payload.delivered_qty > payload.target_qty:
        raise HTTPException(status_code=400, detail="จำนวนที่ส่งแล้วต้องไม่มากกว่าจำนวนเป้าหมาย")

    order_no = (payload.order_no or "").strip().upper() or generate_order_no(session)
    if session.exec(
        select(ProductionOrder).where(ProductionOrder.order_no == order_no)
    ).first():
        raise HTTPException(status_code=400, detail=f"เลขที่ใบงาน '{order_no}' มีในระบบแล้ว")

    order = ProductionOrder(
        order_no=order_no,
        client_id=client.id,  # type: ignore[arg-type]
        is_dummy_client=is_dummy_cli,
        product_id=payload.product_id,
        po_reference=po_ref,
        is_dummy_po=is_dummy,
        dummy_po_reference=dummy_ref,
        sales_channel=(payload.sales_channel or "").strip() or None,
        target_qty=payload.target_qty,
        delivered_qty=payload.delivered_qty,
        stage=stage,
        priority=priority,
        packaging_spec=(payload.packaging_spec or "").strip() or None,
        subcontractor=(payload.subcontractor or "").strip() or None,
        rm_ready_date=payload.rm_ready_date,
        pm_ready_date=payload.pm_ready_date,
        planned_start_date=payload.planned_start_date,
        due_date=payload.due_date,
        over_receive_pct=round(float(payload.over_receive_pct), 2),
        note=(payload.note or "").strip() or None,
        created_by=current_admin.id,  # type: ignore[arg-type]
    )
    session.add(order)
    session.commit()
    session.refresh(order)

    log_security_event(
        "ORDER_CREATED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=order.order_no,
        detail=f"priority={order.priority},stage={order.stage},target={order.target_qty}",
    )
    return build_order_read(session, order)


@router.patch("/api/orders/{order_id}", response_model=ProductionOrderRead)
def update_order(
    order_id: int,
    payload: ProductionOrderUpdate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("orders", "update"))],
) -> ProductionOrderRead:
    order = session.get(ProductionOrder, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบใบงานผลิต/ค้างส่ง")

    fields_set = payload.model_fields_set
    if current_user.role != "admin" and (fields_set & ADMIN_ONLY_UPDATE_FIELDS):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่แก้ไขจำนวนเป้าหมาย วันกำหนดส่ง ความเร่งด่วน หรือรายละเอียดหลักของใบงานได้",
        )

    changes: list[str] = []

    if "client_id" in fields_set and payload.client_id is not None:
        if not session.get(Client, payload.client_id):
            raise HTTPException(status_code=404, detail="ไม่พบข้อมูลแบรนด์ลูกค้า")
        order.client_id = payload.client_id
        changes.append("client_id")
    if "product_id" in fields_set and payload.product_id is not None:
        if not session.get(Product, payload.product_id):
            raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")
        order.product_id = payload.product_id
        changes.append("product_id")
    if "po_reference" in fields_set:
        order.po_reference = (payload.po_reference or "").strip() or None
        changes.append("po_reference")
    if "sales_channel" in fields_set:
        order.sales_channel = (payload.sales_channel or "").strip() or None
        changes.append("sales_channel")
    if "target_qty" in fields_set and payload.target_qty is not None:
        order.target_qty = payload.target_qty
        changes.append(f"target_qty={order.target_qty}")
    if "delivered_qty" in fields_set and payload.delivered_qty is not None:
        order.delivered_qty = payload.delivered_qty
        changes.append(f"delivered_qty={order.delivered_qty}")
    if order.delivered_qty > order.target_qty:
        raise HTTPException(status_code=400, detail="จำนวนที่ส่งแล้วต้องไม่มากกว่าจำนวนเป้าหมาย")
    if "stage" in fields_set and payload.stage is not None:
        new_stage = payload.stage.strip().upper()
        if new_stage not in VALID_STAGES:
            raise HTTPException(status_code=400, detail=f"สถานะงานไม่ถูกต้อง: {new_stage}")
        order.stage = new_stage
        changes.append(f"stage={order.stage}")
    if "priority" in fields_set and payload.priority is not None:
        new_prio = payload.priority.strip().upper()
        if new_prio not in VALID_PRIORITIES:
            raise HTTPException(
                status_code=400, detail=f"ระดับความเร่งด่วนไม่ถูกต้อง: {new_prio}"
            )
        order.priority = new_prio
        changes.append(f"priority={order.priority}")
    if "packaging_spec" in fields_set:
        order.packaging_spec = (payload.packaging_spec or "").strip() or None
        changes.append("packaging_spec")
    if "subcontractor" in fields_set:
        order.subcontractor = (payload.subcontractor or "").strip() or None
        changes.append("subcontractor")
    if "rm_ready_date" in fields_set:
        order.rm_ready_date = payload.rm_ready_date
        changes.append("rm_ready_date")
    if "pm_ready_date" in fields_set:
        order.pm_ready_date = payload.pm_ready_date
        changes.append("pm_ready_date")
    if "planned_start_date" in fields_set:
        order.planned_start_date = payload.planned_start_date
        changes.append("planned_start_date")
    if "due_date" in fields_set:
        order.due_date = payload.due_date
        changes.append("due_date")
    if "over_receive_pct" in fields_set and payload.over_receive_pct is not None:
        order.over_receive_pct = round(float(payload.over_receive_pct), 2)
        changes.append(f"over_receive_pct={order.over_receive_pct}")
    if "note" in fields_set:
        order.note = (payload.note or "").strip() or None
        changes.append("note")

    order.updated_at = datetime.now(timezone.utc)
    session.add(order)
    session.commit()
    session.refresh(order)

    log_security_event(
        "ORDER_UPDATED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.order_no,
        detail=",".join(changes) if changes else "no_change",
    )
    return build_order_read(session, order)


@router.delete("/api/orders/{order_id}", status_code=204)
def delete_order(
    order_id: int,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> None:
    order = session.get(ProductionOrder, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบใบงานผลิต/ค้างส่ง")

    order_no = order.order_no
    milestones = session.exec(
        select(ProductionMilestone).where(ProductionMilestone.order_id == order_id)
    ).all()
    for ms in milestones:
        session.delete(ms)
    session.delete(order)
    session.commit()

    log_security_event(
        "ORDER_DELETED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=order_no,
    )


@router.post(
    "/api/orders/{order_id}/milestones",
    response_model=ProductionOrderRead,
    status_code=201,
)
def add_order_milestone(
    order_id: int,
    payload: ProductionMilestoneCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("orders", "update"))],
) -> ProductionOrderRead:
    order = session.get(ProductionOrder, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบใบงานผลิต/ค้างส่ง")

    ms_stage: Optional[str] = None
    if payload.stage:
        ms_stage = payload.stage.strip().upper()
        if ms_stage not in VALID_STAGES:
            raise HTTPException(status_code=400, detail=f"สถานะไม่ถูกต้อง: {ms_stage}")

    ms = ProductionMilestone(
        order_id=order_id,
        title=payload.title.strip(),
        stage=ms_stage,
        milestone_date=payload.milestone_date,
        qty=payload.qty,
        note=(payload.note or "").strip() or None,
        created_by=current_user.id,  # type: ignore[arg-type]
    )
    order.updated_at = datetime.now(timezone.utc)
    session.add(ms)
    session.add(order)
    session.commit()
    session.refresh(order)

    log_security_event(
        "ORDER_MILESTONE_ADDED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.order_no,
        detail=ms.title,
    )
    return build_order_read(session, order)


# =============================================================================
# Production Plans (RM / PK / FG MRP Readiness)
# =============================================================================


DUMMY_CLIENT_CODE = "DCLI-WAIT"
DUMMY_CLIENT_NAME = "รอลูกค้า / แบรนด์ (Dummy)"


def _get_or_create_dummy_client(session: Session) -> Client:
    existing = session.exec(
        select(Client).where(Client.code == DUMMY_CLIENT_CODE)
    ).first()
    if existing:
        return existing
    dummy = Client(
        code=DUMMY_CLIENT_CODE,
        name=DUMMY_CLIENT_NAME,
        note="ลูกค้าชั่วคราวสำหรับแผนการผลิตที่ยังไม่แจ้งชื่อแบรนด์",
        is_active=True,
    )
    session.add(dummy)
    session.flush()
    return dummy


STAGE_PROGRESS_PCT: dict[str, int] = {
    "BACKLOG": 5,
    "RM_WAIT": 10,
    "PM_WAIT": 15,
    "WEIGHING": 30,
    "MIXING": 45,
    "MICRO_QC": 60,
    "PACKING": 75,
    "READY_TO_SHIP": 90,
    "PARTIAL_SHIPPED": 95,
    "COMPLETED": 100,
}


def _generate_dummy_po(session: Session, prefix: str = "DPO") -> str:
    pfx = (prefix or "DPO").strip().upper()
    if pfx not in ("DPO", "DSO"):
        raise HTTPException(
            status_code=400, detail="คำนำหน้า Dummy PO/SO ต้องเป็น DPO หรือ DSO เท่านั้น"
        )
    ym = datetime.now(timezone.utc).strftime("%Y%m")
    base = f"{pfx}-{ym}-"
    rows = session.exec(
        select(ProductionOrder.po_reference, ProductionOrder.dummy_po_reference).where(
            or_(
                ProductionOrder.po_reference.startswith(base),  # type: ignore[union-attr]
                ProductionOrder.dummy_po_reference.startswith(base),  # type: ignore[union-attr]
            )
        )
    ).all()
    max_seq = 0
    for po_ref, dum_ref in rows:
        for val in (po_ref, dum_ref):
            if val and val.startswith(base):
                try:
                    num = int(val.split("-")[-1])
                    if num > max_seq:
                        max_seq = num
                except ValueError:
                    continue
    return f"{base}{max_seq + 1:04d}"


def _is_damage_location(loc: Location) -> bool:
    zone_up = (loc.zone or "").upper()
    bin_up = (loc.bin_code or "").upper()
    return zone_up == "DAMAGE" or "-DMG-" in bin_up or bin_up.endswith("-DMG")


def _default_waste_pct(item_type: str) -> float:
    it = (item_type or "").upper().strip()
    if it in ("RM", "BULK"):
        return 3.0
    if it == "PKG":
        return 2.0
    return 0.0


def _compute_required_qty(
    target_qty: int,
    qty_per_fg: float,
    waste_pct: float,
    item_type: str,
    unit: str,
    qty_decimals: Optional[int],
) -> float:
    raw = float(target_qty) * float(qty_per_fg) * (1.0 + max(0.0, float(waste_pct)) / 100.0)
    eff_dec = get_effective_qty_decimals(item_type, unit, qty_decimals)
    if eff_dec == 0:
        return float(math.ceil(max(0.0, raw) - 1e-9)) if raw > 0 else 0.0
    return round(raw, eff_dec)


def _load_mrp_stock_maps(
    session: Session, material_ids: list[int]
) -> tuple[dict[int, float], dict[int, float]]:
    unique_ids = list({int(mid) for mid in material_ids if mid})
    if not unique_ids:
        return {}, {}

    today = date.today()
    on_hand_map: dict[int, float] = {mid: 0.0 for mid in unique_ids}
    bal_rows = session.exec(
        select(StockBalance, Location)
        .join(Location, StockBalance.location_id == Location.id)
        .where(
            StockBalance.product_id.in_(unique_ids),  # type: ignore[union-attr]
            StockBalance.quantity > 0,
        )
    ).all()
    for bal, loc in bal_rows:
        if _is_damage_location(loc):
            continue
        if bal.expiry_date is not None and bal.expiry_date < today:
            continue
        on_hand_map[bal.product_id] = round(
            on_hand_map.get(bal.product_id, 0.0) + float(bal.quantity), 4
        )

    incoming_po_map: dict[int, float] = {mid: 0.0 for mid in unique_ids}
    po_rows = session.exec(
        select(InboundOrderLine, InboundOrder)
        .join(InboundOrder, InboundOrderLine.inbound_order_id == InboundOrder.id)
        .where(
            InboundOrderLine.product_id.in_(unique_ids),  # type: ignore[union-attr]
            InboundOrder.is_cancelled == False,  # noqa: E712
            InboundOrder.is_closed == False,  # noqa: E712
            InboundOrder.status.in_(("OPEN", "PARTIAL")),  # type: ignore[union-attr]
            InboundOrder.source_mode.in_(("EXISTING_PO", "NEW_PO")),  # type: ignore[union-attr]
        )
    ).all()
    for ln, _ord in po_rows:
        rem = max(0.0, float(ln.ordered_qty) - float(ln.received_qty))
        if rem > 0:
            incoming_po_map[ln.product_id] = round(
                incoming_po_map.get(ln.product_id, 0.0) + rem, 4
            )

    return on_hand_map, incoming_po_map


def _build_material_read(
    mat_id: Optional[int],
    product: Product,
    qty_per_fg: float,
    waste_pct: float,
    required_qty: float,
    note: Optional[str],
    on_hand_map: dict[int, float],
    incoming_po_map: dict[int, float],
) -> ProductionPlanMaterialRead:
    pid = product.id or 0
    on_hand = round(on_hand_map.get(pid, 0.0), 4)
    incoming = round(incoming_po_map.get(pid, 0.0), 4)
    shortage = max(0.0, round(required_qty - on_hand, 4))
    net_shortage = max(0.0, round(required_qty - on_hand - incoming, 4))
    if on_hand >= required_qty - 1e-6:
        mat_status = "READY"
    elif on_hand + incoming >= required_qty - 1e-6:
        mat_status = "INCOMING"
    else:
        mat_status = "SHORT"

    eff_dec = get_effective_qty_decimals(
        product.item_type, product.unit, product.qty_decimals
    )
    return ProductionPlanMaterialRead(
        id=mat_id,
        material_product_id=pid,
        sku=product.sku,
        name=product.nickname or product.name,
        item_type=product.item_type,
        unit=product.unit,
        qty_decimals=product.qty_decimals,
        effective_qty_decimals=eff_dec,
        qty_per_fg=round(float(qty_per_fg), 6),
        waste_pct=round(float(waste_pct), 2),
        required_qty=required_qty,
        on_hand_qty=on_hand,
        incoming_po_qty=incoming,
        shortage_qty=shortage,
        net_shortage_qty=net_shortage,
        status=mat_status,
        note=note,
    )


def _validate_and_resolve_materials(
    session: Session,
    fg_product_id: int,
    materials: list[ProductionPlanMaterialInput],
) -> list[tuple[ProductionPlanMaterialInput, Product]]:
    seen_ids: set[int] = set()
    resolved: list[tuple[ProductionPlanMaterialInput, Product]] = []
    for idx, item in enumerate(materials, start=1):
        if item.material_product_id == fg_product_id:
            raise HTTPException(
                status_code=400,
                detail=f"รายการวัสดุที่ {idx}: ไม่สามารถเลือกสินค้า FG ตัวเดียวกับแผนผลิตได้",
            )
        if item.material_product_id in seen_ids:
            raise HTTPException(
                status_code=400,
                detail="พบรายการวัตถุดิบ/บรรจุภัณฑ์ซ้ำในแผนผลิต กรุณารวมเป็นรายการเดียว",
            )
        seen_ids.add(item.material_product_id)
        prod = session.get(Product, item.material_product_id)
        if not prod or not prod.is_active:
            raise HTTPException(
                status_code=400,
                detail=f"รายการวัสดุที่ {idx}: ไม่พบสินค้าหรือสินค้าถูกปิดใช้งาน",
            )
        resolved.append((item, prod))
    return resolved


def _build_plan_read(
    session: Session,
    order: ProductionOrder,
    on_hand_map: dict[int, float],
    incoming_po_map: dict[int, float],
    plan_mat_rows: Optional[list[ProductionPlanMaterial]] = None,
    bom_rows: Optional[list[ProductComponent]] = None,
    product_map: Optional[dict[int, Product]] = None,
    client_map: Optional[dict[int, Client]] = None,
    user_map: Optional[dict[int, User]] = None,
    fg_received_map: Optional[dict[int, float]] = None,
    linked_counts_map: Optional[dict[int, tuple[int, int]]] = None,
    milestones_map: Optional[dict[int, list[ProductionMilestoneRead]]] = None,
) -> ProductionPlanRead:
    oid = order.id or 0
    client = (
        client_map.get(order.client_id)
        if client_map is not None
        else session.get(Client, order.client_id)
    )
    fg_prod = (
        product_map.get(order.product_id)
        if product_map is not None
        else session.get(Product, order.product_id)
    )
    creator = (
        user_map.get(order.created_by)
        if user_map is not None
        else session.get(User, order.created_by)
    )

    if plan_mat_rows is None:
        plan_mat_rows = list(
            session.exec(
                select(ProductionPlanMaterial)
                .where(ProductionPlanMaterial.production_order_id == oid)
                .order_by(ProductionPlanMaterial.id)
            ).all()
        )

    is_bom_fallback = False
    mat_reads: list[ProductionPlanMaterialRead] = []
    if plan_mat_rows:
        for row in plan_mat_rows:
            mp = (
                product_map.get(row.material_product_id)
                if product_map is not None
                else session.get(Product, row.material_product_id)
            )
            if not mp:
                continue
            mat_reads.append(
                _build_material_read(
                    mat_id=row.id,
                    product=mp,
                    qty_per_fg=row.qty_per_fg,
                    waste_pct=row.waste_pct,
                    required_qty=row.required_qty,
                    note=row.note,
                    on_hand_map=on_hand_map,
                    incoming_po_map=incoming_po_map,
                )
            )
    else:
        if bom_rows is None:
            bom_rows = list(
                session.exec(
                    select(ProductComponent)
                    .where(ProductComponent.fg_product_id == order.product_id)
                    .order_by(ProductComponent.id)
                ).all()
            )
        if bom_rows:
            is_bom_fallback = True
            for comp in bom_rows:
                mp = (
                    product_map.get(comp.component_product_id)
                    if product_map is not None
                    else session.get(Product, comp.component_product_id)
                )
                if not mp:
                    continue
                wp = _default_waste_pct(mp.item_type)
                req_qty = _compute_required_qty(
                    order.target_qty,
                    comp.qty_per_fg,
                    wp,
                    mp.item_type,
                    mp.unit,
                    mp.qty_decimals,
                )
                mat_reads.append(
                    _build_material_read(
                        mat_id=None,
                        product=mp,
                        qty_per_fg=comp.qty_per_fg,
                        waste_pct=wp,
                        required_qty=req_qty,
                        note=comp.note,
                        on_hand_map=on_hand_map,
                        incoming_po_map=incoming_po_map,
                    )
                )

    rm_items = [m for m in mat_reads if (m.item_type or "").upper() in ("RM", "BULK")]
    pk_items = [m for m in mat_reads if (m.item_type or "").upper() == "PKG"]
    rm_ready = all(m.status == "READY" for m in rm_items)
    pk_ready = all(m.status == "READY" for m in pk_items)
    shortage_count = sum(1 for m in mat_reads if m.status == "SHORT")

    if not mat_reads:
        readiness_status = "NO_BOM"
    elif rm_ready and pk_ready:
        readiness_status = "READY"
    elif shortage_count > 0:
        readiness_status = "SHORT"
    else:
        readiness_status = "INCOMING"

    if fg_received_map is not None:
        fg_received = round(fg_received_map.get(oid, 0.0), 4)
    else:
        fg_lines = session.exec(
            select(InboundOrderLine, InboundOrder)
            .join(InboundOrder, InboundOrderLine.inbound_order_id == InboundOrder.id)
            .where(
                InboundOrder.production_order_id == oid,
                InboundOrder.is_cancelled == False,  # noqa: E712
                InboundOrder.source_mode == "PRODUCTION",
                InboundOrderLine.product_id == order.product_id,
            )
        ).all()
        fg_received = round(sum(float(ln.received_qty) for ln, _o in fg_lines), 4)

    if linked_counts_map is not None:
        fg_cnt, po_cnt = linked_counts_map.get(oid, (0, 0))
    else:
        inb_orders = list(
            session.exec(
                select(InboundOrder).where(
                    InboundOrder.production_order_id == oid,
                    InboundOrder.is_cancelled == False,  # noqa: E712
                )
            ).all()
        )
        fg_cnt = sum(1 for o in inb_orders if o.source_mode == "PRODUCTION")
        po_cnt = sum(1 for o in inb_orders if o.source_mode in ("EXISTING_PO", "NEW_PO"))

    over_qty = max(0.0, round(fg_received - float(order.target_qty), 4))
    over_pct = (
        round((over_qty / float(order.target_qty)) * 100.0, 2)
        if order.target_qty > 0 and over_qty > 0
        else 0.0
    )

    if milestones_map is not None:
        milestones = milestones_map.get(oid, [])
    else:
        raw_ms = list(
            session.exec(
                select(ProductionMilestone)
                .where(ProductionMilestone.order_id == oid)
                .order_by(ProductionMilestone.milestone_date.desc(), ProductionMilestone.id.desc())  # type: ignore[union-attr]
            ).all()
        )
        ms_user_cache: dict[int, str] = {}
        milestones = []
        for ms in raw_ms:
            if ms.created_by not in ms_user_cache:
                u = (
                    user_map.get(ms.created_by)
                    if user_map is not None
                    else session.get(User, ms.created_by)
                )
                ms_user_cache[ms.created_by] = u.full_name if u else "System"
            milestones.append(
                ProductionMilestoneRead(
                    id=ms.id,  # type: ignore[arg-type]
                    order_id=ms.order_id,
                    title=ms.title,
                    stage=ms.stage,
                    milestone_date=ms.milestone_date,
                    qty=ms.qty,
                    note=ms.note,
                    created_by=ms.created_by,
                    created_by_name=ms_user_cache[ms.created_by],
                    created_at=ms.created_at,
                )
            )

    progress_pct = STAGE_PROGRESS_PCT.get(order.stage, 5)
    if order.stage != "COMPLETED" and order.target_qty > 0 and fg_received >= float(order.target_qty):
        progress_pct = max(progress_pct, 90)

    return ProductionPlanRead(
        id=oid,
        order_no=order.order_no,
        client_id=order.client_id,
        is_dummy_client=bool(getattr(order, "is_dummy_client", False)),
        client_code=client.code if client else "-",
        client_name=client.name if client else "Unknown Brand",
        product_id=order.product_id,
        product_sku=fg_prod.sku if fg_prod else "-",
        product_name=fg_prod.name if fg_prod else "Unknown Product",
        product_unit=fg_prod.unit if fg_prod else "ชิ้น",
        product_image_url=fg_prod.image_url if fg_prod else None,
        po_reference=order.po_reference,
        is_dummy_po=bool(getattr(order, "is_dummy_po", False)),
        dummy_po_reference=getattr(order, "dummy_po_reference", None),
        sales_channel=order.sales_channel,
        target_qty=order.target_qty,
        delivered_qty=order.delivered_qty,
        fg_received_qty=fg_received,
        fg_remaining_qty=max(0.0, round(float(order.target_qty) - fg_received, 4)),
        over_received_qty=over_qty,
        over_received_pct=over_pct,
        over_receive_pct=float(getattr(order, "over_receive_pct", 10.0) or 10.0),
        stage=order.stage,
        progress_pct=progress_pct,
        priority=order.priority,
        planned_start_date=getattr(order, "planned_start_date", None),
        due_date=order.due_date,
        note=order.note,
        has_materials=bool(mat_reads),
        is_bom_fallback=is_bom_fallback,
        rm_ready=rm_ready,
        pk_ready=pk_ready,
        readiness_status=readiness_status,
        rm_total_count=len(rm_items),
        rm_ready_count=sum(1 for m in rm_items if m.status == "READY"),
        pk_total_count=len(pk_items),
        pk_ready_count=sum(1 for m in pk_items if m.status == "READY"),
        shortage_count=shortage_count,
        linked_fg_order_count=fg_cnt,
        linked_po_count=po_cnt,
        materials=mat_reads,
        milestones=milestones,
        created_by=order.created_by,
        created_by_name=creator.full_name if creator else "System",
        created_at=order.created_at,
        updated_at=order.updated_at,
    )


@router.get("/api/production-plans/next-dummy-po", response_model=NextDummyPoRead)
def get_next_dummy_po(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("orders", "read"))],
    prefix: str = Query(default="DPO", max_length=10),
) -> NextDummyPoRead:
    pfx = (prefix or "DPO").strip().upper()
    if pfx not in ("DPO", "DSO"):
        raise HTTPException(
            status_code=400, detail="คำนำหน้า Dummy PO/SO ต้องเป็น DPO หรือ DSO เท่านั้น"
        )
    return NextDummyPoRead(prefix=pfx, dummy_po=_generate_dummy_po(session, pfx))


@router.get("/api/production-plans/bom-preview", response_model=list[ProductionPlanMaterialRead])
def preview_production_plan_bom(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("orders", "read"))],
    product_id: int = Query(..., gt=0),
    target_qty: int = Query(..., gt=0, le=100_000_000),
) -> list[ProductionPlanMaterialRead]:
    fg = session.get(Product, product_id)
    if not fg:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า FG")

    comps = list(
        session.exec(
            select(ProductComponent)
            .where(ProductComponent.fg_product_id == product_id)
            .order_by(ProductComponent.id)
        ).all()
    )
    if not comps:
        return []

    mat_ids = [c.component_product_id for c in comps]
    prod_map = {
        p.id: p
        for p in session.exec(
            select(Product).where(Product.id.in_(mat_ids))  # type: ignore[union-attr]
        ).all()
        if p.id is not None
    }
    on_hand_map, incoming_po_map = _load_mrp_stock_maps(session, mat_ids)

    reads: list[ProductionPlanMaterialRead] = []
    for c in comps:
        mp = prod_map.get(c.component_product_id)
        if not mp or not mp.is_active:
            continue
        wp = _default_waste_pct(mp.item_type)
        req_qty = _compute_required_qty(
            target_qty, c.qty_per_fg, wp, mp.item_type, mp.unit, mp.qty_decimals
        )
        reads.append(
            _build_material_read(
                mat_id=None,
                product=mp,
                qty_per_fg=c.qty_per_fg,
                waste_pct=wp,
                required_qty=req_qty,
                note=c.note,
                on_hand_map=on_hand_map,
                incoming_po_map=incoming_po_map,
            )
        )
    return reads


@router.get("/api/production-plans", response_model=list[ProductionPlanRead])
def list_production_plans(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("orders", "read"))],
    q: Optional[str] = Query(default=None, max_length=120),
    readiness: Optional[str] = Query(default=None, max_length=20),
    include_completed: bool = Query(default=False),
    dummy_po_only: bool = Query(default=False),
    dummy_client_only: bool = Query(default=False),
) -> list[ProductionPlanRead]:
    stmt = select(ProductionOrder)
    if not include_completed:
        stmt = stmt.where(ProductionOrder.stage != "COMPLETED")
    if dummy_po_only:
        stmt = stmt.where(ProductionOrder.is_dummy_po == True)  # noqa: E712
    if dummy_client_only:
        stmt = stmt.where(ProductionOrder.is_dummy_client == True)  # noqa: E712

    if q and q.strip():
        tokens = [tok for tok in q.strip().split() if tok][:MAX_SEARCH_TOKENS]
        for tok in tokens:
            escaped = f"%{_escape_like(tok)}%"
            matched_client_ids = list(
                session.exec(
                    select(Client.id).where(
                        or_(
                            Client.code.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                            Client.name.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                        )
                    )
                ).all()
            )
            matched_product_ids = list(
                session.exec(
                    select(Product.id).where(
                        or_(
                            Product.sku.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                            Product.barcode.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                            Product.alt_codes.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                            Product.name.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                            Product.thai_name.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                            Product.nickname.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                        )
                    )
                ).all()
            )
            clauses = [
                ProductionOrder.order_no.ilike(escaped, escape="\\"),  # type: ignore[attr-defined]
                ProductionOrder.po_reference.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                ProductionOrder.dummy_po_reference.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
                ProductionOrder.note.ilike(escaped, escape="\\"),  # type: ignore[union-attr]
            ]
            if matched_client_ids:
                clauses.append(
                    ProductionOrder.client_id.in_(  # type: ignore[attr-defined]
                        [int(cid) for cid in matched_client_ids if cid is not None]
                    )
                )
            if matched_product_ids:
                clauses.append(
                    ProductionOrder.product_id.in_(  # type: ignore[attr-defined]
                        [int(pid) for pid in matched_product_ids if pid is not None]
                    )
                )
            stmt = stmt.where(or_(*clauses))

    orders = sort_orders(list(session.exec(stmt).all()))
    if not orders:
        return []

    order_ids = [o.id for o in orders if o.id is not None]
    fg_product_ids = list({o.product_id for o in orders})
    client_ids = list({o.client_id for o in orders})
    user_ids = list({o.created_by for o in orders})

    plan_mats_all = list(
        session.exec(
            select(ProductionPlanMaterial)
            .where(ProductionPlanMaterial.production_order_id.in_(order_ids))  # type: ignore[union-attr]
            .order_by(ProductionPlanMaterial.id)
        ).all()
    )
    plan_mats_by_order: dict[int, list[ProductionPlanMaterial]] = {}
    for pm in plan_mats_all:
        plan_mats_by_order.setdefault(pm.production_order_id, []).append(pm)

    fallback_fg_ids = [
        o.product_id for o in orders if (o.id or 0) not in plan_mats_by_order
    ]
    bom_by_fg: dict[int, list[ProductComponent]] = {}
    if fallback_fg_ids:
        for comp in session.exec(
            select(ProductComponent)
            .where(ProductComponent.fg_product_id.in_(list(set(fallback_fg_ids))))  # type: ignore[union-attr]
            .order_by(ProductComponent.id)
        ).all():
            bom_by_fg.setdefault(comp.fg_product_id, []).append(comp)

    all_mat_ids: set[int] = set()
    for pm in plan_mats_all:
        all_mat_ids.add(pm.material_product_id)
    for comps in bom_by_fg.values():
        for c in comps:
            all_mat_ids.add(c.component_product_id)

    all_prod_ids = list(set(fg_product_ids) | all_mat_ids)
    product_map = {
        p.id: p
        for p in session.exec(
            select(Product).where(Product.id.in_(all_prod_ids))  # type: ignore[union-attr]
        ).all()
        if p.id is not None
    }
    client_map = {
        c.id: c
        for c in session.exec(
            select(Client).where(Client.id.in_(client_ids))  # type: ignore[union-attr]
        ).all()
        if c.id is not None
    }
    raw_ms_all = list(
        session.exec(
            select(ProductionMilestone)
            .where(ProductionMilestone.order_id.in_(order_ids))  # type: ignore[union-attr]
            .order_by(ProductionMilestone.milestone_date.desc(), ProductionMilestone.id.desc())  # type: ignore[union-attr]
        ).all()
    )
    all_user_ids = list(set(user_ids) | {ms.created_by for ms in raw_ms_all})
    user_map = {
        u.id: u
        for u in session.exec(
            select(User).where(User.id.in_(all_user_ids))  # type: ignore[union-attr]
        ).all()
        if u.id is not None
    }
    milestones_map: dict[int, list[ProductionMilestoneRead]] = {}
    for ms in raw_ms_all:
        usr = user_map.get(ms.created_by)
        milestones_map.setdefault(ms.order_id, []).append(
            ProductionMilestoneRead(
                id=ms.id,  # type: ignore[arg-type]
                order_id=ms.order_id,
                title=ms.title,
                stage=ms.stage,
                milestone_date=ms.milestone_date,
                qty=ms.qty,
                note=ms.note,
                created_by=ms.created_by,
                created_by_name=usr.full_name if usr else "System",
                created_at=ms.created_at,
            )
        )

    on_hand_map, incoming_po_map = _load_mrp_stock_maps(session, list(all_mat_ids))

    # Batch load FG received qty & linked inbound order counts
    inb_orders = list(
        session.exec(
            select(InboundOrder).where(
                InboundOrder.production_order_id.in_(order_ids),  # type: ignore[union-attr]
                InboundOrder.is_cancelled == False,  # noqa: E712
            )
        ).all()
    )
    linked_counts_map: dict[int, tuple[int, int]] = {}
    inb_order_job: dict[int, int] = {}
    prod_inb_ids: list[int] = []
    for io in inb_orders:
        jid = io.production_order_id
        if jid is None or io.id is None:
            continue
        inb_order_job[io.id] = jid
        fc, pc = linked_counts_map.get(jid, (0, 0))
        if io.source_mode == "PRODUCTION":
            fc += 1
            prod_inb_ids.append(io.id)
        elif io.source_mode in ("EXISTING_PO", "NEW_PO"):
            pc += 1
        linked_counts_map[jid] = (fc, pc)

    order_fg_prod: dict[int, int] = {o.id: o.product_id for o in orders if o.id is not None}
    fg_received_map: dict[int, float] = {}
    if prod_inb_ids:
        for ln in session.exec(
            select(InboundOrderLine).where(
                InboundOrderLine.inbound_order_id.in_(prod_inb_ids)  # type: ignore[union-attr]
            )
        ).all():
            jid = inb_order_job.get(ln.inbound_order_id)
            if jid is not None and ln.product_id == order_fg_prod.get(jid):
                fg_received_map[jid] = round(
                    fg_received_map.get(jid, 0.0) + float(ln.received_qty), 4
                )

    plans = [
        _build_plan_read(
            session=session,
            order=o,
            on_hand_map=on_hand_map,
            incoming_po_map=incoming_po_map,
            plan_mat_rows=plan_mats_by_order.get(o.id or 0, []),
            bom_rows=bom_by_fg.get(o.product_id, []),
            product_map=product_map,
            client_map=client_map,
            user_map=user_map,
            fg_received_map=fg_received_map,
            linked_counts_map=linked_counts_map,
            milestones_map=milestones_map,
        )
        for o in orders
    ]

    r_filter = (readiness or "").strip().upper()
    if r_filter and r_filter != "ALL":
        plans = [p for p in plans if p.readiness_status == r_filter]

    return plans


@router.post("/api/production-plans", response_model=ProductionPlanRead, status_code=201)
def create_production_plan(
    payload: ProductionPlanCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("orders", "create"))],
) -> ProductionPlanRead:
    if payload.is_dummy_client:
        client = _get_or_create_dummy_client(session)
        is_dummy_cli = True
    else:
        if not payload.client_id:
            raise HTTPException(
                status_code=400,
                detail="กรุณาเลือกลูกค้า / แบรนด์ หรือเลือกใช้ลูกค้า Dummy ชั่วคราว",
            )
        client = session.get(Client, payload.client_id)
        if not client or not client.is_active:
            raise HTTPException(
                status_code=404, detail="ไม่พบข้อมูลแบรนด์ลูกค้าหรือถูกปิดใช้งาน"
            )
        is_dummy_cli = client.code == DUMMY_CLIENT_CODE

    fg_prod = session.get(Product, payload.product_id)
    if not fg_prod or not fg_prod.is_active:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า FG หรือสินค้าถูกปิดใช้งาน")

    priority = payload.priority.strip().upper()
    if priority not in VALID_PRIORITIES:
        raise HTTPException(status_code=400, detail=f"ระดับความเร่งด่วนไม่ถูกต้อง: {priority}")

    if payload.is_dummy_po:
        po_ref = (payload.po_reference or "").strip().upper() or _generate_dummy_po(
            session, "DPO"
        )
        is_dummy = True
        dummy_ref: Optional[str] = po_ref
    else:
        po_ref = (payload.po_reference or "").strip()
        if not po_ref:
            raise HTTPException(
                status_code=400,
                detail="กรุณาระบุเลข PO / SO จาก ERP หรือเลือกใช้เลข Dummy ชั่วคราว",
            )
        if po_ref.upper().startswith(("DPO-", "DSO-")):
            raise HTTPException(
                status_code=400,
                detail="เลขที่ขึ้นต้นด้วย DPO-/DSO- สงวนไว้สำหรับโหมด Dummy PO/SO กรุณาติ๊กเลือกใช้เลข Dummy",
            )
        is_dummy = False
        dummy_ref = None

    order_no = (payload.order_no or "").strip().upper() or generate_order_no(session)
    if session.exec(
        select(ProductionOrder).where(ProductionOrder.order_no == order_no)
    ).first():
        raise HTTPException(status_code=400, detail=f"เลขที่แผนผลิต '{order_no}' มีในระบบแล้ว")

    resolved_mats = _validate_and_resolve_materials(
        session, payload.product_id, payload.materials
    )
    mat_ids = [mp.id for _item, mp in resolved_mats if mp.id is not None]
    on_hand_map, incoming_po_map = _load_mrp_stock_maps(session, mat_ids)

    # Determine initial stage automatically from RM / PK readiness
    stage = "BACKLOG"
    if resolved_mats:
        rm_short = False
        pk_short = False
        for item, mp in resolved_mats:
            req_qty = _compute_required_qty(
                payload.target_qty,
                item.qty_per_fg,
                item.waste_pct,
                mp.item_type,
                mp.unit,
                mp.qty_decimals,
            )
            on_hand = on_hand_map.get(mp.id or 0, 0.0)
            if on_hand < req_qty - 1e-6:
                if (mp.item_type or "").upper() in ("RM", "BULK"):
                    rm_short = True
                elif (mp.item_type or "").upper() == "PKG":
                    pk_short = True
        if rm_short:
            stage = "RM_WAIT"
        elif pk_short:
            stage = "PM_WAIT"

    order = ProductionOrder(
        order_no=order_no,
        client_id=client.id,  # type: ignore[arg-type]
        is_dummy_client=is_dummy_cli,
        product_id=payload.product_id,
        po_reference=po_ref,
        is_dummy_po=is_dummy,
        dummy_po_reference=dummy_ref,
        sales_channel=(payload.sales_channel or "").strip() or None,
        target_qty=payload.target_qty,
        delivered_qty=0,
        stage=stage,
        priority=priority,
        planned_start_date=payload.planned_start_date,
        due_date=payload.due_date,
        over_receive_pct=round(float(payload.over_receive_pct), 2),
        note=(payload.note or "").strip() or None,
        created_by=current_user.id,  # type: ignore[arg-type]
    )
    session.add(order)
    session.flush()

    for item, mp in resolved_mats:
        req_qty = _compute_required_qty(
            payload.target_qty,
            item.qty_per_fg,
            item.waste_pct,
            mp.item_type,
            mp.unit,
            mp.qty_decimals,
        )
        session.add(
            ProductionPlanMaterial(
                production_order_id=order.id,  # type: ignore[arg-type]
                material_product_id=mp.id,  # type: ignore[arg-type]
                qty_per_fg=round(float(item.qty_per_fg), 6),
                waste_pct=round(float(item.waste_pct), 2),
                required_qty=req_qty,
                note=(item.note or "").strip() or None,
            )
        )

    session.add(
        ProductionMilestone(
            order_id=order.id,  # type: ignore[arg-type]
            title=f"สร้างแผนผลิต ({'Dummy ' if is_dummy else 'PO/SO '}{po_ref})",
            stage=stage,
            milestone_date=date.today(),
            created_by=current_user.id,  # type: ignore[arg-type]
        )
    )

    session.commit()
    session.refresh(order)

    log_security_event(
        "PRODUCTION_PLAN_CREATED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.order_no,
        detail=(
            f"sku={fg_prod.sku},po={po_ref},dummy={is_dummy},target={order.target_qty},"
            f"over_pct={order.over_receive_pct},mats={len(resolved_mats)},stage={order.stage}"
        ),
    )

    return _build_plan_read(
        session=session,
        order=order,
        on_hand_map=on_hand_map,
        incoming_po_map=incoming_po_map,
    )


@router.post(
    "/api/production-plans/{plan_id}/replace-po",
    response_model=ProductionPlanRead,
)
def replace_production_plan_po(
    plan_id: int,
    payload: ProductionPlanReplacePoRequest,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("orders", "update"))],
) -> ProductionPlanRead:
    order = session.get(ProductionOrder, plan_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบแผนการผลิตนี้")

    real_po = payload.real_po_reference.strip()
    if not real_po:
        raise HTTPException(status_code=400, detail="กรุณาระบุเลข PO / SO จริงจาก ERP")
    if real_po.upper().startswith(("DPO-", "DSO-")):
        raise HTTPException(
            status_code=400,
            detail="เลข PO / SO จริงต้องไม่ขึ้นต้นด้วย DPO- หรือ DSO-",
        )

    reason = (payload.reason or "").strip() or None
    currently_dummy = bool(getattr(order, "is_dummy_po", False))
    if not currently_dummy:
        if current_user.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="เลข PO/SO จริงถูกผูกแล้ว เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่แก้ไขซ้ำได้",
            )
        if not reason:
            raise HTTPException(
                status_code=400, detail="กรุณาระบุเหตุผลในการแก้ไขเลข PO/SO จริง"
            )

    old_po = order.po_reference or "-"
    if currently_dummy and not order.dummy_po_reference:
        order.dummy_po_reference = order.po_reference
    order.po_reference = real_po
    order.is_dummy_po = False
    order.updated_at = datetime.now(timezone.utc)
    session.add(order)
    session.add(
        ProductionMilestone(
            order_id=plan_id,
            title=f"เปลี่ยนเลข PO/SO: {old_po} → {real_po}",
            stage=order.stage,
            milestone_date=date.today(),
            note=reason,
            created_by=current_user.id,  # type: ignore[arg-type]
        )
    )
    session.commit()
    session.refresh(order)

    log_security_event(
        "PRODUCTION_PLAN_PO_REPLACED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.order_no,
        detail=f"old={old_po},new={real_po},was_dummy={currently_dummy},reason={reason or '-'}",
    )

    plan_mats = list(
        session.exec(
            select(ProductionPlanMaterial).where(
                ProductionPlanMaterial.production_order_id == plan_id
            )
        ).all()
    )
    mat_ids = [pm.material_product_id for pm in plan_mats]
    if not mat_ids:
        mat_ids = [
            c.component_product_id
            for c in session.exec(
                select(ProductComponent).where(
                    ProductComponent.fg_product_id == order.product_id
                )
            ).all()
        ]
    on_hand_map, incoming_po_map = _load_mrp_stock_maps(session, mat_ids)
    return _build_plan_read(
        session=session,
        order=order,
        on_hand_map=on_hand_map,
        incoming_po_map=incoming_po_map,
    )


@router.post(
    "/api/production-plans/{plan_id}/replace-client",
    response_model=ProductionPlanRead,
)
def replace_production_plan_client(
    plan_id: int,
    payload: ProductionPlanReplaceClientRequest,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("orders", "update"))],
) -> ProductionPlanRead:
    order = session.get(ProductionOrder, plan_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบแผนการผลิตนี้")

    new_client = session.get(Client, payload.client_id)
    if not new_client or not new_client.is_active:
        raise HTTPException(
            status_code=404, detail="ไม่พบข้อมูลแบรนด์ลูกค้าที่เลือกหรือถูกปิดใช้งาน"
        )
    if new_client.code == DUMMY_CLIENT_CODE:
        raise HTTPException(
            status_code=400, detail="กรุณาเลือกลูกค้า / แบรนด์จริง (ไม่ใช่ Dummy)"
        )

    reason = (payload.reason or "").strip() or None
    currently_dummy = bool(getattr(order, "is_dummy_client", False))
    if not currently_dummy:
        if current_user.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="ลูกค้า/แบรนด์จริงถูกผูกแล้ว เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่แก้ไขซ้ำได้",
            )
        if not reason:
            raise HTTPException(
                status_code=400, detail="กรุณาระบุเหตุผลในการเปลี่ยนลูกค้า/แบรนด์"
            )

    old_client = session.get(Client, order.client_id)
    old_name = old_client.name if old_client else "-"
    order.client_id = new_client.id  # type: ignore[arg-type]
    order.is_dummy_client = False
    order.updated_at = datetime.now(timezone.utc)
    session.add(order)
    session.add(
        ProductionMilestone(
            order_id=plan_id,
            title=f"เปลี่ยนลูกค้า/แบรนด์: {old_name} → {new_client.name}",
            stage=order.stage,
            milestone_date=date.today(),
            note=reason,
            created_by=current_user.id,  # type: ignore[arg-type]
        )
    )
    session.commit()
    session.refresh(order)

    log_security_event(
        "PRODUCTION_PLAN_CLIENT_REPLACED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.order_no,
        detail=f"old={old_name},new={new_client.code}:{new_client.name},was_dummy={currently_dummy},reason={reason or '-'}",
    )

    plan_mats = list(
        session.exec(
            select(ProductionPlanMaterial).where(
                ProductionPlanMaterial.production_order_id == plan_id
            )
        ).all()
    )
    mat_ids = [pm.material_product_id for pm in plan_mats]
    if not mat_ids:
        mat_ids = [
            c.component_product_id
            for c in session.exec(
                select(ProductComponent).where(
                    ProductComponent.fg_product_id == order.product_id
                )
            ).all()
        ]
    on_hand_map, incoming_po_map = _load_mrp_stock_maps(session, mat_ids)
    return _build_plan_read(
        session=session,
        order=order,
        on_hand_map=on_hand_map,
        incoming_po_map=incoming_po_map,
    )


@router.post(
    "/api/production-plans/{plan_id}/progress",
    response_model=ProductionPlanRead,
)
def add_production_plan_progress(
    plan_id: int,
    payload: ProductionPlanProgressCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("orders", "update"))],
) -> ProductionPlanRead:
    order = session.get(ProductionOrder, plan_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบแผนการผลิตนี้")

    old_stage = order.stage
    if payload.stage:
        new_stage = payload.stage.strip().upper()
        if new_stage not in VALID_STAGES:
            raise HTTPException(
                status_code=400, detail=f"สถานะการผลิตไม่ถูกต้อง: {new_stage}"
            )
        order.stage = new_stage

    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="กรุณาระบุหัวข้อความคืบหน้า")

    order.updated_at = datetime.now(timezone.utc)
    session.add(order)
    session.add(
        ProductionMilestone(
            order_id=plan_id,
            title=title,
            stage=order.stage,
            milestone_date=payload.milestone_date or date.today(),
            qty=payload.qty,
            note=(payload.note or "").strip() or None,
            created_by=current_user.id,  # type: ignore[arg-type]
        )
    )
    session.commit()
    session.refresh(order)

    log_security_event(
        "PRODUCTION_PLAN_PROGRESS_UPDATED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.order_no,
        detail=f"stage={old_stage}->{order.stage},title={title},qty={payload.qty}",
    )

    plan_mats = list(
        session.exec(
            select(ProductionPlanMaterial).where(
                ProductionPlanMaterial.production_order_id == plan_id
            )
        ).all()
    )
    mat_ids = [pm.material_product_id for pm in plan_mats]
    if not mat_ids:
        mat_ids = [
            c.component_product_id
            for c in session.exec(
                select(ProductComponent).where(
                    ProductComponent.fg_product_id == order.product_id
                )
            ).all()
        ]
    on_hand_map, incoming_po_map = _load_mrp_stock_maps(session, mat_ids)
    return _build_plan_read(
        session=session,
        order=order,
        on_hand_map=on_hand_map,
        incoming_po_map=incoming_po_map,
    )


@router.put(
    "/api/production-plans/{plan_id}/materials",
    response_model=ProductionPlanRead,
)
def update_production_plan_materials(
    plan_id: int,
    payload: ProductionPlanMaterialsUpdate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("orders", "update"))],
) -> ProductionPlanRead:
    order = session.get(ProductionOrder, plan_id)
    if not order:
        raise HTTPException(status_code=404, detail="ไม่พบแผนการผลิตนี้")

    fields_set = payload.model_fields_set
    restricted = fields_set & {"target_qty", "due_date", "priority", "over_receive_pct", "po_reference"}
    if current_user.role != "admin" and restricted:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่แก้ไขจำนวนเป้าหมาย วันกำหนดส่ง ความเร่งด่วน หรือเพดานรับเกินแผนได้",
        )

    if "target_qty" in fields_set and payload.target_qty is not None:
        if payload.target_qty < order.delivered_qty:
            raise HTTPException(
                status_code=400, detail="จำนวนเป้าหมายต้องไม่น้อยกว่าจำนวนที่ส่งมอบแล้ว"
            )
        order.target_qty = payload.target_qty
    if "planned_start_date" in fields_set:
        order.planned_start_date = payload.planned_start_date
    if "due_date" in fields_set:
        order.due_date = payload.due_date
    if "priority" in fields_set and payload.priority is not None:
        new_prio = payload.priority.strip().upper()
        if new_prio not in VALID_PRIORITIES:
            raise HTTPException(
                status_code=400, detail=f"ระดับความเร่งด่วนไม่ถูกต้อง: {new_prio}"
            )
        order.priority = new_prio
    if "over_receive_pct" in fields_set and payload.over_receive_pct is not None:
        order.over_receive_pct = round(float(payload.over_receive_pct), 2)
    if "po_reference" in fields_set:
        order.po_reference = (payload.po_reference or "").strip() or None
    if "note" in fields_set:
        order.note = (payload.note or "").strip() or None

    resolved_mats = _validate_and_resolve_materials(
        session, order.product_id, payload.materials
    )

    existing_rows = list(
        session.exec(
            select(ProductionPlanMaterial).where(
                ProductionPlanMaterial.production_order_id == plan_id
            )
        ).all()
    )
    for row in existing_rows:
        session.delete(row)
    session.flush()

    for item, mp in resolved_mats:
        req_qty = _compute_required_qty(
            order.target_qty,
            item.qty_per_fg,
            item.waste_pct,
            mp.item_type,
            mp.unit,
            mp.qty_decimals,
        )
        session.add(
            ProductionPlanMaterial(
                production_order_id=plan_id,
                material_product_id=mp.id,  # type: ignore[arg-type]
                qty_per_fg=round(float(item.qty_per_fg), 6),
                waste_pct=round(float(item.waste_pct), 2),
                required_qty=req_qty,
                note=(item.note or "").strip() or None,
            )
        )

    order.updated_at = datetime.now(timezone.utc)
    session.add(order)
    session.commit()
    session.refresh(order)

    mat_ids = [mp.id for _item, mp in resolved_mats if mp.id is not None]
    on_hand_map, incoming_po_map = _load_mrp_stock_maps(session, mat_ids)

    log_security_event(
        "PRODUCTION_PLAN_UPDATED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=order.order_no,
        detail=f"target={order.target_qty},over_pct={order.over_receive_pct},mats={len(resolved_mats)}",
    )

    return _build_plan_read(
        session=session,
        order=order,
        on_hand_map=on_hand_map,
        incoming_po_map=incoming_po_map,
    )
