import os
from pathlib import Path
from dotenv import load_dotenv

_BACKEND_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(dotenv_path=_BACKEND_ENV_FILE)

PROJECT_NAME = os.getenv("PROJECT_NAME", "WHRMK Warehouse Management API")
APP_ENV = os.getenv("APP_ENV", "development").strip().lower()
IS_PRODUCTION = APP_ENV == "production"

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./whrmk.db")

_BACKEND_DIR = Path(__file__).resolve().parents[2]
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", str(_BACKEND_DIR / "uploads"))).resolve()
MEDIA_URL_TTL_SECONDS = int(os.getenv("MEDIA_URL_TTL_SECONDS", "3600"))
PRODUCT_IMAGE_MAX_BYTES = int(os.getenv("PRODUCT_IMAGE_MAX_BYTES", str(10 * 1024 * 1024)))
PRODUCT_IMAGE_MAX_COUNT = int(os.getenv("PRODUCT_IMAGE_MAX_COUNT", "10"))

DEFAULT_DEV_SECRET_KEY = "whrmk-openwebui-wms-secret-key-change-in-production-2026"
SECRET_KEY = os.getenv("SECRET_KEY", DEFAULT_DEV_SECRET_KEY)
ALGORITHM = "HS256"
JWT_ISSUER = os.getenv("JWT_ISSUER", "whrmk.co.th")
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "").strip()

# 9-hour shift-bounded session (540 minutes)
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "540"))

# Login brute-force protection
LOGIN_RATE_LIMIT_WINDOW_SECONDS = int(
    os.getenv("LOGIN_RATE_LIMIT_WINDOW_SECONDS", "60")
)
LOGIN_RATE_LIMIT_MAX_ATTEMPTS = int(os.getenv("LOGIN_RATE_LIMIT_MAX_ATTEMPTS", "5"))
LOGIN_LOCKOUT_MINUTES = int(os.getenv("LOGIN_LOCKOUT_MINUTES", "15"))

MIN_PASSWORD_LENGTH = 10 if IS_PRODUCTION else 4

DEFAULT_PROD_ORIGINS = (
    "https://www.whrmk.co.th,"
    "https://whrmk.co.th,"
    "https://xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h,"
    "https://www.xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h"
)
DEFAULT_DEV_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS", DEFAULT_PROD_ORIGINS if IS_PRODUCTION else DEFAULT_DEV_ORIGINS
    ).split(",")
    if origin.strip()
]

DEFAULT_PROD_HOSTS = (
    "www.whrmk.co.th,"
    "whrmk.co.th,"
    "xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h,"
    "www.xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h,"
    "127.0.0.1"
)
DEFAULT_DEV_HOSTS = "localhost,127.0.0.1,testserver"

TRUSTED_HOSTS = [
    host.strip()
    for host in os.getenv(
        "TRUSTED_HOSTS", DEFAULT_PROD_HOSTS if IS_PRODUCTION else DEFAULT_DEV_HOSTS
    ).split(",")
    if host.strip()
]

TRUSTED_PROXY_IPS = {
    ip.strip()
    for ip in os.getenv("TRUSTED_PROXY_IPS", "").split(",")
    if ip.strip()
}

INITIAL_ADMIN_USERNAME = os.getenv("INITIAL_ADMIN_USERNAME", "").strip()
INITIAL_ADMIN_PASSWORD = os.getenv("INITIAL_ADMIN_PASSWORD", "").strip()
INITIAL_ADMIN_FULL_NAME = os.getenv(
    "INITIAL_ADMIN_FULL_NAME", "ผู้ดูแลระบบหลัก (Admin)"
).strip()


def validate_security_config() -> None:
    if not IS_PRODUCTION:
        return
    if SECRET_KEY == DEFAULT_DEV_SECRET_KEY or len(SECRET_KEY) < 32:
        raise RuntimeError(
            "Production startup blocked: SECRET_KEY must be set to a strong random string (>= 32 chars)."
        )
    if not CORS_ORIGINS or "*" in CORS_ORIGINS:
        raise RuntimeError(
            "Production startup blocked: CORS_ORIGINS must explicitly list allowed origins and cannot contain '*'."
        )
    if not TRUSTED_HOSTS or "*" in TRUSTED_HOSTS:
        raise RuntimeError(
            "Production startup blocked: TRUSTED_HOSTS must explicitly list allowed hostnames and cannot contain '*'."
        )
