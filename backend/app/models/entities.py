from datetime import date, datetime, timezone
from typing import Optional
from sqlalchemy import CheckConstraint, UniqueConstraint
from sqlmodel import Field, SQLModel


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(SQLModel, table=True):
    __tablename__ = "users"

    id: Optional[int] = Field(default=None, primary_key=True)
    username: str = Field(index=True, unique=True, max_length=64)
    password_hash: str
    full_name: str = Field(max_length=120)
    role: str = Field(default="staff", max_length=20)  # "admin" | "staff"
    is_active: bool = Field(default=True)
    token_version: int = Field(default=1)
    created_at: datetime = Field(default_factory=utc_now)


class Warehouse(SQLModel, table=True):
    __tablename__ = "warehouses"

    id: Optional[int] = Field(default=None, primary_key=True)
    code: str = Field(index=True, unique=True, max_length=32)
    name: str = Field(max_length=120)
    address: Optional[str] = Field(default=None, max_length=255)
    is_active: bool = Field(default=True)
    created_at: datetime = Field(default_factory=utc_now)


class Location(SQLModel, table=True):
    __tablename__ = "locations"
    __table_args__ = (
        UniqueConstraint("warehouse_id", "bin_code", name="uq_warehouse_bin"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    warehouse_id: int = Field(foreign_key="warehouses.id", index=True)
    zone: str = Field(max_length=64)
    bin_code: str = Field(index=True, max_length=64)
    description: Optional[str] = Field(default=None, max_length=200)
    is_active: bool = Field(default=True)


class Supplier(SQLModel, table=True):
    __tablename__ = "suppliers"

    id: Optional[int] = Field(default=None, primary_key=True)
    code: str = Field(index=True, unique=True, max_length=32)
    name: str = Field(max_length=150)
    contact_name: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=50)
    email: Optional[str] = Field(default=None, max_length=120)
    address: Optional[str] = Field(default=None, max_length=255)
    is_active: bool = Field(default=True)


class Category(SQLModel, table=True):
    __tablename__ = "categories"

    id: Optional[int] = Field(default=None, primary_key=True)
    name: str = Field(index=True, unique=True, max_length=100)
    description: Optional[str] = Field(default=None, max_length=255)


class Product(SQLModel, table=True):
    __tablename__ = "products"

    id: Optional[int] = Field(default=None, primary_key=True)
    sku: str = Field(index=True, unique=True, max_length=64)
    barcode: Optional[str] = Field(default=None, index=True, unique=True, max_length=100)
    name: str = Field(index=True, max_length=200)
    category_id: Optional[int] = Field(default=None, foreign_key="categories.id", index=True)
    default_supplier_id: Optional[int] = Field(
        default=None, foreign_key="suppliers.id", index=True
    )
    unit: str = Field(default="ชิ้น", max_length=32)
    cost_price: float = Field(default=0.0)
    selling_price: float = Field(default=0.0)
    min_stock_level: int = Field(default=0)
    track_lot_expiry: bool = Field(default=False)
    is_active: bool = Field(default=True)
    created_at: datetime = Field(default_factory=utc_now)


class StockBalance(SQLModel, table=True):
    __tablename__ = "stock_balances"
    __table_args__ = (
        CheckConstraint("quantity >= 0", name="ck_stock_balance_non_negative"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    product_id: int = Field(foreign_key="products.id", index=True)
    location_id: int = Field(foreign_key="locations.id", index=True)
    lot_number: str = Field(default="-", index=True, max_length=80)
    expiry_date: Optional[date] = Field(default=None, index=True)
    quantity: int = Field(default=0)
    updated_at: datetime = Field(default_factory=utc_now)


class StockTransaction(SQLModel, table=True):
    __tablename__ = "stock_transactions"

    id: Optional[int] = Field(default=None, primary_key=True)
    doc_no: str = Field(index=True, unique=True, max_length=40)
    tx_type: str = Field(index=True, max_length=20)  # INBOUND | OUTBOUND | TRANSFER | ADJUSTMENT
    supplier_id: Optional[int] = Field(default=None, foreign_key="suppliers.id", index=True)
    reference_no: Optional[str] = Field(default=None, max_length=80)
    note: Optional[str] = Field(default=None, max_length=500)
    created_by: int = Field(foreign_key="users.id", index=True)
    created_at: datetime = Field(default_factory=utc_now, index=True)


class StockTransactionItem(SQLModel, table=True):
    __tablename__ = "stock_transaction_items"

    id: Optional[int] = Field(default=None, primary_key=True)
    transaction_id: int = Field(foreign_key="stock_transactions.id", index=True)
    product_id: int = Field(foreign_key="products.id", index=True)
    from_location_id: Optional[int] = Field(default=None, foreign_key="locations.id")
    to_location_id: Optional[int] = Field(default=None, foreign_key="locations.id")
    lot_number: str = Field(default="-", max_length=80)
    expiry_date: Optional[date] = Field(default=None)
    quantity: int = Field(default=0)
    unit_cost: float = Field(default=0.0)
