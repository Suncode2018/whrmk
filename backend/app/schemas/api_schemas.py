from datetime import date, datetime
from typing import Optional
from pydantic import BaseModel, Field


# --- Auth & Users ---
class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class UserRead(BaseModel):
    id: int
    username: str
    full_name: str
    role: str
    is_active: bool
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=4, max_length=128)
    full_name: str = Field(min_length=1, max_length=120)
    role: str = "staff"
    is_active: bool = True


class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None
    password: Optional[str] = None


# --- Warehouses & Locations ---
class WarehouseCreate(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=120)
    address: Optional[str] = None
    is_active: bool = True


class WarehouseUpdate(BaseModel):
    code: Optional[str] = None
    name: Optional[str] = None
    address: Optional[str] = None
    is_active: Optional[bool] = None


class WarehouseRead(BaseModel):
    id: int
    code: str
    name: str
    address: Optional[str]
    is_active: bool
    location_count: int = 0
    total_units: int = 0


class LocationCreate(BaseModel):
    warehouse_id: int
    zone: str = Field(min_length=1, max_length=64)
    bin_code: str = Field(min_length=1, max_length=64)
    description: Optional[str] = None
    is_active: bool = True


class LocationUpdate(BaseModel):
    zone: Optional[str] = None
    bin_code: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = None


class LocationRead(BaseModel):
    id: int
    warehouse_id: int
    warehouse_code: str
    warehouse_name: str
    zone: str
    bin_code: str
    description: Optional[str]
    is_active: bool
    total_units: int = 0


# --- Suppliers & Categories ---
class SupplierCreate(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=150)
    contact_name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    is_active: bool = True


class SupplierUpdate(BaseModel):
    code: Optional[str] = None
    name: Optional[str] = None
    contact_name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    is_active: Optional[bool] = None


class SupplierRead(BaseModel):
    id: int
    code: str
    name: str
    contact_name: Optional[str]
    phone: Optional[str]
    email: Optional[str]
    address: Optional[str]
    is_active: bool


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: Optional[str] = None


class CategoryUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None


class CategoryRead(BaseModel):
    id: int
    name: str
    description: Optional[str]
    product_count: int = 0


# --- Products ---
class ProductCreate(BaseModel):
    sku: str = Field(min_length=1, max_length=64)
    barcode: Optional[str] = Field(default=None, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    category_id: Optional[int] = None
    default_supplier_id: Optional[int] = None
    unit: str = Field(default="ชิ้น", min_length=1, max_length=32)
    cost_price: float = Field(default=0.0, ge=0.0, le=100_000_000.0)
    selling_price: float = Field(default=0.0, ge=0.0, le=100_000_000.0)
    min_stock_level: int = Field(default=0, ge=0, le=1_000_000)
    track_lot_expiry: bool = False
    is_active: bool = True


class ProductUpdate(BaseModel):
    sku: Optional[str] = Field(default=None, min_length=1, max_length=64)
    barcode: Optional[str] = Field(default=None, max_length=100)
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    category_id: Optional[int] = None
    default_supplier_id: Optional[int] = None
    unit: Optional[str] = Field(default=None, min_length=1, max_length=32)
    cost_price: Optional[float] = Field(default=None, ge=0.0, le=100_000_000.0)
    selling_price: Optional[float] = Field(default=None, ge=0.0, le=100_000_000.0)
    min_stock_level: Optional[int] = Field(default=None, ge=0, le=1_000_000)
    track_lot_expiry: Optional[bool] = None
    is_active: Optional[bool] = None


class ProductRead(BaseModel):
    id: int
    sku: str
    barcode: Optional[str]
    name: str
    category_id: Optional[int]
    category_name: Optional[str] = None
    default_supplier_id: Optional[int]
    supplier_name: Optional[str] = None
    unit: str
    cost_price: float
    selling_price: float
    min_stock_level: int
    track_lot_expiry: bool
    is_active: bool
    total_stock: int = 0
    is_low_stock: bool = False


# --- Stock Balances & Transactions ---
class StockBalanceRead(BaseModel):
    id: int
    product_id: int
    sku: str
    barcode: Optional[str]
    product_name: str
    category_name: Optional[str]
    unit: str
    cost_price: float
    min_stock_level: int
    track_lot_expiry: bool
    location_id: int
    warehouse_id: int
    warehouse_code: str
    warehouse_name: str
    zone: str
    bin_code: str
    lot_number: str
    expiry_date: Optional[date]
    quantity: int
    days_until_expiry: Optional[int]
    expiry_status: str  # NORMAL | NEAR_EXPIRY | EXPIRED | NO_EXPIRY
    updated_at: datetime


class StockOperationItemInput(BaseModel):
    product_id: int
    from_location_id: Optional[int] = None
    to_location_id: Optional[int] = None
    lot_number: Optional[str] = Field(default="-", max_length=80)
    expiry_date: Optional[date] = None
    quantity: int = Field(default=0, ge=-1_000_000, le=1_000_000)
    counted_quantity: Optional[int] = Field(default=None, ge=0, le=1_000_000)
    unit_cost: Optional[float] = Field(default=None, ge=0.0, le=100_000_000.0)


class StockTransactionCreate(BaseModel):
    tx_type: str = Field(max_length=20)  # INBOUND | OUTBOUND | TRANSFER | ADJUSTMENT
    supplier_id: Optional[int] = None
    reference_no: Optional[str] = Field(default=None, max_length=80)
    note: Optional[str] = Field(default=None, max_length=500)
    items: list[StockOperationItemInput] = Field(min_length=1, max_length=200)


class StockTransactionItemRead(BaseModel):
    id: int
    product_id: int
    sku: str
    product_name: str
    unit: str
    from_location_id: Optional[int]
    from_location_label: Optional[str] = None
    to_location_id: Optional[int]
    to_location_label: Optional[str] = None
    lot_number: str
    expiry_date: Optional[date]
    quantity: int
    unit_cost: float


class StockTransactionRead(BaseModel):
    id: int
    doc_no: str
    tx_type: str
    supplier_id: Optional[int]
    supplier_name: Optional[str] = None
    reference_no: Optional[str]
    note: Optional[str]
    created_by: int
    created_by_name: str
    created_at: datetime
    items: list[StockTransactionItemRead] = []


class FefoSuggestionItem(BaseModel):
    balance_id: int
    product_id: int
    location_id: int
    warehouse_code: str
    warehouse_name: str
    zone: str
    bin_code: str
    lot_number: str
    expiry_date: Optional[date]
    available_qty: int
    suggested_qty: int


class DashboardSummary(BaseModel):
    total_products: int
    total_units_in_stock: int
    total_inventory_value: float
    low_stock_count: int
    near_expiry_count: int
    expired_count: int
    warehouse_count: int
    low_stock_items: list[ProductRead]
    near_expiry_items: list[StockBalanceRead]
    recent_transactions: list[StockTransactionRead]
