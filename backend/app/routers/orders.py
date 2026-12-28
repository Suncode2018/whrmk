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
    Product,
    ProductionMilestone,
    ProductionOrder,
    User,
)
from app.schemas.api_schemas import (
    ProductionMilestoneCreate,
    ProductionMilestoneRead,
    ProductionOrderCreate,
    ProductionOrderRead,
    ProductionOrderUpdate,
)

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
        due_date=order.due_date,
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
        client_id=payload.client_id,
        product_id=payload.product_id,
        po_reference=(payload.po_reference or "").strip() or None,
        sales_channel=(payload.sales_channel or "").strip() or None,
        target_qty=payload.target_qty,
        delivered_qty=payload.delivered_qty,
        stage=stage,
        priority=priority,
        packaging_spec=(payload.packaging_spec or "").strip() or None,
        subcontractor=(payload.subcontractor or "").strip() or None,
        rm_ready_date=payload.rm_ready_date,
        pm_ready_date=payload.pm_ready_date,
        due_date=payload.due_date,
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
    if "due_date" in fields_set:
        order.due_date = payload.due_date
        changes.append("due_date")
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
