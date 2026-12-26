import re
from datetime import datetime, timezone
from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlmodel import Session, select

from app.core.audit import log_security_event
from app.core.database import get_session
from app.core.permissions import OPERATION_MENU_KEYS, require_any_read, require_permission
from app.core.rate_limit import extract_client_ip
from app.models.entities import Product, ProductComponent, StockBalance, User
from app.routers.products import (
    build_product_read,
    build_products_read,
    validate_packaging_hierarchy,
)
from app.schemas.api_schemas import (
    ProductComponentBatchCreate,
    ProductComponentRead,
    ProductComponentUpdate,
    ProductPackagingUpdate,
    ProductRead,
    ProductTreeChildRead,
)

router = APIRouter(tags=["Product Components & Packaging"])

_TYPE_ORDER = {"PKG": 0, "RM": 1, "BULK": 2, "SEMI": 3, "FG": 4}
_STOPWORDS = {
    "the",
    "and",
    "for",
    "with",
    "from",
    "gel",
    "cream",
    "serum",
    "lotion",
    "body",
    "face",
    "skin",
    "pcs",
    "set",
    "new",
    "box",
    "ml",
    "kg",
}


def _build_component_reads(
    session: Session, links: list[ProductComponent]
) -> list[ProductComponentRead]:
    if not links:
        return []
    comp_ids = list({ln.component_product_id for ln in links})
    prods = {
        int(p.id): p
        for p in session.exec(
            select(Product).where(Product.id.in_(comp_ids))  # type: ignore[union-attr]
        ).all()
        if p.id is not None
    }
    stock_rows = session.exec(
        select(
            StockBalance.product_id,
            func.coalesce(func.sum(StockBalance.quantity), 0),
        )
        .where(StockBalance.product_id.in_(comp_ids))  # type: ignore[union-attr]
        .group_by(StockBalance.product_id)
    ).all()
    stock_map = {int(pid): round(float(qty or 0.0), 4) for pid, qty in stock_rows}

    reads: list[ProductComponentRead] = []
    for ln in links:
        comp = prods.get(ln.component_product_id)
        if not comp or comp.id is None:
            continue
        reads.append(
            ProductComponentRead(
                id=int(ln.id),  # type: ignore[arg-type]
                fg_product_id=ln.fg_product_id,
                component_product_id=ln.component_product_id,
                component_sku=comp.sku,
                component_name=comp.name,
                component_nickname=comp.nickname,
                component_item_type=comp.item_type or "PKG",
                component_unit=comp.unit,
                component_total_stock=stock_map.get(int(comp.id), 0.0),
                component_units_per_box=comp.units_per_box,
                component_box_unit_name=comp.box_unit_name or "กล่อง",
                component_boxes_per_carton=comp.boxes_per_carton,
                component_carton_unit_name=comp.carton_unit_name or "ลัง",
                component_cartons_per_pallet=comp.cartons_per_pallet,
                component_pallet_ti=comp.pallet_ti,
                component_pallet_hi=comp.pallet_hi,
                component_pallet_unit_name=comp.pallet_unit_name or "เลท",
                qty_per_fg=ln.qty_per_fg,
                note=ln.note,
                updated_at=ln.updated_at,
            )
        )
    reads.sort(key=lambda r: (_TYPE_ORDER.get(r.component_item_type, 9), r.component_sku))
    return reads


def _extract_tokens(text_parts: list[str | None]) -> list[str]:
    joined = " ".join(p for p in text_parts if p)
    raw = re.split(r"[^a-zA-Z0-9\u0E00-\u0E7F]+", joined.lower())
    seen: set[str] = set()
    tokens: list[str] = []
    for tok in raw:
        if len(tok) < 3 or tok.isdigit() or tok in _STOPWORDS or tok in seen:
            continue
        seen.add(tok)
        tokens.append(tok)
    return tokens


@router.get(
    "/api/products/components/tree",
    response_model=dict[str, list[ProductTreeChildRead]],
)
def get_product_components_tree(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[
        User,
        Depends(
            require_any_read(
                "product_config", "products", "inventory", "orders", *OPERATION_MENU_KEYS
            )
        ),
    ],
    fg_ids: str = Query(..., max_length=400),
) -> dict[str, list[ProductTreeChildRead]]:
    parsed_ids: list[int] = []
    seen_ids: set[int] = set()
    for raw in fg_ids.split(","):
        tok = raw.strip()
        if not tok.isdigit():
            continue
        val = int(tok)
        if val > 0 and val not in seen_ids:
            seen_ids.add(val)
            parsed_ids.append(val)
            if len(parsed_ids) >= 60:
                break

    if not parsed_ids:
        return {}

    links = list(
        session.exec(
            select(ProductComponent).where(
                ProductComponent.fg_product_id.in_(parsed_ids)  # type: ignore[union-attr]
            )
        ).all()
    )
    if not links:
        return {str(fid): [] for fid in parsed_ids}

    comp_ids = list({int(ln.component_product_id) for ln in links})
    comp_products = list(
        session.exec(
            select(Product).where(Product.id.in_(comp_ids))  # type: ignore[union-attr]
        ).all()
    )
    comp_reads = build_products_read(session, comp_products)
    comp_read_map = {cr.id: cr for cr in comp_reads}

    grouped: dict[str, list[ProductTreeChildRead]] = {str(fid): [] for fid in parsed_ids}
    for ln in links:
        comp_read = comp_read_map.get(int(ln.component_product_id))
        if not comp_read or ln.id is None:
            continue
        grouped.setdefault(str(ln.fg_product_id), []).append(
            ProductTreeChildRead(
                link_id=int(ln.id),
                fg_product_id=int(ln.fg_product_id),
                qty_per_fg=ln.qty_per_fg,
                note=ln.note,
                product=comp_read,
            )
        )

    for lst in grouped.values():
        lst.sort(
            key=lambda item: (
                _TYPE_ORDER.get(item.product.item_type or "PKG", 9),
                (item.product.sku or "").lower(),
            )
        )
    return grouped


@router.get(
    "/api/products/{fg_id}/components",
    response_model=list[ProductComponentRead],
)
def list_product_components(
    fg_id: int,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_any_read("product_config", "products"))],
) -> list[ProductComponentRead]:
    fg = session.get(Product, fg_id)
    if not fg:
        raise HTTPException(status_code=404, detail="ไม่พบสินค้าที่ระบุ")
    links = list(
        session.exec(
            select(ProductComponent).where(ProductComponent.fg_product_id == fg_id)
        ).all()
    )
    return _build_component_reads(session, links)


@router.get(
    "/api/products/{fg_id}/components/suggest",
    response_model=list[ProductRead],
)
def suggest_product_components(
    fg_id: int,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(require_permission("product_config", "read"))],
) -> list[ProductRead]:
    fg = session.get(Product, fg_id)
    if not fg:
        raise HTTPException(status_code=404, detail="ไม่พบสินค้าที่ระบุ")

    tokens = _extract_tokens([fg.name, fg.nickname, fg.thai_name])
    if not tokens:
        return []

    existing_comp_ids = set(
        session.exec(
            select(ProductComponent.component_product_id).where(
                ProductComponent.fg_product_id == fg_id
            )
        ).all()
    )
    existing_comp_ids.add(fg_id)

    candidates = list(
        session.exec(
            select(Product).where(Product.item_type != "FG")
        ).all()
    )

    scored: list[tuple[int, int, str, Product]] = []
    min_score = 2 if len(tokens) >= 2 else 1
    for cand in candidates:
        if cand.id is None or cand.id in existing_comp_ids:
            continue
        haystack = " ".join(
            p.lower() for p in (cand.name, cand.nickname, cand.thai_name) if p
        )
        score = sum(1 for tok in tokens if tok in haystack)
        if score >= min_score:
            scored.append(
                (
                    -score,
                    _TYPE_ORDER.get(cand.item_type or "PKG", 9),
                    cand.sku,
                    cand,
                )
            )

    scored.sort(key=lambda item: (item[0], item[1], item[2]))
    top_products = [item[3] for item in scored[:25]]
    return build_products_read(session, top_products)


@router.post(
    "/api/products/{fg_id}/components",
    response_model=list[ProductComponentRead],
    status_code=201,
)
def add_product_components(
    fg_id: int,
    payload: ProductComponentBatchCreate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("product_config", "create"))],
) -> list[ProductComponentRead]:
    fg = session.get(Product, fg_id)
    if not fg:
        raise HTTPException(status_code=404, detail="ไม่พบสินค้าหลักที่ระบุ")
    if (fg.item_type or "").upper() != "FG":
        raise HTTPException(
            status_code=400, detail="สามารถผูกสูตรส่วนประกอบได้เฉพาะสินค้าประเภท FG เท่านั้น"
        )

    now = datetime.now(timezone.utc)
    linked_skus: list[str] = []
    for entry in payload.items:
        if entry.component_product_id == fg_id:
            raise HTTPException(status_code=400, detail="ไม่สามารถผูกสินค้ากับตัวเองได้")
        comp = session.get(Product, entry.component_product_id)
        if not comp:
            raise HTTPException(
                status_code=404,
                detail=f"ไม่พบสินค้ารหัสส่วนประกอบ ID {entry.component_product_id}",
            )
        existing = session.exec(
            select(ProductComponent).where(
                ProductComponent.fg_product_id == fg_id,
                ProductComponent.component_product_id == entry.component_product_id,
            )
        ).first()
        note_clean = (entry.note or "").strip() or None
        if existing:
            existing.qty_per_fg = round(float(entry.qty_per_fg), 4)
            existing.note = note_clean
            existing.updated_at = now
            session.add(existing)
        else:
            link = ProductComponent(
                fg_product_id=fg_id,
                component_product_id=entry.component_product_id,
                qty_per_fg=round(float(entry.qty_per_fg), 4),
                note=note_clean,
                created_by=current_user.id,
                created_at=now,
                updated_at=now,
            )
            session.add(link)
        linked_skus.append(comp.sku)

    session.commit()
    log_security_event(
        "PRODUCT_COMPONENT_LINKED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=fg.sku,
        detail=f"components={','.join(linked_skus)}",
    )
    all_links = list(
        session.exec(
            select(ProductComponent).where(ProductComponent.fg_product_id == fg_id)
        ).all()
    )
    return _build_component_reads(session, all_links)


@router.patch(
    "/api/products/{fg_id}/components/{link_id}",
    response_model=ProductComponentRead,
)
def update_product_component(
    fg_id: int,
    link_id: int,
    payload: ProductComponentUpdate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("product_config", "update"))],
) -> ProductComponentRead:
    link = session.get(ProductComponent, link_id)
    if not link or link.fg_product_id != fg_id:
        raise HTTPException(status_code=404, detail="ไม่พบความสัมพันธ์ที่ระบุ")

    if payload.qty_per_fg is not None:
        link.qty_per_fg = round(float(payload.qty_per_fg), 4)
    if "note" in payload.model_fields_set:
        link.note = (payload.note or "").strip() or None
    link.updated_at = datetime.now(timezone.utc)
    session.add(link)
    session.commit()
    session.refresh(link)

    fg = session.get(Product, fg_id)
    comp = session.get(Product, link.component_product_id)
    log_security_event(
        "PRODUCT_COMPONENT_UPDATED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=fg.sku if fg else str(fg_id),
        detail=f"component={comp.sku if comp else link.component_product_id},qty={link.qty_per_fg}",
    )
    return _build_component_reads(session, [link])[0]


@router.delete("/api/products/{fg_id}/components/{link_id}", status_code=204)
def delete_product_component(
    fg_id: int,
    link_id: int,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("product_config", "update"))],
) -> None:
    link = session.get(ProductComponent, link_id)
    if not link or link.fg_product_id != fg_id:
        raise HTTPException(status_code=404, detail="ไม่พบความสัมพันธ์ที่ระบุ")

    fg = session.get(Product, fg_id)
    comp = session.get(Product, link.component_product_id)
    session.delete(link)
    session.commit()

    log_security_event(
        "PRODUCT_COMPONENT_UNLINKED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=fg.sku if fg else str(fg_id),
        detail=f"component={comp.sku if comp else link.component_product_id}",
    )


@router.patch("/api/products/{product_id}/packaging", response_model=ProductRead)
def update_product_packaging(
    product_id: int,
    payload: ProductPackagingUpdate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("product_config", "update"))],
) -> ProductRead:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    changed: list[str] = []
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

    if payload.box_unit_name is not None:
        product.box_unit_name = payload.box_unit_name.strip() or "กล่อง"
        changed.append(f"box_unit={product.box_unit_name}")
    if "units_per_box" in payload.model_fields_set:
        product.units_per_box = next_upb
        changed.append(f"units_per_box={product.units_per_box}")
    if payload.carton_unit_name is not None:
        product.carton_unit_name = payload.carton_unit_name.strip() or "ลัง"
        changed.append(f"carton_unit={product.carton_unit_name}")
    if "boxes_per_carton" in payload.model_fields_set:
        product.boxes_per_carton = next_bpc
        changed.append(f"boxes_per_carton={product.boxes_per_carton}")
    if payload.pallet_unit_name is not None:
        product.pallet_unit_name = payload.pallet_unit_name.strip() or "เลท"
        changed.append(f"pallet_unit={product.pallet_unit_name}")
    if (
        "cartons_per_pallet" in payload.model_fields_set
        or "pallet_ti" in payload.model_fields_set
        or "pallet_hi" in payload.model_fields_set
    ):
        product.cartons_per_pallet = norm_cpp
        product.pallet_ti = norm_ti
        product.pallet_hi = norm_hi
        changed.append(f"tihi={norm_ti}x{norm_hi},cpp={norm_cpp}")

    session.add(product)
    session.commit()
    session.refresh(product)

    log_security_event(
        "PRODUCT_PACKAGING_UPDATED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=product.sku,
        detail=",".join(changed) or "noop",
    )
    return build_product_read(session, product)
