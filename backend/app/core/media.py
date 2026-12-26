import hashlib
import hmac
import io
import re
import time
import uuid
from pathlib import Path
from typing import Optional

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import (
    MEDIA_URL_TTL_SECONDS,
    PRODUCT_IMAGE_MAX_BYTES,
    SECRET_KEY,
    UPLOAD_DIR,
)

VALID_IMAGE_TAGS = {"PRODUCT", "CARTON_LABEL", "DETAIL"}
VALID_LOT_IMAGE_TAGS = {"LOT_LABEL", "PALLET", "COA"}
MEDIA_PREFIX = "/api/media/products/"
LOT_MEDIA_PREFIX = "/api/media/lots/"
LOT_IMAGE_MAX_COUNT = 5
SAFE_FILENAME_RE = re.compile(r"^[a-f0-9]{32}(?:_thumb)?\.webp$")
ALLOWED_PIL_FORMATS = {"JPEG", "PNG", "WEBP"}

# Guard against decompression bombs
Image.MAX_IMAGE_PIXELS = 40_000_000


def build_unsigned_media_path(product_id: int, filename: str) -> str:
    return f"{MEDIA_PREFIX}{product_id}/{filename}"


def build_unsigned_lot_media_path(product_id: int, filename: str) -> str:
    return f"{LOT_MEDIA_PREFIX}{product_id}/{filename}"


def strip_media_signature(url: Optional[str]) -> Optional[str]:
    if not url:
        return None
    cleaned = url.strip()
    if not cleaned:
        return None
    if cleaned.startswith(MEDIA_PREFIX) or cleaned.startswith(LOT_MEDIA_PREFIX):
        return cleaned.split("?", 1)[0]
    return cleaned


def _compute_sig(scope: str, product_id: int, filename: str, exp: int) -> str:
    payload = f"{scope}:{product_id}:{filename}:{exp}".encode("utf-8")
    digest = hmac.new(SECRET_KEY.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    return digest[:32]


def _sign_scoped_url(
    path: Optional[str],
    prefix: str,
    scope: str,
    ttl_seconds: int = MEDIA_URL_TTL_SECONDS,
) -> Optional[str]:
    if not path:
        return None
    cleaned = strip_media_signature(path)
    if not cleaned or not cleaned.startswith(prefix):
        return path

    rel = cleaned[len(prefix) :]
    parts = rel.split("/")
    if len(parts) != 2:
        return None
    product_id_str, filename = parts
    if not product_id_str.isdigit() or not SAFE_FILENAME_RE.match(filename):
        return None

    product_id = int(product_id_str)
    exp = int(time.time()) + ttl_seconds
    sig = _compute_sig(scope, product_id, filename, exp)
    return f"{cleaned}?exp={exp}&sig={sig}"


def _verify_scoped_sig(
    scope: str,
    product_id: int,
    filename: str,
    exp: int,
    sig: str,
) -> bool:
    if product_id <= 0 or not SAFE_FILENAME_RE.match(filename):
        return False
    if exp < int(time.time()):
        return False
    expected = _compute_sig(scope, product_id, filename, exp)
    return hmac.compare_digest(expected, sig)


def _get_media_file(subdir: str, product_id: int, filename: str) -> Optional[Path]:
    if product_id <= 0 or not SAFE_FILENAME_RE.match(filename):
        return None
    base_dir = (UPLOAD_DIR / subdir).resolve()
    target = (base_dir / str(product_id) / filename).resolve()
    try:
        if not target.is_relative_to(base_dir):
            return None
    except ValueError:
        return None
    return target if target.is_file() else None


def sign_media_url(
    path: Optional[str],
    ttl_seconds: int = MEDIA_URL_TTL_SECONDS,
) -> Optional[str]:
    return _sign_scoped_url(path, MEDIA_PREFIX, "prod_img", ttl_seconds)


def sign_lot_media_url(
    path: Optional[str],
    ttl_seconds: int = MEDIA_URL_TTL_SECONDS,
) -> Optional[str]:
    return _sign_scoped_url(path, LOT_MEDIA_PREFIX, "lot_img", ttl_seconds)


def verify_media_signature(
    product_id: int,
    filename: str,
    exp: int,
    sig: str,
) -> bool:
    return _verify_scoped_sig("prod_img", product_id, filename, exp, sig)


def verify_lot_media_signature(
    product_id: int,
    filename: str,
    exp: int,
    sig: str,
) -> bool:
    return _verify_scoped_sig("lot_img", product_id, filename, exp, sig)


def get_product_media_file(product_id: int, filename: str) -> Optional[Path]:
    return _get_media_file("products", product_id, filename)


def get_lot_media_file(product_id: int, filename: str) -> Optional[Path]:
    return _get_media_file("lots", product_id, filename)


def _process_and_save_image_in_subdir(
    subdir: str,
    product_id: int,
    raw_bytes: bytes,
) -> dict[str, int | str]:
    if not raw_bytes:
        raise ValueError("ไฟล์รูปภาพว่างเปล่า")
    if len(raw_bytes) > PRODUCT_IMAGE_MAX_BYTES:
        max_mb = PRODUCT_IMAGE_MAX_BYTES // (1024 * 1024)
        raise ValueError(f"ไฟล์รูปภาพมีขนาดใหญ่เกิน {max_mb} MB")

    try:
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            fmt = (probe.format or "").upper()
            probe.verify()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError("รองรับเฉพาะไฟล์รูปภาพ JPG, PNG หรือ WEBP ที่ถูกต้องเท่านั้น") from exc

    if fmt not in ALLOWED_PIL_FORMATS:
        raise ValueError("รองรับเฉพาะไฟล์รูปภาพ JPG, PNG หรือ WEBP เท่านั้น")

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            if img.mode in ("RGBA", "LA", "P"):
                img = img.convert("RGBA")
            else:
                img = img.convert("RGB")

            full_img = img.copy()
            full_img.thumbnail((1600, 1600), Image.Resampling.LANCZOS)

            thumb_img = ImageOps.fit(
                img.copy(),
                (320, 320),
                method=Image.Resampling.LANCZOS,
            )
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError("ไม่สามารถประมวลผลไฟล์รูปภาพได้ กรุณาตรวจสอบไฟล์") from exc

    base_id = uuid.uuid4().hex
    file_name = f"{base_id}.webp"
    thumb_name = f"{base_id}_thumb.webp"

    base_dir = (UPLOAD_DIR / subdir).resolve()
    dest_dir = (base_dir / str(product_id)).resolve()
    if not dest_dir.is_relative_to(base_dir):
        raise ValueError("ไม่สามารถบันทึกไฟล์ไปยังตำแหน่งที่ระบุได้")
    dest_dir.mkdir(parents=True, exist_ok=True)

    full_path = dest_dir / file_name
    thumb_path = dest_dir / thumb_name

    # Re-encoding without exif= strips EXIF/GPS metadata automatically
    full_img.save(full_path, format="WEBP", quality=82, method=4)
    thumb_img.save(thumb_path, format="WEBP", quality=80, method=4)

    return {
        "file_name": file_name,
        "thumb_name": thumb_name,
        "file_size": full_path.stat().st_size,
        "width": full_img.width,
        "height": full_img.height,
    }


def process_and_save_product_image(
    product_id: int,
    raw_bytes: bytes,
) -> dict[str, int | str]:
    return _process_and_save_image_in_subdir("products", product_id, raw_bytes)


def process_and_save_lot_image(
    product_id: int,
    raw_bytes: bytes,
) -> dict[str, int | str]:
    return _process_and_save_image_in_subdir("lots", product_id, raw_bytes)


def _delete_media_files_in_subdir(
    subdir: str,
    product_id: int,
    file_name: str,
    thumb_name: str,
) -> None:
    for fname in (file_name, thumb_name):
        if not SAFE_FILENAME_RE.match(fname):
            continue
        path = _get_media_file(subdir, product_id, fname)
        if path is not None:
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass


def delete_product_media_files(
    product_id: int,
    file_name: str,
    thumb_name: str,
) -> None:
    _delete_media_files_in_subdir("products", product_id, file_name, thumb_name)


def delete_lot_media_files(
    product_id: int,
    file_name: str,
    thumb_name: str,
) -> None:
    _delete_media_files_in_subdir("lots", product_id, file_name, thumb_name)
