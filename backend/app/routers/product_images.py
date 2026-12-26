from typing import Annotated, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func
from sqlmodel import Session, select

from app.core.audit import log_security_event
from app.core.config import PRODUCT_IMAGE_MAX_BYTES, PRODUCT_IMAGE_MAX_COUNT
from app.core.database import get_session
from app.core.media import (
    LOT_IMAGE_MAX_COUNT,
    MEDIA_PREFIX,
    VALID_IMAGE_TAGS,
    VALID_LOT_IMAGE_TAGS,
    build_unsigned_lot_media_path,
    build_unsigned_media_path,
    delete_lot_media_files,
    delete_product_media_files,
    get_lot_media_file,
    get_product_media_file,
    process_and_save_lot_image,
    process_and_save_product_image,
    sign_lot_media_url,
    sign_media_url,
    verify_lot_media_signature,
    verify_media_signature,
)
from app.core.permissions import OPERATION_MENU_KEYS, require_any_read, require_permission
from app.core.rate_limit import extract_client_ip
from app.core.security import require_admin
from app.models.entities import LotImage, Product, ProductImage, User
from app.schemas.api_schemas import LotImageRead, ProductImageRead, ProductImageUpdate

router = APIRouter(tags=["Product Images"])


def _to_image_read(img: ProductImage) -> ProductImageRead:
    full_path = build_unsigned_media_path(img.product_id, img.file_name)
    thumb_path = build_unsigned_media_path(img.product_id, img.thumb_name)
    return ProductImageRead(
        id=img.id,  # type: ignore[arg-type]
        product_id=img.product_id,
        url=sign_media_url(full_path) or full_path,
        thumb_url=sign_media_url(thumb_path) or thumb_path,
        tag=img.tag,
        caption=img.caption,
        is_primary=img.is_primary,
        sort_order=img.sort_order,
        file_size=img.file_size,
        width=img.width,
        height=img.height,
        uploaded_by=img.uploaded_by,
        created_at=img.created_at,
    )


def _sync_primary_image(session: Session, product: Product) -> None:
    rows = session.exec(
        select(ProductImage)
        .where(ProductImage.product_id == product.id)
        .order_by(
            ProductImage.is_primary.desc(),  # type: ignore[attr-defined]
            ProductImage.sort_order.asc(),  # type: ignore[attr-defined]
            ProductImage.id.asc(),  # type: ignore[attr-defined]
        )
    ).all()

    if not rows:
        if product.image_url and product.image_url.startswith(MEDIA_PREFIX):
            product.image_url = None
            session.add(product)
        return

    primary = rows[0]
    for idx, row in enumerate(rows):
        should_be_primary = idx == 0
        if row.is_primary != should_be_primary:
            row.is_primary = should_be_primary
            session.add(row)

    new_url = build_unsigned_media_path(product.id, primary.file_name)  # type: ignore[arg-type]
    if product.image_url != new_url:
        product.image_url = new_url
        session.add(product)


@router.get("/api/products/{product_id}/images", response_model=list[ProductImageRead])
def list_product_images(
    product_id: int,
    session: Annotated[Session, Depends(get_session)],
    _user: Annotated[
        User,
        Depends(
            require_any_read(
                "products", "product_images", "inventory", "orders", *OPERATION_MENU_KEYS
            )
        ),
    ],
) -> list[ProductImageRead]:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    rows = session.exec(
        select(ProductImage)
        .where(ProductImage.product_id == product_id)
        .order_by(
            ProductImage.is_primary.desc(),  # type: ignore[attr-defined]
            ProductImage.sort_order.asc(),  # type: ignore[attr-defined]
            ProductImage.id.asc(),  # type: ignore[attr-defined]
        )
    ).all()
    return [_to_image_read(r) for r in rows]


@router.post(
    "/api/products/{product_id}/images",
    response_model=list[ProductImageRead],
    status_code=201,
)
async def upload_product_images(
    product_id: int,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("product_images", "create"))],
    files: list[UploadFile] = File(...),
    tag: str = Form("PRODUCT"),
    caption: Optional[str] = Form(None),
    is_primary: bool = Form(False),
) -> list[ProductImageRead]:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    clean_tag = (tag or "PRODUCT").strip().upper()
    if clean_tag not in VALID_IMAGE_TAGS:
        raise HTTPException(
            status_code=400,
            detail="ประเภทรูปภาพต้องเป็น PRODUCT, CARTON_LABEL หรือ DETAIL",
        )

    clean_caption = (caption or "").strip() or None
    if clean_caption and len(clean_caption) > 120:
        raise HTTPException(
            status_code=422, detail="คำอธิบายรูปภาพต้องไม่เกิน 120 ตัวอักษร"
        )

    if not files:
        raise HTTPException(status_code=400, detail="กรุณาเลือกไฟล์รูปภาพอย่างน้อย 1 ไฟล์")

    existing_count = int(
        session.exec(
            select(func.count(ProductImage.id)).where(
                ProductImage.product_id == product_id
            )
        ).one()
        or 0
    )
    if existing_count + len(files) > PRODUCT_IMAGE_MAX_COUNT:
        remaining = max(0, PRODUCT_IMAGE_MAX_COUNT - existing_count)
        raise HTTPException(
            status_code=400,
            detail=f"สินค้าหนึ่งรายการเก็บรูปได้สูงสุด {PRODUCT_IMAGE_MAX_COUNT} รูป (อัปโหลดเพิ่มได้อีก {remaining} รูป)",
        )

    max_sort = session.exec(
        select(func.coalesce(func.max(ProductImage.sort_order), -1)).where(
            ProductImage.product_id == product_id
        )
    ).one()
    next_sort = int(max_sort) + 1

    saved_files: list[tuple[str, str]] = []
    created_rows: list[ProductImage] = []
    should_promote_first = is_primary or existing_count == 0

    try:
        for idx, upload in enumerate(files):
            raw = await upload.read(PRODUCT_IMAGE_MAX_BYTES + 1)
            if len(raw) > PRODUCT_IMAGE_MAX_BYTES:
                max_mb = PRODUCT_IMAGE_MAX_BYTES // (1024 * 1024)
                raise ValueError(f"ไฟล์รูปภาพมีขนาดใหญ่เกิน {max_mb} MB")

            meta = process_and_save_product_image(product_id, raw)
            fname = str(meta["file_name"])
            tname = str(meta["thumb_name"])
            saved_files.append((fname, tname))

            row = ProductImage(
                product_id=product_id,
                file_name=fname,
                thumb_name=tname,
                tag=clean_tag,
                caption=clean_caption,
                is_primary=(idx == 0 and should_promote_first),
                sort_order=next_sort + idx,
                file_size=int(meta["file_size"]),
                width=int(meta["width"]),
                height=int(meta["height"]),
                uploaded_by=current_user.id,
            )
            created_rows.append(row)
    except ValueError as exc:
        for fname, tname in saved_files:
            delete_product_media_files(product_id, fname, tname)
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception:
        for fname, tname in saved_files:
            delete_product_media_files(product_id, fname, tname)
        raise

    if should_promote_first:
        existing_rows = session.exec(
            select(ProductImage).where(ProductImage.product_id == product_id)
        ).all()
        for existing in existing_rows:
            if existing.is_primary:
                existing.is_primary = False
                session.add(existing)

    for row in created_rows:
        session.add(row)
    session.flush()
    _sync_primary_image(session, product)
    session.commit()

    for row in created_rows:
        session.refresh(row)

    log_security_event(
        "PRODUCT_IMAGE_UPLOADED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=product.sku,
        detail=f"count={len(created_rows)},tag={clean_tag},primary={should_promote_first}",
    )

    return [_to_image_read(r) for r in created_rows]


@router.patch(
    "/api/products/{product_id}/images/{image_id}",
    response_model=ProductImageRead,
)
def update_product_image(
    product_id: int,
    image_id: int,
    payload: ProductImageUpdate,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("product_images", "update"))],
) -> ProductImageRead:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    img = session.get(ProductImage, image_id)
    if not img or img.product_id != product_id:
        raise HTTPException(status_code=404, detail="ไม่พบรูปภาพสินค้าที่ระบุ")

    changed: list[str] = []

    if payload.tag is not None:
        new_tag = payload.tag.strip().upper()
        if new_tag not in VALID_IMAGE_TAGS:
            raise HTTPException(
                status_code=400,
                detail="ประเภทรูปภาพต้องเป็น PRODUCT, CARTON_LABEL หรือ DETAIL",
            )
        if img.tag != new_tag:
            img.tag = new_tag
            changed.append("tag")

    if "caption" in payload.model_fields_set:
        new_caption = (payload.caption or "").strip() or None
        if img.caption != new_caption:
            img.caption = new_caption
            changed.append("caption")

    if payload.sort_order is not None and img.sort_order != payload.sort_order:
        img.sort_order = payload.sort_order
        changed.append("sort_order")

    if payload.is_primary is True:
        others = session.exec(
            select(ProductImage).where(
                ProductImage.product_id == product_id,
                ProductImage.id != image_id,
            )
        ).all()
        for other in others:
            if other.is_primary:
                other.is_primary = False
                session.add(other)
        img.is_primary = True
        changed.append("is_primary")

    session.add(img)
    session.flush()
    _sync_primary_image(session, product)
    session.commit()
    session.refresh(img)

    log_security_event(
        "PRODUCT_IMAGE_UPDATED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=product.sku,
        detail=f"image_id={image_id},fields={','.join(changed) or 'none'}",
    )

    return _to_image_read(img)


@router.delete(
    "/api/products/{product_id}/images/{image_id}",
    status_code=204,
)
def delete_product_image(
    product_id: int,
    image_id: int,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> None:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    img = session.get(ProductImage, image_id)
    if not img or img.product_id != product_id:
        raise HTTPException(status_code=404, detail="ไม่พบรูปภาพสินค้าที่ระบุ")

    file_name = img.file_name
    thumb_name = img.thumb_name
    session.delete(img)
    session.flush()
    _sync_primary_image(session, product)
    session.commit()

    delete_product_media_files(product_id, file_name, thumb_name)

    log_security_event(
        "PRODUCT_IMAGE_DELETED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=product.sku,
        detail=f"image_id={image_id}",
    )


@router.get("/api/media/products/{product_id}/{filename}")
def serve_product_media(
    product_id: int,
    filename: str,
    exp: int = Query(...),
    sig: str = Query(..., min_length=16, max_length=64),
) -> FileResponse:
    if not verify_media_signature(product_id, filename, exp, sig):
        raise HTTPException(
            status_code=403,
            detail="ลิงก์รูปภาพไม่ถูกต้องหรือหมดอายุ",
        )
    target = get_product_media_file(product_id, filename)
    if target is None:
        raise HTTPException(status_code=404, detail="ไม่พบไฟล์รูปภาพ")

    return FileResponse(
        path=target,
        media_type="image/webp",
        headers={
            "Cache-Control": "private, max-age=3600",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
        },
    )


def _to_lot_image_read(img: LotImage) -> LotImageRead:
    full_path = build_unsigned_lot_media_path(img.product_id, img.file_name)
    thumb_path = build_unsigned_lot_media_path(img.product_id, img.thumb_name)
    return LotImageRead(
        id=img.id,  # type: ignore[arg-type]
        product_id=img.product_id,
        lot_number=img.lot_number,
        url=sign_lot_media_url(full_path) or full_path,
        thumb_url=sign_lot_media_url(thumb_path) or thumb_path,
        tag=img.tag,
        caption=img.caption,
        file_size=img.file_size,
        width=img.width,
        height=img.height,
        uploaded_by=img.uploaded_by,
        created_at=img.created_at,
    )


@router.post(
    "/api/products/{product_id}/lots/images",
    response_model=list[LotImageRead],
    status_code=201,
)
async def upload_lot_images(
    product_id: int,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(require_permission("product_images", "create"))],
    files: list[UploadFile] = File(...),
    lot_number: str = Form("-"),
    tag: str = Form("LOT_LABEL"),
    caption: Optional[str] = Form(None),
) -> list[LotImageRead]:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    clean_lot = (lot_number or "-").strip() or "-"
    if len(clean_lot) > 80:
        raise HTTPException(status_code=422, detail="เลข Lot ต้องไม่เกิน 80 ตัวอักษร")

    clean_tag = (tag or "LOT_LABEL").strip().upper()
    if clean_tag not in VALID_LOT_IMAGE_TAGS:
        raise HTTPException(
            status_code=400, detail="ประเภทรูป Lot ต้องเป็น LOT_LABEL, PALLET หรือ COA"
        )

    clean_caption = (caption or "").strip() or None
    if clean_caption and len(clean_caption) > 120:
        raise HTTPException(
            status_code=422, detail="คำอธิบายรูปภาพต้องไม่เกิน 120 ตัวอักษร"
        )

    if not files:
        raise HTTPException(status_code=400, detail="กรุณาเลือกไฟล์รูปภาพอย่างน้อย 1 ไฟล์")

    existing_count = int(
        session.exec(
            select(func.count(LotImage.id)).where(
                LotImage.product_id == product_id,
                LotImage.lot_number == clean_lot,
            )
        ).one()
        or 0
    )
    if existing_count + len(files) > LOT_IMAGE_MAX_COUNT:
        remaining = max(0, LOT_IMAGE_MAX_COUNT - existing_count)
        raise HTTPException(
            status_code=400,
            detail=f"หนึ่ง Lot เก็บรูปได้สูงสุด {LOT_IMAGE_MAX_COUNT} รูป (อัปโหลดเพิ่มได้อีก {remaining} รูป)",
        )

    saved_files: list[tuple[str, str]] = []
    created_rows: list[LotImage] = []
    try:
        for upload in files:
            raw = await upload.read(PRODUCT_IMAGE_MAX_BYTES + 1)
            if len(raw) > PRODUCT_IMAGE_MAX_BYTES:
                max_mb = PRODUCT_IMAGE_MAX_BYTES // (1024 * 1024)
                raise ValueError(f"ไฟล์รูปภาพมีขนาดใหญ่เกิน {max_mb} MB")

            meta = process_and_save_lot_image(product_id, raw)
            fname = str(meta["file_name"])
            tname = str(meta["thumb_name"])
            saved_files.append((fname, tname))

            created_rows.append(
                LotImage(
                    product_id=product_id,
                    lot_number=clean_lot,
                    file_name=fname,
                    thumb_name=tname,
                    tag=clean_tag,
                    caption=clean_caption,
                    file_size=int(meta["file_size"]),
                    width=int(meta["width"]),
                    height=int(meta["height"]),
                    uploaded_by=current_user.id,
                )
            )
    except ValueError as exc:
        for fname, tname in saved_files:
            delete_lot_media_files(product_id, fname, tname)
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception:
        for fname, tname in saved_files:
            delete_lot_media_files(product_id, fname, tname)
        raise

    for row in created_rows:
        session.add(row)
    session.commit()
    for row in created_rows:
        session.refresh(row)

    log_security_event(
        "LOT_IMAGE_UPLOADED",
        actor=current_user.username,
        client_ip=extract_client_ip(request),
        target=f"{product.sku}:{clean_lot}",
        detail=f"count={len(created_rows)},tag={clean_tag}",
    )
    return [_to_lot_image_read(r) for r in created_rows]


@router.delete(
    "/api/products/{product_id}/lots/images/{image_id}",
    status_code=204,
)
def delete_lot_image(
    product_id: int,
    image_id: int,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    current_admin: Annotated[User, Depends(require_admin)],
) -> None:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="ไม่พบข้อมูลสินค้า")

    img = session.get(LotImage, image_id)
    if not img or img.product_id != product_id:
        raise HTTPException(status_code=404, detail="ไม่พบรูปภาพ Lot ที่ระบุ")

    lot_no = img.lot_number
    file_name = img.file_name
    thumb_name = img.thumb_name
    session.delete(img)
    session.commit()

    delete_lot_media_files(product_id, file_name, thumb_name)
    log_security_event(
        "LOT_IMAGE_DELETED",
        actor=current_admin.username,
        client_ip=extract_client_ip(request),
        target=f"{product.sku}:{lot_no}",
        detail=f"image_id={image_id}",
    )


@router.get("/api/media/lots/{product_id}/{filename}")
def serve_lot_media(
    product_id: int,
    filename: str,
    exp: int = Query(...),
    sig: str = Query(..., min_length=16, max_length=64),
) -> FileResponse:
    if not verify_lot_media_signature(product_id, filename, exp, sig):
        raise HTTPException(
            status_code=403,
            detail="ลิงก์รูปภาพไม่ถูกต้องหรือหมดอายุ",
        )
    target = get_lot_media_file(product_id, filename)
    if target is None:
        raise HTTPException(status_code=404, detail="ไม่พบไฟล์รูปภาพ")

    return FileResponse(
        path=target,
        media_type="image/webp",
        headers={
            "Cache-Control": "private, max-age=3600",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
        },
    )
