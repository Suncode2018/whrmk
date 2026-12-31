from datetime import date, datetime
from typing import Optional
from pydantic import BaseModel, Field


# --- Auth & Users ---
class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class MenuPermissionFlags(BaseModel):
    read: bool = False
    create: bool = False
    update: bool = False


class MenuDefinitionRead(BaseModel):
    key: str
    label: str
    group: str
    supports_create: bool
    supports_update: bool
    admin_only: bool


class SearchHistoryEntry(BaseModel):
    query: str = Field(min_length=2, max_length=120)
    resultCount: Optional[int] = Field(default=None, ge=0)
    pinned: bool = False
    lastUsedAt: int = Field(ge=0)


class UserUiPreferences(BaseModel):
    pinned_menus: Optional[list[str]] = None
    theme: Optional[str] = None
    search_history: Optional[dict[str, list[SearchHistoryEntry]]] = None


class UserUiPreferencesUpdate(BaseModel):
    pinned_menus: Optional[list[str]] = Field(default=None, max_length=30)
    theme: Optional[str] = Field(default=None, max_length=16)
    search_history: Optional[dict[str, list[SearchHistoryEntry]]] = None


class UserRead(BaseModel):
    id: int
    username: str
    email: Optional[str] = None
    full_name: str
    role: str
    approval_status: str = "APPROVED"
    is_active: bool
    created_at: datetime
    permissions: dict[str, MenuPermissionFlags] = Field(default_factory=dict)
    ui_preferences: UserUiPreferences = Field(default_factory=UserUiPreferences)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead


class GoogleLoginRequest(BaseModel):
    id_token: str = Field(min_length=10, max_length=4096)


class GoogleDevTestLoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=150)
    full_name: Optional[str] = Field(default=None, max_length=120)


class UserApproveRequest(BaseModel):
    role: str = Field(default="staff", max_length=20)
    permissions: Optional[dict[str, MenuPermissionFlags]] = None


class UserPermissionsUpdate(BaseModel):
    permissions: dict[str, MenuPermissionFlags]


class GoogleAuthConfigResponse(BaseModel):
    enabled: bool
    client_id: Optional[str] = None
    dev_test_enabled: bool


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    email: Optional[str] = Field(default=None, max_length=150)
    password: str = Field(min_length=4, max_length=128)
    full_name: str = Field(min_length=1, max_length=120)
    role: str = Field(default="staff", max_length=20)
    is_active: bool = True
    permissions: Optional[dict[str, MenuPermissionFlags]] = None


class UserUpdate(BaseModel):
    email: Optional[str] = Field(default=None, max_length=150)
    full_name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    role: Optional[str] = Field(default=None, max_length=20)
    is_active: Optional[bool] = None
    password: Optional[str] = Field(default=None, max_length=128)
    permissions: Optional[dict[str, MenuPermissionFlags]] = None


# --- Warehouses & Locations ---
class WarehouseCreate(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=120)
    address: Optional[str] = Field(default=None, max_length=255)
    is_active: bool = True


class WarehouseUpdate(BaseModel):
    code: Optional[str] = Field(default=None, min_length=1, max_length=32)
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    address: Optional[str] = Field(default=None, max_length=255)
    is_active: Optional[bool] = None


class WarehouseRead(BaseModel):
    id: int
    code: str
    name: str
    address: Optional[str]
    is_active: bool
    location_count: int = 0
    total_units: float = 0.0


class LocationCreate(BaseModel):
    warehouse_id: int
    zone: str = Field(min_length=1, max_length=64)
    bin_code: str = Field(min_length=1, max_length=64)
    description: Optional[str] = Field(default=None, max_length=200)
    is_active: bool = True


class LocationUpdate(BaseModel):
    zone: Optional[str] = Field(default=None, min_length=1, max_length=64)
    bin_code: Optional[str] = Field(default=None, min_length=1, max_length=64)
    description: Optional[str] = Field(default=None, max_length=200)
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
    total_units: float = 0.0


# --- Suppliers & Categories ---
class SupplierCreate(BaseModel):
    code: Optional[str] = Field(default=None, max_length=32)
    legacy_code: Optional[str] = Field(default=None, max_length=64)
    name: str = Field(min_length=1, max_length=150)
    contact_name: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=50)
    email: Optional[str] = Field(default=None, max_length=120)
    address: Optional[str] = Field(default=None, max_length=255)
    is_active: bool = True


class SupplierUpdate(BaseModel):
    code: Optional[str] = Field(default=None, min_length=1, max_length=32)
    legacy_code: Optional[str] = Field(default=None, max_length=64)
    name: Optional[str] = Field(default=None, min_length=1, max_length=150)
    contact_name: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=50)
    email: Optional[str] = Field(default=None, max_length=120)
    address: Optional[str] = Field(default=None, max_length=255)
    is_active: Optional[bool] = None


class SupplierRead(BaseModel):
    id: int
    code: str
    legacy_code: Optional[str] = None
    name: str
    contact_name: Optional[str]
    phone: Optional[str]
    email: Optional[str]
    address: Optional[str]
    is_active: bool
    product_count: int = 0
    inbound_count: int = 0


class NextSupplierCodeRead(BaseModel):
    prefix: str
    next_seq: int
    code: str


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=255)


class CategoryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=255)


class CategoryRead(BaseModel):
    id: int
    name: str
    description: Optional[str]
    product_count: int = 0


# --- Clients / Brands ---
class ClientCreate(BaseModel):
    code: Optional[str] = Field(default=None, max_length=32)
    name: str = Field(min_length=1, max_length=150)
    contact_name: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=50)
    channels: Optional[str] = Field(default=None, max_length=120)
    note: Optional[str] = Field(default=None, max_length=500)
    is_active: bool = True


class ClientUpdate(BaseModel):
    code: Optional[str] = Field(default=None, min_length=1, max_length=32)
    name: Optional[str] = Field(default=None, min_length=1, max_length=150)
    contact_name: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=50)
    channels: Optional[str] = Field(default=None, max_length=120)
    note: Optional[str] = Field(default=None, max_length=500)
    is_active: Optional[bool] = None


class ClientRead(BaseModel):
    id: int
    code: str
    name: str
    contact_name: Optional[str]
    phone: Optional[str]
    channels: Optional[str]
    note: Optional[str]
    is_active: bool
    product_count: int = 0
    fg_units: float = 0.0
    active_order_count: int = 0
    created_at: datetime


class NextClientCodeRead(BaseModel):
    prefix: str
    next_seq: int
    code: str


# --- Products ---
class ProductCreate(BaseModel):
    sku: Optional[str] = Field(default=None, max_length=64)
    alt_codes: Optional[str] = Field(default=None, max_length=255)
    barcode: Optional[str] = Field(default=None, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    nickname: Optional[str] = Field(default=None, max_length=150)
    thai_name: Optional[str] = Field(default=None, max_length=200)
    category_id: Optional[int] = None
    default_supplier_id: Optional[int] = None
    client_id: Optional[int] = None
    item_type: str = Field(default="FG", max_length=10)
    product_status: str = Field(default="ACTIVE", max_length=20)
    sales_channel: Optional[str] = Field(default=None, max_length=80)
    pack_size_label: Optional[str] = Field(default=None, max_length=64)
    units_per_box: Optional[int] = Field(default=None, ge=1, le=100_000)
    boxes_per_carton: Optional[int] = Field(default=None, ge=1, le=100_000)
    box_unit_name: str = Field(default="กล่อง", min_length=1, max_length=32)
    carton_unit_name: str = Field(default="ลัง", min_length=1, max_length=32)
    cartons_per_pallet: Optional[int] = Field(default=None, ge=1, le=100_000)
    pallet_ti: Optional[int] = Field(default=None, ge=1, le=10_000)
    pallet_hi: Optional[int] = Field(default=None, ge=1, le=1_000)
    pallet_unit_name: str = Field(default="เลท", min_length=1, max_length=32)
    image_url: Optional[str] = Field(default=None, max_length=255)
    unit: str = Field(default="ชิ้น", min_length=1, max_length=32)
    qty_decimals: Optional[int] = Field(default=None, ge=0, le=4)
    cost_price: float = Field(default=0.0, ge=0.0, le=100_000_000.0)
    selling_price: float = Field(default=0.0, ge=0.0, le=100_000_000.0)
    min_stock_level: int = Field(default=0, ge=0, le=1_000_000)
    track_lot_expiry: bool = False
    is_active: bool = True


class ProductUpdate(BaseModel):
    sku: Optional[str] = Field(default=None, min_length=1, max_length=64)
    alt_codes: Optional[str] = Field(default=None, max_length=255)
    barcode: Optional[str] = Field(default=None, max_length=100)
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    nickname: Optional[str] = Field(default=None, max_length=150)
    thai_name: Optional[str] = Field(default=None, max_length=200)
    category_id: Optional[int] = None
    default_supplier_id: Optional[int] = None
    client_id: Optional[int] = None
    item_type: Optional[str] = Field(default=None, max_length=10)
    product_status: Optional[str] = Field(default=None, max_length=20)
    sales_channel: Optional[str] = Field(default=None, max_length=80)
    pack_size_label: Optional[str] = Field(default=None, max_length=64)
    units_per_box: Optional[int] = Field(default=None, ge=1, le=100_000)
    boxes_per_carton: Optional[int] = Field(default=None, ge=1, le=100_000)
    box_unit_name: Optional[str] = Field(default=None, min_length=1, max_length=32)
    carton_unit_name: Optional[str] = Field(default=None, min_length=1, max_length=32)
    cartons_per_pallet: Optional[int] = Field(default=None, ge=1, le=100_000)
    pallet_ti: Optional[int] = Field(default=None, ge=1, le=10_000)
    pallet_hi: Optional[int] = Field(default=None, ge=1, le=1_000)
    pallet_unit_name: Optional[str] = Field(default=None, min_length=1, max_length=32)
    image_url: Optional[str] = Field(default=None, max_length=255)
    unit: Optional[str] = Field(default=None, min_length=1, max_length=32)
    qty_decimals: Optional[int] = Field(default=None, ge=0, le=4)
    cost_price: Optional[float] = Field(default=None, ge=0.0, le=100_000_000.0)
    selling_price: Optional[float] = Field(default=None, ge=0.0, le=100_000_000.0)
    min_stock_level: Optional[int] = Field(default=None, ge=0, le=1_000_000)
    track_lot_expiry: Optional[bool] = None
    is_active: Optional[bool] = None


class ProductRead(BaseModel):
    id: int
    sku: str
    source_product_id: Optional[int] = None
    alt_codes: Optional[str] = None
    barcode: Optional[str]
    name: str
    nickname: Optional[str] = None
    thai_name: Optional[str] = None
    category_id: Optional[int]
    category_name: Optional[str] = None
    default_supplier_id: Optional[int]
    supplier_name: Optional[str] = None
    client_id: Optional[int] = None
    client_code: Optional[str] = None
    client_name: Optional[str] = None
    item_type: str = "FG"
    product_status: str = "ACTIVE"
    sales_channel: Optional[str] = None
    pack_size_label: Optional[str] = None
    units_per_box: Optional[int] = None
    boxes_per_carton: Optional[int] = None
    box_unit_name: str = "กล่อง"
    carton_unit_name: str = "ลัง"
    cartons_per_pallet: Optional[int] = None
    pallet_ti: Optional[int] = None
    pallet_hi: Optional[int] = None
    pallet_unit_name: str = "เลท"
    image_url: Optional[str] = None
    thumb_url: Optional[str] = None
    image_count: int = 0
    unit: str
    qty_decimals: Optional[int] = None
    effective_qty_decimals: int = 0
    cost_price: float
    selling_price: float
    min_stock_level: int
    track_lot_expiry: bool
    is_active: bool
    total_stock: float = 0.0
    is_low_stock: bool = False
    component_count: int = 0
    linked_from_skus: list[str] = Field(default_factory=list)
    component_type_counts: dict[str, int] = Field(default_factory=dict)
    used_in_fg_skus: list[str] = Field(default_factory=list)
    active_lot_count: int = 0


class NextSkuRead(BaseModel):
    item_type: str
    prefix: str
    next_seq: int
    sku: str


class ProductTreeChildRead(BaseModel):
    link_id: int
    fg_product_id: int
    qty_per_fg: float
    note: Optional[str] = None
    product: ProductRead


class ProductImageRead(BaseModel):
    id: int
    product_id: int
    url: str
    thumb_url: str
    tag: str
    caption: Optional[str] = None
    is_primary: bool
    sort_order: int
    file_size: int
    width: int
    height: int
    uploaded_by: Optional[int] = None
    created_at: datetime


class ProductImageUpdate(BaseModel):
    tag: Optional[str] = Field(default=None, max_length=32)
    caption: Optional[str] = Field(default=None, max_length=120)
    is_primary: Optional[bool] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=999)


class LotImageRead(BaseModel):
    id: int
    product_id: int
    lot_number: str
    url: str
    thumb_url: str
    tag: str
    caption: Optional[str] = None
    file_size: int
    width: int
    height: int
    uploaded_by: Optional[int] = None
    created_at: datetime


class LotQueueItemRead(BaseModel):
    balance_id: int
    product_id: int
    location_id: int
    warehouse_id: int
    warehouse_code: str
    warehouse_name: str
    zone: str
    bin_code: str
    lot_number: str
    mfg_date: Optional[date] = None
    expiry_date: Optional[date] = None
    received_at: Optional[datetime] = None
    updated_at: datetime
    quantity: float
    days_until_expiry: Optional[int] = None
    expiry_status: str  # NORMAL | NEAR_EXPIRY | EXPIRED | NO_EXPIRY
    queue_rank: Optional[int] = None
    is_pickable: bool = True
    images: list[LotImageRead] = Field(default_factory=list)


# --- Stock Balances & Transactions ---
class StockBalanceRead(BaseModel):
    id: int
    product_id: int
    sku: str
    barcode: Optional[str]
    product_name: str
    product_nickname: Optional[str] = None
    product_thai_name: Optional[str] = None
    category_name: Optional[str]
    client_id: Optional[int] = None
    client_name: Optional[str] = None
    item_type: str = "FG"
    units_per_box: Optional[int] = None
    boxes_per_carton: Optional[int] = None
    box_unit_name: str = "กล่อง"
    carton_unit_name: str = "ลัง"
    cartons_per_pallet: Optional[int] = None
    pallet_ti: Optional[int] = None
    pallet_hi: Optional[int] = None
    pallet_unit_name: str = "เลท"
    image_url: Optional[str] = None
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
    mfg_date: Optional[date] = None
    expiry_date: Optional[date]
    received_at: Optional[datetime] = None
    quantity: float
    days_until_expiry: Optional[int]
    expiry_status: str  # NORMAL | NEAR_EXPIRY | EXPIRED | NO_EXPIRY
    updated_at: datetime


class StockOperationItemInput(BaseModel):
    product_id: int
    from_location_id: Optional[int] = None
    to_location_id: Optional[int] = None
    lot_number: Optional[str] = Field(default="-", max_length=80)
    mfg_date: Optional[date] = None
    expiry_date: Optional[date] = None
    quantity: float = Field(default=0.0, ge=-100_000_000.0, le=100_000_000.0)
    counted_quantity: Optional[float] = Field(default=None, ge=0.0, le=100_000_000.0)
    unit_cost: Optional[float] = Field(default=None, ge=0.0, le=100_000_000.0)
    input_qty: Optional[float] = Field(default=None, ge=0.0, le=100_000_000.0)
    input_unit: Optional[str] = Field(default=None, max_length=32)
    units_per_input: Optional[float] = Field(default=None, gt=0.0, le=100_000_000.0)
    calc_note: Optional[str] = Field(default=None, max_length=200)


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
    mfg_date: Optional[date] = None
    expiry_date: Optional[date]
    received_at: Optional[datetime] = None
    quantity: float
    unit_cost: float
    input_qty: Optional[float] = None
    input_unit: Optional[str] = None
    units_per_input: Optional[float] = None
    calc_note: Optional[str] = None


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
    available_qty: float
    suggested_qty: float


# --- Production Orders & Milestones ---
class ProductionMilestoneCreate(BaseModel):
    title: str = Field(min_length=1, max_length=150)
    stage: Optional[str] = Field(default=None, max_length=30)
    milestone_date: Optional[date] = None
    qty: Optional[int] = Field(default=None, ge=0, le=100_000_000)
    note: Optional[str] = Field(default=None, max_length=300)


class ProductionMilestoneRead(BaseModel):
    id: int
    order_id: int
    title: str
    stage: Optional[str]
    milestone_date: Optional[date]
    qty: Optional[int]
    note: Optional[str]
    created_by: int
    created_by_name: str
    created_at: datetime


class ProductionOrderCreate(BaseModel):
    order_no: Optional[str] = Field(default=None, max_length=40)
    client_id: int
    product_id: int
    po_reference: Optional[str] = Field(default=None, max_length=80)
    sales_channel: Optional[str] = Field(default=None, max_length=80)
    target_qty: int = Field(gt=0, le=100_000_000)
    delivered_qty: int = Field(default=0, ge=0, le=100_000_000)
    stage: str = Field(default="BACKLOG", max_length=30)
    priority: str = Field(default="NORMAL", max_length=20)
    packaging_spec: Optional[str] = Field(default=None, max_length=200)
    subcontractor: Optional[str] = Field(default=None, max_length=120)
    rm_ready_date: Optional[date] = None
    pm_ready_date: Optional[date] = None
    planned_start_date: Optional[date] = None
    due_date: Optional[date] = None
    over_receive_pct: float = Field(default=10.0, ge=0.0, le=100.0)
    note: Optional[str] = Field(default=None, max_length=500)


class ProductionOrderUpdate(BaseModel):
    client_id: Optional[int] = None
    product_id: Optional[int] = None
    po_reference: Optional[str] = Field(default=None, max_length=80)
    sales_channel: Optional[str] = Field(default=None, max_length=80)
    target_qty: Optional[int] = Field(default=None, gt=0, le=100_000_000)
    delivered_qty: Optional[int] = Field(default=None, ge=0, le=100_000_000)
    stage: Optional[str] = Field(default=None, max_length=30)
    priority: Optional[str] = Field(default=None, max_length=20)
    packaging_spec: Optional[str] = Field(default=None, max_length=200)
    subcontractor: Optional[str] = Field(default=None, max_length=120)
    rm_ready_date: Optional[date] = None
    pm_ready_date: Optional[date] = None
    planned_start_date: Optional[date] = None
    due_date: Optional[date] = None
    over_receive_pct: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    note: Optional[str] = Field(default=None, max_length=500)


class ProductionOrderRead(BaseModel):
    id: int
    order_no: str
    client_id: int
    is_dummy_client: bool = False
    client_code: str
    client_name: str
    product_id: int
    product_sku: str
    product_name: str
    product_unit: str
    product_image_url: Optional[str] = None
    units_per_box: Optional[int] = None
    boxes_per_carton: Optional[int] = None
    po_reference: Optional[str]
    is_dummy_po: bool = False
    dummy_po_reference: Optional[str] = None
    sales_channel: Optional[str]
    target_qty: int
    delivered_qty: int
    remaining_qty: int
    stage: str
    priority: str
    packaging_spec: Optional[str]
    subcontractor: Optional[str]
    rm_ready_date: Optional[date]
    pm_ready_date: Optional[date]
    planned_start_date: Optional[date] = None
    due_date: Optional[date]
    over_receive_pct: float = 10.0
    note: Optional[str]
    created_by: int
    created_by_name: str
    created_at: datetime
    updated_at: datetime
    milestones: list[ProductionMilestoneRead] = []


# --- Production Plans (RM / PK / FG MRP) ---
class ProductionPlanMaterialInput(BaseModel):
    material_product_id: int
    qty_per_fg: float = Field(gt=0.0, le=1_000_000.0)
    waste_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    note: Optional[str] = Field(default=None, max_length=200)


class ProductionPlanMaterialRead(BaseModel):
    id: Optional[int] = None
    material_product_id: int
    sku: str
    name: str
    item_type: str
    unit: str
    qty_decimals: Optional[int] = None
    effective_qty_decimals: int = 0
    qty_per_fg: float
    waste_pct: float
    required_qty: float
    on_hand_qty: float = 0.0
    incoming_po_qty: float = 0.0
    shortage_qty: float = 0.0
    net_shortage_qty: float = 0.0
    status: str = "READY"  # READY | INCOMING | SHORT
    note: Optional[str] = None


class ProductionPlanCreate(BaseModel):
    order_no: Optional[str] = Field(default=None, max_length=40)
    client_id: Optional[int] = None
    is_dummy_client: bool = False
    product_id: int
    po_reference: Optional[str] = Field(default=None, max_length=80)
    is_dummy_po: bool = False
    sales_channel: Optional[str] = Field(default=None, max_length=80)
    target_qty: int = Field(gt=0, le=100_000_000)
    priority: str = Field(default="NORMAL", max_length=20)
    planned_start_date: Optional[date] = None
    due_date: Optional[date] = None
    over_receive_pct: float = Field(default=10.0, ge=0.0, le=100.0)
    note: Optional[str] = Field(default=None, max_length=500)
    materials: list[ProductionPlanMaterialInput] = Field(default_factory=list, max_length=200)


class ProductionPlanReplaceClientRequest(BaseModel):
    client_id: int
    reason: Optional[str] = Field(default=None, max_length=300)


class NextDummyPoRead(BaseModel):
    prefix: str
    dummy_po: str


class ProductionPlanReplacePoRequest(BaseModel):
    real_po_reference: str = Field(min_length=1, max_length=80)
    reason: Optional[str] = Field(default=None, max_length=300)


class ProductionPlanProgressCreate(BaseModel):
    stage: Optional[str] = Field(default=None, max_length=30)
    title: str = Field(min_length=1, max_length=150)
    milestone_date: Optional[date] = None
    qty: Optional[int] = Field(default=None, ge=0, le=100_000_000)
    note: Optional[str] = Field(default=None, max_length=300)


class ProductionPlanMaterialsUpdate(BaseModel):
    target_qty: Optional[int] = Field(default=None, gt=0, le=100_000_000)
    planned_start_date: Optional[date] = None
    due_date: Optional[date] = None
    priority: Optional[str] = Field(default=None, max_length=20)
    over_receive_pct: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    po_reference: Optional[str] = Field(default=None, max_length=80)
    note: Optional[str] = Field(default=None, max_length=500)
    materials: list[ProductionPlanMaterialInput] = Field(default_factory=list, max_length=200)


class ProductionPlanRead(BaseModel):
    id: int
    order_no: str
    client_id: int
    is_dummy_client: bool = False
    client_code: str
    client_name: str
    product_id: int
    product_sku: str
    product_name: str
    product_unit: str
    product_image_url: Optional[str] = None
    po_reference: Optional[str] = None
    is_dummy_po: bool = False
    dummy_po_reference: Optional[str] = None
    sales_channel: Optional[str] = None
    target_qty: int
    delivered_qty: int
    fg_received_qty: float = 0.0
    fg_remaining_qty: float = 0.0
    over_received_qty: float = 0.0
    over_received_pct: float = 0.0
    over_receive_pct: float = 10.0
    stage: str
    progress_pct: int = 0
    priority: str
    planned_start_date: Optional[date] = None
    due_date: Optional[date] = None
    note: Optional[str] = None
    has_materials: bool = False
    is_bom_fallback: bool = False
    rm_ready: bool = True
    pk_ready: bool = True
    readiness_status: str = "NO_BOM"  # READY | INCOMING | SHORT | NO_BOM
    rm_total_count: int = 0
    rm_ready_count: int = 0
    pk_total_count: int = 0
    pk_ready_count: int = 0
    shortage_count: int = 0
    linked_fg_order_count: int = 0
    linked_po_count: int = 0
    materials: list[ProductionPlanMaterialRead] = []
    milestones: list[ProductionMilestoneRead] = []
    created_by: int
    created_by_name: str
    created_at: datetime
    updated_at: datetime


class DashboardSummary(BaseModel):
    total_products: int
    total_units_in_stock: float
    total_inventory_value: float
    low_stock_count: int
    near_expiry_count: int
    expired_count: int
    warehouse_count: int
    client_count: int = 0
    active_orders_count: int = 0
    urgent_backlog_count: int = 0
    fg_units: float = 0.0
    rm_units: float = 0.0
    pkg_units: float = 0.0
    low_stock_items: list[ProductRead]
    near_expiry_items: list[StockBalanceRead]
    recent_transactions: list[StockTransactionRead]
    urgent_orders: list[ProductionOrderRead] = []


# --- Product Components (FG <-> PKG/RM/BULK/SEMI) & Packaging Config ---
class ProductComponentCreate(BaseModel):
    component_product_id: int
    qty_per_fg: float = Field(default=1.0, gt=0.0, le=1_000_000.0)
    note: Optional[str] = Field(default=None, max_length=200)


class ProductComponentBatchCreate(BaseModel):
    items: list[ProductComponentCreate] = Field(min_length=1, max_length=100)


class ProductComponentUpdate(BaseModel):
    qty_per_fg: Optional[float] = Field(default=None, gt=0.0, le=1_000_000.0)
    note: Optional[str] = Field(default=None, max_length=200)


class ProductComponentRead(BaseModel):
    id: int
    fg_product_id: int
    component_product_id: int
    component_sku: str
    component_name: str
    component_nickname: Optional[str] = None
    component_item_type: str
    component_unit: str
    component_total_stock: float = 0.0
    component_units_per_box: Optional[int] = None
    component_box_unit_name: str = "กล่อง"
    component_boxes_per_carton: Optional[int] = None
    component_carton_unit_name: str = "ลัง"
    component_cartons_per_pallet: Optional[int] = None
    component_pallet_ti: Optional[int] = None
    component_pallet_hi: Optional[int] = None
    component_pallet_unit_name: str = "เลท"
    qty_per_fg: float
    note: Optional[str] = None
    updated_at: datetime


class ProductPackagingUpdate(BaseModel):
    box_unit_name: Optional[str] = Field(default=None, min_length=1, max_length=32)
    units_per_box: Optional[int] = Field(default=None, ge=1, le=100_000)
    carton_unit_name: Optional[str] = Field(default=None, min_length=1, max_length=32)
    boxes_per_carton: Optional[int] = Field(default=None, ge=1, le=100_000)
    cartons_per_pallet: Optional[int] = Field(default=None, ge=1, le=100_000)
    pallet_ti: Optional[int] = Field(default=None, ge=1, le=10_000)
    pallet_hi: Optional[int] = Field(default=None, ge=1, le=1_000)
    pallet_unit_name: Optional[str] = Field(default=None, min_length=1, max_length=32)


# --- 2-Stage Inbound Receiving Orders ---
class InboundOrderLineCreate(BaseModel):
    product_id: int
    ordered_qty: float = Field(gt=0, le=100_000_000)
    unit_price: float = Field(default=0.0, ge=0, le=100_000_000)
    supplier_product_code: Optional[str] = Field(default=None, max_length=80)
    ana_no: Optional[str] = Field(default=None, max_length=80)
    production_lot_no: Optional[str] = Field(default=None, max_length=80)
    calc_note: Optional[str] = Field(default=None, max_length=200)


class InboundOrderCreate(BaseModel):
    request_id: Optional[str] = Field(default=None, min_length=8, max_length=80)
    receive_type: str = Field(max_length=12)  # RM | PKG | SEMI | FG
    source_mode: str = Field(max_length=20)  # EXISTING_PO | NEW_PO | PRODUCTION
    warehouse_id: int
    supplier_id: Optional[int] = None
    production_order_id: Optional[int] = None
    reference_no: Optional[str] = Field(default=None, max_length=80)
    supplier_doc_no: Optional[str] = Field(default=None, max_length=80)
    document_date: date
    vat_percent: float = Field(default=0.0, ge=0, le=100)
    formula_code: Optional[str] = Field(default=None, max_length=80)
    formula_name: Optional[str] = Field(default=None, max_length=160)
    production_sender: Optional[str] = Field(default=None, max_length=120)
    remark: Optional[str] = Field(default=None, max_length=500)
    lines: list[InboundOrderLineCreate] = Field(min_length=1, max_length=200)


class InboundReceiveConfirm(BaseModel):
    request_id: str = Field(min_length=8, max_length=80)
    line_id: int
    location_id: int
    quantity: float = Field(gt=0, le=100_000_000)
    lot_number: Optional[str] = Field(default=None, max_length=80)
    mfg_date: Optional[date] = None
    expiry_date: Optional[date] = None
    note: Optional[str] = Field(default=None, max_length=300)
    receive_channel: str = Field(default="DESKTOP", max_length=16)


class InboundCancelRequest(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=255)


class InboundOrderLineRead(BaseModel):
    id: int
    inbound_order_id: int
    product_id: int
    sku: str
    product_name: str
    product_nickname: Optional[str] = None
    item_type: str
    unit: str
    qty_decimals: Optional[int] = None
    effective_qty_decimals: int = 0
    barcode: Optional[str] = None
    track_lot_expiry: bool = False
    units_per_box: Optional[int] = None
    boxes_per_carton: Optional[int] = None
    box_unit_name: str = "กล่อง"
    carton_unit_name: str = "ลัง"
    cartons_per_pallet: Optional[int] = None
    pallet_ti: Optional[int] = None
    pallet_hi: Optional[int] = None
    pallet_unit_name: str = "เลท"
    supplier_product_code: Optional[str] = None
    ordered_qty: float
    received_qty: float
    remaining_qty: float
    over_qty: float = 0.0
    unit_price: float
    line_total: float
    ana_no: Optional[str] = None
    production_lot_no: Optional[str] = None
    calc_note: Optional[str] = None


class InboundReceiptRead(BaseModel):
    id: int
    inbound_order_id: int
    line_id: int
    request_id: str
    stock_transaction_id: int
    doc_no: str
    product_id: int
    sku: str
    product_name: str
    unit: str
    location_id: int
    warehouse_code: str
    zone: str
    bin_code: str
    quantity: float
    lot_number: str
    mfg_date: Optional[date] = None
    expiry_date: Optional[date] = None
    receive_channel: str = "DESKTOP"
    received_by: int
    received_by_name: str
    received_at: datetime


class InboundStagingLocationRead(BaseModel):
    id: int
    warehouse_id: int
    zone: str
    bin_code: str
    description: Optional[str] = None


class InboundOrderListItem(BaseModel):
    id: int
    receive_no: str
    receive_type: str
    source_mode: str
    warehouse_id: int
    warehouse_code: str
    warehouse_name: str
    supplier_id: Optional[int] = None
    supplier_name: str
    production_order_id: Optional[int] = None
    job_no: Optional[str] = None
    job_client_name: Optional[str] = None
    reference_no: str
    supplier_doc_no: Optional[str] = None
    document_date: date
    vat_percent: float
    subtotal: float
    vat_amount: float
    grand_total: float
    total_lines: int
    total_ordered_qty: float
    total_received_qty: float
    status: str
    is_closed: bool = False
    over_receive_pct: float = 10.0
    is_cancelled: bool
    can_cancel: bool
    cancel_block_reason: Optional[str] = None
    created_by: int
    created_by_name: str
    created_at: datetime
    updated_at: datetime


class InboundOrderListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    counts: dict[str, int]
    tab_counts: dict[str, int]
    data: list[InboundOrderListItem]


class InboundOrderDetailRead(BaseModel):
    id: int
    receive_no: str
    receive_type: str
    source_mode: str
    warehouse_id: int
    warehouse_code: str
    warehouse_name: str
    supplier_id: Optional[int] = None
    supplier_name: str
    production_order_id: Optional[int] = None
    job_no: Optional[str] = None
    job_client_name: Optional[str] = None
    reference_no: str
    supplier_doc_no: Optional[str] = None
    document_date: date
    vat_percent: float
    subtotal: float
    vat_amount: float
    grand_total: float
    formula_code: Optional[str] = None
    formula_name: Optional[str] = None
    production_sender: Optional[str] = None
    remark: Optional[str] = None
    status: str
    is_closed: bool = False
    over_receive_pct: float = 10.0
    is_cancelled: bool
    can_cancel: bool
    cancel_block_reason: Optional[str] = None
    cancel_reason: Optional[str] = None
    cancelled_at: Optional[datetime] = None
    created_by: int
    created_by_name: str
    created_at: datetime
    updated_at: datetime
    lines: list[InboundOrderLineRead]
    receipts: list[InboundReceiptRead]
    staging_locations: list[InboundStagingLocationRead]


class InboundScanResolveRequest(BaseModel):
    raw_code: str = Field(min_length=1, max_length=512)
    order_id: Optional[int] = None
    warehouse_id: Optional[int] = None
    receive_type: Optional[str] = Field(default=None, max_length=12)


class InboundJobOptionRead(BaseModel):
    id: int
    order_no: str
    po_reference: Optional[str] = None
    client_name: str
    product_id: int
    product_sku: str
    product_name: str
    target_qty: int
    delivered_qty: int
    stage: str
    priority: str


class InboundScanResolveRead(BaseModel):
    match_type: str  # ORDER | LOCATION | PRODUCT | JOB | NOT_FOUND
    normalized_code: str
    order_id: Optional[int] = None
    receive_no: Optional[str] = None
    receive_type: Optional[str] = None
    order_status: Optional[str] = None
    production_order_id: Optional[int] = None
    job_no: Optional[str] = None
    location_id: Optional[int] = None
    bin_code: Optional[str] = None
    zone: Optional[str] = None
    warehouse_id: Optional[int] = None
    product: Optional[ProductRead] = None
    matched_line_id: Optional[int] = None
    remaining_qty: Optional[float] = None
    category_mismatch: bool = False
    message: str
