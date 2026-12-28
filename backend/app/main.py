import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlmodel import Session
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.core.config import (
    CORS_ORIGINS,
    IS_PRODUCTION,
    PROJECT_NAME,
    TRUSTED_HOSTS,
    validate_security_config,
)
from app.core.database import engine, init_db
from app.routers import (
    auth_users,
    clients,
    inbound,
    orders,
    product_config,
    product_images,
    products,
    stock,
    suppliers,
    warehouses,
)
from app.seed import seed_initial_data

logger = logging.getLogger("whrmk.app")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_security_config()
    init_db()
    with Session(engine) as session:
        seed_initial_data(session)
    yield


app = FastAPI(
    title=PROJECT_NAME,
    version="1.1.0",
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=TRUSTED_HOSTS,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Permissions-Policy", "camera=(self), microphone=(), geolocation=(), payment=()"
    )
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={
            "detail": "เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้งหรือติดต่อผู้ดูแลระบบ"
        },
    )


app.include_router(auth_users.router)
app.include_router(clients.router)
app.include_router(orders.router)
app.include_router(warehouses.router)
app.include_router(suppliers.router)
app.include_router(products.router)
app.include_router(product_config.router)
app.include_router(product_images.router)
app.include_router(inbound.router)
app.include_router(stock.router)


@app.get("/api/health")
def health_check() -> dict:
    return {"status": "ok", "service": PROJECT_NAME}
