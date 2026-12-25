from typing import Annotated, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlmodel import Session, or_, select

from app.core.database import get_session
from app.core.security import get_current_user, require_admin
from app.models.entities import Category, Product, StockBalance, Supplier, User
from app.schemas.api_schemas import (
    CategoryCreate,
    CategoryRead,
    CategoryUpdate,
    ProductCreate,
    ProductRead,
    ProductUpdate,
)

router = APIRouter(tags=["Categories & Products"])


def build_product_read(session: Session, p: Product) -> ProductRead:
    cat = session.get(Category, p.category_id) if p.category_id else None
    sup = session.get(Supplier, p.default_supplier_id) if p.default_supplier_id else None
    total_stock = int(
        session.exec(
            select(func.coalesce(func.sum(StockBalance.quantity), 0)).where(
                StockBalance.product_id == p.id
            )
        ).one()
        or 0
    )
    return ProductRead(
        id=p.id,  # type: ignore[arg-type]
        sku=p.sku,
        barcode=p.barcode,
        name=p.name,
        category_id=p.category_id,
        category_name=cat.name if cat else None,
        default_supplier_id=p.default_supplier_id,
        supplier_name=sup.name if sup else None,
        unit=p.unit,
        cost_price=p.cost_price,
        selling_price=p.selling_price,
        min_stock_level=p.min_stock_level,
        track_lot_expiry=p.track_lot_expiry,
        is_active=p.is_active,
        total_stock=total_stock,
        is_low_stock=p.is_active and p.min_stock_level > 0 and total_stock < p.min_stock_level,
    )


@router.get("/api/categories", response_model=list[CategoryRead])
def list_categories(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
) -> list[CategoryRead]:
    categories = session.exec(select(Category).order_by(Category.name)).all()
    result: list[CategoryRead] = []
    for c in categories:
        cnt = session.exec(
            select(func.count(Product.id)).where(Product.category_id == c.id)
        ).one()
        result.append(
            CategoryRead(
                id=c.id,  # type: ignore[arg-type]
                name=c.name,
                description=c.description,
                product_count=int(cnt or 0),
            )
        )
    return result


@router.post("/api/categories", response_model=CategoryRead, status_code=201)
def create_category(
    payload: CategoryCreate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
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
    _admin: Annotated[User, Depends(require_admin)],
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


@router.get("/api/products", response_model=list[ProductRead])
def list_products(
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
    q: Optional[str] = Query(default=None),
    category_id: Optional[int] = Query(default=None),
    low_stock_only: bool = Query(default=False),
    active_only: bool = Query(default=False),
) -> list[ProductRead]:
    stmt = select(Product).order_by(Product.sku)
    if active_only:
        stmt = stmt.where(Product.is_active == True)  # noqa: E712
    if category_id is not None:
        stmt = stmt.where(Product.category_id == category_id)
    if q and q.strip():
        kw = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Product.sku.ilike(kw),  # type: ignore[attr-defined]
                Product.name.ilike(kw),  # type: ignore[attr-defined]
                Product.barcode.ilike(kw),  # type: ignore[union-attr]
            )
        )

    products = session.exec(stmt).all()
    items = [build_product_read(session, p) for p in products]
    if low_stock_only:
        items = [it for it in items if it.is_low_stock]
    return items


@router.get("/api/products/lookup/{code}", response_model=ProductRead)
def lookup_product_by_code(
    code: str,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[User, Depends(get_current_user)],
) -> ProductRead:
    cleaned = code.strip()
    product = session.exec(
        select(Product).where(
            or_(Product.barcode == cleaned, Product.sku == cleaned.upper(), Product.sku == cleaned)
        )
    ).first()
    if not product:
        raise HTTPException(
            status_code=404, detail=f"ไม่พบสินค้าที่มีบาร์โค้ดหรือรหัส SKU: {cleaned}"
        )
    return build_product_read(session, product)


@router.post("/api/products", response_model=ProductRead, status_code=201)
def create_product(
    payload: ProductCreate,
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> ProductRead:
    sku = payload.sku.strip().upper()
    if session.exec(select(Product).where(Product.sku == sku)).first():
        raise HTTPException(status_code=400, detail=f"รหัส SKU '{sku}' มีในระบบแล้ว")

    barcode = (payload.barcode or "").strip() or None
    if barcode and session.exec(select(Product).where(Product.barcode == barcode)).first():
        raise HTTPException(status_code=400, detail=f"บาร์โค้ด '{barcode}' ซ้ำกับสินค้าอื่นในระบบ")

    product = Product(
        sku=sku,
        barcode=barcode,
        name=payload.name.strip(),
        category_id=payload.category_id,
        default_supplier_id=payload.default_supplier_id,
        unit=payload.unit.strip() or "ชิ้น",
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
    session: Annotated[Session, Depends(get_session)],
    _admin: Annotated[User, Depends(require_admin)],
) -> ProductRead:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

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
    if "category_id" in payload.model_fields_set:
        product.category_id = payload.category_id
    if "default_supplier_id" in payload.model_fields_set:
        product.default_supplier_id = payload.default_supplier_id
    if payload.unit is not None:
        product.unit = payload.unit.strip() or "ชิ้น"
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
    return build_product_read(session, product)
