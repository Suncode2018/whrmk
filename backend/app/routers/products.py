import re
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlmodel import Session, or_, select

from app.core.audit import log_security_event
from app.core.database import get_session
from app.core.media import (
    build_unsigned_media_path,
    sign_media_url,
    strip_media_signature,
)
from app.core.permissions import OPERATION_MENU_KEYS, require_any_read, require_permission
from app.core.rate_limit import extract_client_ip
from app.core.security import require_admin
from app.models.entities import (
    Category,
    Client,
    Product,
    ProductComponent,
    ProductImage,
    StockBalance,
    Supplier,
    User,
)
from app.schemas.api_schemas import (
    CategoryCreate,
    CategoryRead,
    CategoryUpdate,
    NextSkuRead,
    ProductCreate,
    ProductRead,
    ProductUpdate,
)
from app.services.stock_service import get_effective_qty_decimals

router = APIRouter(tags=["Categories & Products"])

VALID_ITEM_TYPES = {"RM", "PKG", "FG", "SEMI", "BULK"}
VALID_PRODUCT_STATUSES = {"ACTIVE", "DRAFT", "INACTIVE"}

SKU_PREFIX_BY_TYPE: dict[str, str] = {
    "RM": "T18888",
    "PKG": "T28888",
    "BULK": "T38888",
    "SEMI": "T48888",
    "FG": "T58888",
}


def generate_next_sku(session: Session, item_type: str) -> NextSkuRead:
    itype = (item_type or "FG").strip().upper()
    if itype == "PK":
        itype = "PKG"
    if itype not in SKU_PREFIX_BY_TYPE:
        raise HTTPException(
            status_code=400,
            detail="ประเภทสต็อกต้องเป็น RM, PKG, FG, SEMI หรือ BULK",
        )
    prefix = SKU_PREFIX_BY_TYPE[itype]
    pattern = re.compile(rf"^{re.escape(prefix)}(\d+)$")
    existing_skus = session.exec(
        select(Product.sku).where(Product.sku.like(f"{prefix}%"))
    ).all()
    max_seq = 0
    for existing in existing_skus:
        m = pattern.fullmatch((existing or "").strip().upper())
        if m:
            val = int(m.group(1))
            if val > max_seq:
                max_seq = val
    next_seq = max_seq + 1
    candidate = f"{prefix}{next_seq:04d}"
    while session.exec(select(Product.id).where(Product.sku == candidate)).first():
        next_seq += 1
        candidate = f"{prefix}{next_seq:04d}"
    return NextSkuRead(item_type=itype, prefix=prefix, next_seq=next_seq, sku=candidate)


def validate_packaging_hierarchy(
    units_per_box: Optional[int],
    boxes_per_carton: Optional[int],
    cartons_per_pallet: Optional[int],
    pallet_ti: Optional[int],
    pallet_hi: Optional[int],
) -> tuple[Optional[int], Optional[int], Optional[int]]:
    """Validate 4-tier packaging chain + Ti×Hi and return normalized (cartons_per_pallet, ti, hi)."""
    if (pallet_ti is not None) ^ (pallet_hi is not None):
        raise HTTPException(
            status_code=400,
            detail="กรุณาระบุทั้ง Ti (ลัง/ชั้น) และ Hi (ชั้น/เลท) คู่กัน",
        )
    if pallet_ti is not None and pallet_hi is not None:
        computed = pallet_ti * pallet_hi
        if computed > 100_000:
            raise HTTPException(
                status_code=400,
                detail="ค่า Ti × Hi สูงเกินกำหนด (สูงสุด 100,000 ลัง/เลท)",
            )
        cartons_per_pallet = computed

    if boxes_per_carton is not None and not units_per_box:
        raise HTTPException(
            status_code=400,
            detail="กรุณาระบุ 'หน่วยต่อกล่อง' ก่อนตั้งค่า 'กล่องต่อลัง'",
        )
    if cartons_per_pallet is not None and (not units_per_box or not boxes_per_carton):
        raise HTTPException(
            status_code=400,
            detail="กรุณาระบุ 'หน่วยต่อกล่อง' และ 'กล่องต่อลัง' ก่อนตั้งค่าลังต่อเลท / TiHi",
        )
    return cartons_per_pallet, pallet_ti, pallet_hi


def build_product_read(session: Session, p: Product) -> ProductRead:
    cat = session.get(Category, p.category_id) if p.category_id else None
    sup = session.get(Supplier, p.default_supplier_id) if p.default_supplier_id else None
    cli = session.get(Client, p.client_id) if p.client_id else None
    total_stock = round(
        float(
            session.exec(
                select(func.coalesce(func.sum(StockBalance.quantity), 0)).where(
                    StockBalance.product_id == p.id
                )
            ).one()
            or 0.0
        ),
        4,
    )
    comp_type_single = session.exec(
        select(Product.item_type, func.count(ProductComponent.id))
        .join(Product, ProductComponent.component_product_id == Product.id)
        .where(ProductComponent.fg_product_id == p.id)
        .group_by(Product.item_type)
    ).all()
    component_type_counts = {
        (itype or "PKG").upper(): int(cnt or 0) for itype, cnt in comp_type_single
    }
    component_count = sum(component_type_counts.values())
    used_in_fg_skus = list(
        dict.fromkeys(
            session.exec(
                select(Product.sku)
                .join(ProductComponent, ProductComponent.fg_product_id == Product.id)
                .where(ProductComponent.component_product_id == p.id)
                .order_by(Product.sku)
            ).all()
        )
    )
    image_count = int(
        session.exec(
            select(func.count(ProductImage.id)).where(
                ProductImage.product_id == p.id
            )
        ).one()
        or 0
    )
    primary_img = session.exec(
        select(ProductImage)
        .where(ProductImage.product_id == p.id)
        .order_by(
            ProductImage.is_primary.desc(),  # type: ignore[attr-defined]
            ProductImage.sort_order.asc(),  # type: ignore[attr-defined]
            ProductImage.id.asc(),  # type: ignore[attr-defined]
        )
    ).first()
    active_lot_count = int(
        session.exec(
            select(func.count(StockBalance.id)).where(
                StockBalance.product_id == p.id,
                StockBalance.quantity > 0,
            )
        ).one()
        or 0
    )
    signed_image_url = sign_media_url(p.image_url)
    signed_thumb_url = (
        sign_media_url(build_unsigned_media_path(p.id, primary_img.thumb_name))  # type: ignore[arg-type]
        if (primary_img is not None and p.id is not None)
        else signed_image_url
    )
    return ProductRead(
        id=p.id,  # type: ignore[arg-type]
        sku=p.sku,
        source_product_id=p.source_product_id,
        alt_codes=p.alt_codes,
        barcode=p.barcode,
        name=p.name,
        nickname=p.nickname,
        thai_name=p.thai_name,
        category_id=p.category_id,
        category_name=cat.name if cat else None,
        default_supplier_id=p.default_supplier_id,
        supplier_name=sup.name if sup else None,
        client_id=p.client_id,
        client_code=cli.code if cli else None,
        client_name=cli.name if cli else None,
        item_type=p.item_type or "FG",
        product_status=p.product_status or "ACTIVE",
        sales_channel=p.sales_channel,
        pack_size_label=p.pack_size_label,
        units_per_box=p.units_per_box,
        boxes_per_carton=p.boxes_per_carton,
        box_unit_name=p.box_unit_name or "กล่อง",
        carton_unit_name=p.carton_unit_name or "ลัง",
        cartons_per_pallet=p.cartons_per_pallet,
        pallet_ti=p.pallet_ti,
        pallet_hi=p.pallet_hi,
        pallet_unit_name=p.pallet_unit_name or "เลท",
        image_url=signed_image_url,
        thumb_url=signed_thumb_url,
        image_count=image_count,
        unit=p.unit,
        cost_price=p.cost_price,
        selling_price=p.selling_price,
        min_stock_level=p.min_stock_level,
        track_lot_expiry=p.track_lot_expiry,
        is_active=p.is_active,
        total_stock=total_stock,
        is_low_stock=p.is_active and p.min_stock_level > 0 and total_stock < p.min_stock_level,
        component_count=component_count,
        linked_from_skus=[],
        component_type_counts=component_type_counts,
        used_in_fg_skus=used_in_fg_skus,
        active_lot_count=active_lot_count,
    )


def build_products_read(
    session: Session,
    products: list[Product],
    linked_from_map: Optional[dict[int, list[str]]] = None,
) -> list[ProductRead]:
    """Bulk-build ProductRead objects using constant queries instead of N+1 queries."""
    if not products:
        return []

    cat_map = {c.id: c.name for c in session.exec(select(Category)).all() if c.id is not None}
    sup_map = {s.id: s.name for s in session.exec(select(Supplier)).all() if s.id is not None}
    cli_map = {
        cl.id: (cl.code, cl.name)
        for cl in session.exec(select(Client)).all()
        if cl.id is not None
    }
    stock_rows = session.exec(
        select(
            StockBalance.product_id,
            func.coalesce(func.sum(StockBalance.quantity), 0),
        ).group_by(StockBalance.product_id)
    ).all()
    stock_map = {int(pid): round(float(qty or 0.0), 4) for pid, qty in stock_rows}

    active_lot_rows = session.exec(
        select(
            StockBalance.product_id,
            func.count(StockBalance.id),
        )
        .where(StockBalance.quantity > 0)
        .group_by(StockBalance.product_id)
    ).all()
    active_lot_map = {int(pid): int(cnt or 0) for pid, cnt in active_lot_rows}

    comp_type_rows = session.exec(
        select(
            ProductComponent.fg_product_id,
            Product.item_type,
            func.count(ProductComponent.id),
        )
        .join(Product, ProductComponent.component_product_id == Product.id)
        .group_by(ProductComponent.fg_product_id, Product.item_type)
    ).all()
    comp_type_map: dict[int, dict[str, int]] = {}
    comp_count_map: dict[int, int] = {}
    for fg_id, itype, cnt in comp_type_rows:
        fid = int(fg_id)
        c_int = int(cnt or 0)
        key = (itype or "PKG").upper()
        comp_type_map.setdefault(fid, {})[key] = c_int
        comp_count_map[fid] = comp_count_map.get(fid, 0) + c_int

    used_in_rows = session.exec(
        select(ProductComponent.component_product_id, Product.sku)
        .join(Product, ProductComponent.fg_product_id == Product.id)
        .order_by(Product.sku)
    ).all()
    used_in_map: dict[int, list[str]] = {}
    for comp_pid, fg_sku in used_in_rows:
        lst = used_in_map.setdefault(int(comp_pid), [])
        if fg_sku not in lst:
            lst.append(fg_sku)

    img_count_rows = session.exec(
        select(
            ProductImage.product_id,
            func.count(ProductImage.id),
        ).group_by(ProductImage.product_id)
    ).all()
    img_count_map = {int(pid): int(cnt or 0) for pid, cnt in img_count_rows}

    primary_img_rows = session.exec(
        select(ProductImage.product_id, ProductImage.thumb_name).where(
            ProductImage.is_primary == True  # noqa: E712
        )
    ).all()
    primary_thumb_map = {
        int(pid): build_unsigned_media_path(int(pid), tname)
        for pid, tname in primary_img_rows
    }

    result: list[ProductRead] = []
    for p in products:
        cli_info = cli_map.get(p.client_id) if p.client_id else None
        total_stock = stock_map.get(p.id, 0.0) if p.id is not None else 0.0
        signed_image_url = sign_media_url(p.image_url)
        raw_thumb = primary_thumb_map.get(p.id) if p.id is not None else None
        signed_thumb_url = sign_media_url(raw_thumb) if raw_thumb else signed_image_url
        result.append(
            ProductRead(
                id=p.id,  # type: ignore[arg-type]
                sku=p.sku,
                source_product_id=p.source_product_id,
                alt_codes=p.alt_codes,
                barcode=p.barcode,
                name=p.name,
                nickname=p.nickname,
                thai_name=p.thai_name,
                category_id=p.category_id,
                category_name=cat_map.get(p.category_id) if p.category_id else None,
                default_supplier_id=p.default_supplier_id,
                supplier_name=sup_map.get(p.default_supplier_id)
                if p.default_supplier_id
                else None,
                client_id=p.client_id,
                client_code=cli_info[0] if cli_info else None,
                client_name=cli_info[1] if cli_info else None,
                item_type=p.item_type or "FG",
                product_status=p.product_status or "ACTIVE",
                sales_channel=p.sales_channel,
                pack_size_label=p.pack_size_label,
                units_per_box=p.units_per_box,
                boxes_per_carton=p.boxes_per_carton,
                box_unit_name=p.box_unit_name or "กล่อง",
                carton_unit_name=p.carton_unit_name or "ลัง",
                cartons_per_pallet=p.cartons_per_pallet,
                pallet_ti=p.pallet_ti,
                pallet_hi=p.pallet_hi,
                pallet_unit_name=p.pallet_unit_name or "เลท",
                image_url=signed_image_url,
                thumb_url=signed_thumb_url,
                image_count=img_count_map.get(p.id, 0) if p.id is not None else 0,
                unit=p.unit,
                qty_decimals=p.qty_decimals,
                effective_qty_decimals=get_effective_qty_decimals(
                    p.item_type, p.unit, p.qty_decimals
                ),
                cost_price=p.cost_price,
                selling_price=p.selling_price,
                min_stock_level=p.min_stock_level,
                track_lot_expiry=p.track_lot_expiry,
                is_active=p.is_active,
                total_stock=total_stock,
                is_low_stock=p.is_active
                and p.min_stock_level > 0
                and total_stock < p.min_stock_level,
                component_count=comp_count_map.get(p.id, 0) if p.id is not None else 0,
                linked_from_skus=linked_from_map.get(p.id, [])
                if (linked_from_map and p.id is not None)
                else [],
                component_type_counts=comp_type_map.get(p.id, {})
                if p.id is not None
                else {},
                used_in_fg_skus=used_in_map.get(p.id, []) if p.id is not None else [],
                active_lot_count=active_lot_map.get(p.id, 0) if p.id is not None else 0,
            )
        )
    return result


@router.get("/api/categories", response_model=list[CategoryRead])
def list_categories(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_any_read("products", "orders", "inventory", *OPERATION_MENU_KEYS))],
) -> list[CategoryRead]:
    categories = session.exec(select(Category).order_by(Category.name)).all()
    cnt_rows = session.exec(
        select(Product.category_id, func.count(Product.id))
        .where(Product.category_id.is_not(None))  # type: ignore[union-attr]
        .group_by(Product.category_id)
    ).all()
    cnt_map = {int(cid): int(cnt or 0) for cid, cnt in cnt_rows if cid is not None}
    return [
        CategoryRead(
            id=c.id,  # type: ignore[arg-type]
            name=c.name,
            description=c.description,
            product_count=cnt_map.get(c.id, 0) if c.id is not None else 0,
        )
        for c in categories
    ]


@router.post("/api/categories", response_model=CategoryRead, status_code=201)
def create_category(
    payload: CategoryCreate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_permission("products", "create"))],
) -> CategoryRead:
    name = payload.name.strip()
    if session.exec(select(Category).where(Category.name == name)).first():
        raise HTTPException(status_code=400, detail=f"หมวดหมู่ '{name}' มีในระบบแล้ว")
    cat = Category(
        name=name,
        description=(payload.description or "").strip() or None,
    )
    session.add(cat)
    session.commit()
    session.refresh(cat)
    return CategoryRead(
        id=cat.id,  # type: ignore[arg-type]
        name=cat.name,
        description=cat.description,
        product_count=0,
    )


@router.patch("/api/categories/{category_id}", response_model=CategoryRead)
def update_category(
    category_id: int,
    payload: CategoryUpdate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_permission("products", "update"))],
) -> CategoryRead:
    cat = session.get(Category, category_id)
    if not cat:
        raise HTTPException(status_code=404, detail="ไม่พบหมวดหมู่")

    if payload.name is not None:
        new_name = payload.name.strip()
        dup = session.exec(
            select(Category).where(
                Category.name == new_name, Category.id != category_id
            )
        ).first()
        if dup:
            raise HTTPException(status_code=400, detail=f"หมวดหมู่ '{new_name}' ซ้ำในระบบ")
        cat.name = new_name
    if payload.description is not None:
        cat.description = payload.description.strip() or None

    session.add(cat)
    session.commit()
    session.refresh(cat)
    cnt = session.exec(
        select(func.count(Product.id)).where(Product.category_id == cat.id)
    ).one()
    return CategoryRead(
        id=cat.id,  # type: ignore[arg-type]
        name=cat.name,
        description=cat.description,
        product_count=int(cnt or 0),
    )


@router.delete("/api/categories/{category_id}", status_code=204)
def delete_category(
    category_id: int,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> None:
    cat = session.get(Category, category_id)
    if not cat:
        raise HTTPException(status_code=404, detail="ไม่พบหมวดหมู่")
    cnt = session.exec(
        select(func.count(Product.id)).where(Product.category_id == cat.id)
    ).one()
    if cnt and int(cnt) > 0:
        raise HTTPException(
            status_code=400,
            detail="ไม่สามารถลบหมวดหมู่ที่มีสินค้าผูกอยู่ได้ กรุณาย้ายหมวดหมู่ของสินค้าก่อน",
        )
    session.delete(cat)
    session.commit()


MAX_SEARCH_TOKENS = 8


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _search_rank(p: Product, q_low: str, first_tok: str) -> tuple[int, str]:
    sku_low = (p.sku or "").lower()
    bc_low = (p.barcode or "").lower()
    alt_raw = (p.alt_codes or "").lower()
    alt_tokens = {c.strip() for c in alt_raw.split(",") if c.strip()}
    nick_low = (p.nickname or "").lower()
    thai_low = (p.thai_name or "").lower()
    if sku_low == q_low or (bc_low and bc_low == q_low):
        return (0, sku_low)
    if q_low in alt_tokens:
        return (1, sku_low)
    if nick_low and (nick_low == q_low or nick_low.startswith(q_low)):
        return (2, sku_low)
    if thai_low and (thai_low == q_low or thai_low.startswith(q_low)):
        return (3, sku_low)
    if (
        (nick_low and (q_low in nick_low or first_tok in nick_low))
        or (thai_low and (q_low in thai_low or first_tok in thai_low))
        or (alt_raw and (q_low in alt_raw or first_tok in alt_raw))
    ):
        return (4, sku_low)
    if sku_low.startswith(q_low):
        return (5, sku_low)
    return (6, sku_low)


_LINKED_TYPE_ORDER = {"PKG": 0, "RM": 1, "BULK": 2, "SEMI": 3, "FG": 4}


@router.get("/api/products", response_model=list[ProductRead])
def list_products(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_any_read("products", "orders", "inventory", *OPERATION_MENU_KEYS))],
    q: Optional[str] = Query(default=None, max_length=120),
    category_id: Optional[int] = Query(default=None),
    client_id: Optional[int] = Query(default=None),
    item_type: Optional[str] = Query(default=None),
    product_status: Optional[str] = Query(default=None),
    sales_channel: Optional[str] = Query(default=None, max_length=80),
    low_stock_only: bool = Query(default=False),
    stock_status: Optional[str] = Query(default=None),
    formula_filter: Optional[str] = Query(default=None),
    include_linked: bool = Query(default=True),
    active_only: bool = Query(default=False),
) -> list[ProductRead]:
    q_clean = q.strip() if q else ""
    tokens: list[str] = []

    def _apply_common_filters(s):
        if active_only:
            s = s.where(Product.is_active == True)  # noqa: E712
        if category_id is not None:
            s = s.where(Product.category_id == category_id)
        if client_id is not None:
            s = s.where(Product.client_id == client_id)
        if item_type and item_type.strip().upper() != "ALL":
            s = s.where(Product.item_type == item_type.strip().upper())
        if product_status and product_status.strip().upper() != "ALL":
            s = s.where(Product.product_status == product_status.strip().upper())
        if sales_channel and sales_channel.strip():
            ch_kw = f"%{_escape_like(sales_channel.strip())}%"
            s = s.where(
                Product.sales_channel.ilike(ch_kw, escape="\\")  # type: ignore[union-attr]
            )
        return s

    linked_from_map: dict[int, list[str]] = {}
    if q_clean:
        tokens = [t.strip() for t in q_clean.split() if t.strip()][:MAX_SEARCH_TOKENS]
        # Match against q across ALL categories first so FG->PKG/RM discovery works even when filtered
        q_stmt = select(Product).order_by(Product.sku)
        for tok in tokens:
            kw = f"%{_escape_like(tok)}%"
            q_stmt = q_stmt.where(
                or_(
                    Product.sku.ilike(kw, escape="\\"),  # type: ignore[attr-defined]
                    Product.alt_codes.ilike(kw, escape="\\"),  # type: ignore[union-attr]
                    Product.name.ilike(kw, escape="\\"),  # type: ignore[attr-defined]
                    Product.barcode.ilike(kw, escape="\\"),  # type: ignore[union-attr]
                    Product.nickname.ilike(kw, escape="\\"),  # type: ignore[union-attr]
                    Product.thai_name.ilike(kw, escape="\\"),  # type: ignore[union-attr]
                )
            )
        direct_all = list(session.exec(q_stmt).all())
        direct_ids = {int(p.id) for p in direct_all if p.id is not None}

        candidate_ids = set(direct_ids)
        if include_linked and direct_all:
            fg_sku_by_id = {
                int(p.id): p.sku
                for p in direct_all
                if p.id is not None and (p.item_type or "").upper() == "FG"
            }
            if fg_sku_by_id:
                links = session.exec(
                    select(ProductComponent).where(
                        ProductComponent.fg_product_id.in_(list(fg_sku_by_id.keys()))  # type: ignore[union-attr]
                    )
                ).all()
                for ln in links:
                    fg_sku = fg_sku_by_id.get(ln.fg_product_id)
                    if not fg_sku:
                        continue
                    candidate_ids.add(ln.component_product_id)
                    lst = linked_from_map.setdefault(ln.component_product_id, [])
                    if fg_sku not in lst:
                        lst.append(fg_sku)

        # In HAS_FORMULA mode, also support reverse lookup: searching an RM/PK code reveals its parent FG group(s)
        ff_pre = (formula_filter or "").strip().upper()
        if ff_pre == "HAS_FORMULA" and direct_ids:
            parent_fg_ids = session.exec(
                select(ProductComponent.fg_product_id).where(
                    ProductComponent.component_product_id.in_(list(direct_ids))  # type: ignore[union-attr]
                )
            ).all()
            for p_fg_id in parent_fg_ids:
                candidate_ids.add(int(p_fg_id))
                direct_ids.add(int(p_fg_id))

        if not candidate_ids:
            return []

        stmt = _apply_common_filters(
            select(Product).where(Product.id.in_(list(candidate_ids)))  # type: ignore[union-attr]
        )
        products = list(session.exec(stmt).all())
        q_low = q_clean.lower()
        first_tok = tokens[0].lower()
        products.sort(
            key=lambda p: (
                0 if (p.id is not None and int(p.id) in direct_ids) else 1,
                _search_rank(p, q_low, first_tok)
                if (p.id is not None and int(p.id) in direct_ids)
                else (_LINKED_TYPE_ORDER.get(p.item_type or "PKG", 9), (p.sku or "").lower()),
            )
        )
    else:
        stmt = _apply_common_filters(select(Product).order_by(Product.sku))
        products = list(session.exec(stmt).all())

    items = build_products_read(session, products, linked_from_map=linked_from_map)
    status_filter = (stock_status or "").strip().upper()
    if low_stock_only or status_filter == "LOW_STOCK":
        items = [it for it in items if it.is_low_stock]
    elif status_filter == "IN_STOCK":
        items = [it for it in items if it.total_stock > 0]
    elif status_filter == "OUT_OF_STOCK":
        items = [it for it in items if it.total_stock <= 0]
    ff = (formula_filter or "").strip().upper()
    if ff == "HAS_FORMULA":
        items = [it for it in items if it.component_count > 0]
    elif ff == "FG_NO_FORMULA":
        items = [it for it in items if it.item_type == "FG" and it.component_count == 0]
    return items


@router.get("/api/products/next-sku", response_model=NextSkuRead)
def get_next_sku(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("products", "create"))],
    item_type: str = Query(default="FG"),
) -> NextSkuRead:
    return generate_next_sku(session, item_type)


@router.get("/api/products/lookup/{code}", response_model=ProductRead)
def lookup_product_by_code(
    code: str,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_any_read("products", "orders", "inventory", *OPERATION_MENU_KEYS))],
) -> ProductRead:
    cleaned = code.strip()
    product = session.exec(
        select(Product).where(
            or_(Product.barcode == cleaned, Product.sku == cleaned.upper(), Product.sku == cleaned)
        )
    ).first()
    if not product:
        product = session.exec(
            select(Product).where(
                func.lower(Product.nickname) == cleaned.lower()  # type: ignore[arg-type]
            )
        ).first()
    if not product and cleaned:
        escaped = _escape_like(cleaned)
        alt_candidates = session.exec(
            select(Product).where(
                Product.alt_codes.ilike(f"%{escaped}%", escape="\\")  # type: ignore[union-attr]
            )
        ).all()
        target_low = cleaned.lower()
        for cand in alt_candidates:
            tokens = {
                tok.strip().lower()
                for tok in (cand.alt_codes or "").split(",")
                if tok.strip()
            }
            if target_low in tokens:
                product = cand
                break
    if not product:
        raise HTTPException(
            status_code=404, detail=f"ไม่พบสินค้าที่มีบาร์โค้ดหรือรหัส SKU: {cleaned}"
        )
    return build_product_read(session, product)


@router.post("/api/products", response_model=ProductRead, status_code=201)
def create_product(
    payload: ProductCreate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_permission("products", "create"))],
) -> ProductRead:
    item_type = (payload.item_type or "FG").strip().upper()
    if item_type == "PK":
        item_type = "PKG"
    if item_type not in VALID_ITEM_TYPES:
        raise HTTPException(status_code=400, detail="ประเภทสต็อกต้องเป็น RM, PKG, FG, SEMI หรือ BULK")

    raw_sku = (payload.sku or "").strip().upper()
    if not raw_sku:
        sku = generate_next_sku(session, item_type).sku
    else:
        sku = raw_sku
        if session.exec(select(Product).where(Product.sku == sku)).first():
            suggested = generate_next_sku(session, item_type).sku
            raise HTTPException(
                status_code=400,
                detail=f"รหัส SKU '{sku}' มีในระบบแล้ว (รหัสอัตโนมัติถัดไป: {suggested})",
            )

    barcode = (payload.barcode or "").strip() or None
    if barcode and session.exec(select(Product).where(Product.barcode == barcode)).first():
        raise HTTPException(status_code=400, detail=f"บาร์โค้ด '{barcode}' ซ้ำกับสินค้าอื่นในระบบ")

    product_status = (payload.product_status or "ACTIVE").strip().upper()
    if product_status not in VALID_PRODUCT_STATUSES:
        raise HTTPException(
            status_code=400, detail="สถานะสินค้าต้องเป็น ACTIVE, DRAFT หรือ INACTIVE"
        )
    if payload.client_id is not None and not session.get(Client, payload.client_id):
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลแบรนด์ลูกค้า")

    norm_cpp, norm_ti, norm_hi = validate_packaging_hierarchy(
        payload.units_per_box,
        payload.boxes_per_carton,
        payload.cartons_per_pallet,
        payload.pallet_ti,
        payload.pallet_hi,
    )

    product = Product(
        sku=sku,
        alt_codes=(payload.alt_codes or "").strip() or None,
        barcode=barcode,
        name=payload.name.strip(),
        nickname=(payload.nickname or "").strip() or None,
        thai_name=(payload.thai_name or "").strip() or None,
        category_id=payload.category_id,
        default_supplier_id=payload.default_supplier_id,
        client_id=payload.client_id,
        item_type=item_type,
        product_status=product_status,
        sales_channel=(payload.sales_channel or "").strip() or None,
        pack_size_label=(payload.pack_size_label or "").strip() or None,
        units_per_box=payload.units_per_box,
        boxes_per_carton=payload.boxes_per_carton,
        box_unit_name=(payload.box_unit_name or "กล่อง").strip() or "กล่อง",
        carton_unit_name=(payload.carton_unit_name or "ลัง").strip() or "ลัง",
        cartons_per_pallet=norm_cpp,
        pallet_ti=norm_ti,
        pallet_hi=norm_hi,
        pallet_unit_name=(payload.pallet_unit_name or "เลท").strip() or "เลท",
        image_url=strip_media_signature(payload.image_url),
        unit=payload.unit.strip() or "ชิ้น",
        qty_decimals=payload.qty_decimals,
        cost_price=max(payload.cost_price, 0.0),
        selling_price=max(payload.selling_price, 0.0),
        min_stock_level=max(payload.min_stock_level, 0),
        track_lot_expiry=payload.track_lot_expiry,
        is_active=payload.is_active,
    )
    session.add(product)
    session.commit()
    session.refresh(product)
    return build_product_read(session, product)


@router.patch("/api/products/{product_id}", response_model=ProductRead)
def update_product(
    product_id: int,
    payload: ProductUpdate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_permission("products", "update"))],
) -> ProductRead:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    old_cost_price = product.cost_price

    if payload.sku is not None:
        new_sku = payload.sku.strip().upper()
        dup = session.exec(
            select(Product).where(Product.sku == new_sku, Product.id != product_id)
        ).first()
        if dup:
            raise HTTPException(status_code=400, detail=f"รหัส SKU '{new_sku}' ซ้ำในระบบ")
        product.sku = new_sku

    if payload.barcode is not None:
        new_barcode = payload.barcode.strip() or None
        if new_barcode:
            dup_bc = session.exec(
                select(Product).where(
                    Product.barcode == new_barcode, Product.id != product_id
                )
            ).first()
            if dup_bc:
                raise HTTPException(
                    status_code=400, detail=f"บาร์โค้ด '{new_barcode}' ซ้ำกับสินค้าอื่น"
                )
        product.barcode = new_barcode

    if payload.name is not None:
        product.name = payload.name.strip()
    if "alt_codes" in payload.model_fields_set:
        product.alt_codes = (payload.alt_codes or "").strip() or None
    if "nickname" in payload.model_fields_set:
        product.nickname = (payload.nickname or "").strip() or None
    if "thai_name" in payload.model_fields_set:
        product.thai_name = (payload.thai_name or "").strip() or None
    if "category_id" in payload.model_fields_set:
        product.category_id = payload.category_id
    if "default_supplier_id" in payload.model_fields_set:
        product.default_supplier_id = payload.default_supplier_id
    if "client_id" in payload.model_fields_set:
        if payload.client_id is not None and not session.get(Client, payload.client_id):
            raise HTTPException(status_code=404, detail="ไม่พบข้อมูลแบรนด์ลูกค้า")
        product.client_id = payload.client_id
    if payload.item_type is not None:
        new_type = payload.item_type.strip().upper()
        if new_type not in VALID_ITEM_TYPES:
            raise HTTPException(status_code=400, detail="ประเภทสต็อกต้องเป็น RM, PKG, FG, SEMI หรือ BULK")
        product.item_type = new_type
    if payload.product_status is not None:
        new_status = payload.product_status.strip().upper()
        if new_status not in VALID_PRODUCT_STATUSES:
            raise HTTPException(
                status_code=400, detail="สถานะสินค้าต้องเป็น ACTIVE, DRAFT หรือ INACTIVE"
            )
        product.product_status = new_status
    if "sales_channel" in payload.model_fields_set:
        product.sales_channel = (payload.sales_channel or "").strip() or None
    if "pack_size_label" in payload.model_fields_set:
        product.pack_size_label = (payload.pack_size_label or "").strip() or None
    next_upb = (
        payload.units_per_box
        if "units_per_box" in payload.model_fields_set
        else product.units_per_box
    )
    next_bpc = (
        payload.boxes_per_carton
        if "boxes_per_carton" in payload.model_fields_set
        else product.boxes_per_carton
    )
    next_cpp = (
        payload.cartons_per_pallet
        if "cartons_per_pallet" in payload.model_fields_set
        else product.cartons_per_pallet
    )
    next_ti = (
        payload.pallet_ti
        if "pallet_ti" in payload.model_fields_set
        else product.pallet_ti
    )
    next_hi = (
        payload.pallet_hi
        if "pallet_hi" in payload.model_fields_set
        else product.pallet_hi
    )
    norm_cpp, norm_ti, norm_hi = validate_packaging_hierarchy(
        next_upb, next_bpc, next_cpp, next_ti, next_hi
    )
    product.units_per_box = next_upb
    product.boxes_per_carton = next_bpc
    product.cartons_per_pallet = norm_cpp
    product.pallet_ti = norm_ti
    product.pallet_hi = norm_hi
    if payload.box_unit_name is not None:
        product.box_unit_name = payload.box_unit_name.strip() or "กล่อง"
    if payload.carton_unit_name is not None:
        product.carton_unit_name = payload.carton_unit_name.strip() or "ลัง"
    if payload.pallet_unit_name is not None:
        product.pallet_unit_name = payload.pallet_unit_name.strip() or "เลท"
    if "image_url" in payload.model_fields_set:
        product.image_url = strip_media_signature(payload.image_url)
    if payload.unit is not None:
        product.unit = payload.unit.strip() or "ชิ้น"
    if "qty_decimals" in payload.model_fields_set:
        product.qty_decimals = payload.qty_decimals
    if payload.cost_price is not None:
        product.cost_price = max(payload.cost_price, 0.0)
    if payload.selling_price is not None:
        product.selling_price = max(payload.selling_price, 0.0)
    if payload.min_stock_level is not None:
        product.min_stock_level = max(payload.min_stock_level, 0)
    if payload.track_lot_expiry is not None:
        product.track_lot_expiry = payload.track_lot_expiry
    if payload.is_active is not None:
        product.is_active = payload.is_active

    session.add(product)
    session.commit()
    session.refresh(product)

    if payload.cost_price is not None and product.cost_price != old_cost_price:
        log_security_event(
            "PRODUCT_COST_UPDATED",
            actor=current_admin.username,
            client_ip=extract_client_ip(request),
            target=product.sku,
            detail=f"old_cost={old_cost_price},new_cost={product.cost_price}",
        )

    return build_product_read(session, product)
