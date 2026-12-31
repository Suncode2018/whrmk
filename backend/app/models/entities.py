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
    email: Optional[str] = Field(default=None, index=True, unique=True, max_length=150)
    google_sub: Optional[str] = Field(default=None, index=True, unique=True, max_length=128)
    password_hash: str
    full_name: str = Field(max_length=120)
    role: str = Field(default="staff", max_length=20)  # "admin" | "staff"
    approval_status: str = Field(
        default="APPROVED", max_length=20, index=True
    )  # "APPROVED" | "PENDING" | "REJECTED"
    is_active: bool = Field(default=True)
    token_version: int = Field(default=1)
    ui_preferences: Optional[str] = Field(default=None)
    created_at: datetime = Field(default_factory=utc_now)


class UserMenuPermission(SQLModel, table=True):
    __tablename__ = "user_menu_permissions"
    __table_args__ = (
        UniqueConstraint("user_id", "menu_key", name="uq_user_menu"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="users.id", index=True)
    menu_key: str = Field(max_length=32, index=True)
    can_read: bool = Field(default=False)
    can_create: bool = Field(default=False)
    can_update: bool = Field(default=False)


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
    legacy_code: Optional[str] = Field(default=None, index=True, max_length=64)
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


class Client(SQLModel, table=True):
    __tablename__ = "clients"

    id: Optional[int] = Field(default=None, primary_key=True)
    code: str = Field(index=True, unique=True, max_length=32)
    name: str = Field(index=True, max_length=150)
    contact_name: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=50)
    channels: Optional[str] = Field(default=None, max_length=120)
    note: Optional[str] = Field(default=None, max_length=500)
    is_active: bool = Field(default=True)
    created_at: datetime = Field(default_factory=utc_now)


class Product(SQLModel, table=True):
    __tablename__ = "products"

    id: Optional[int] = Field(default=None, primary_key=True)
    sku: str = Field(index=True, unique=True, max_length=64)
    source_product_id: Optional[int] = Field(default=None, index=True)
    alt_codes: Optional[str] = Field(default=None, index=True, max_length=255)
    barcode: Optional[str] = Field(default=None, index=True, unique=True, max_length=100)
    name: str = Field(index=True, max_length=200)
    nickname: Optional[str] = Field(default=None, index=True, max_length=150)
    thai_name: Optional[str] = Field(default=None, index=True, max_length=200)
    category_id: Optional[int] = Field(default=None, foreign_key="categories.id", index=True)
    default_supplier_id: Optional[int] = Field(
        default=None, foreign_key="suppliers.id", index=True
    )
    client_id: Optional[int] = Field(default=None, foreign_key="clients.id", index=True)
    item_type: str = Field(default="FG", index=True, max_length=10)  # RM | PKG | FG | SEMI | BULK
    product_status: str = Field(
        default="ACTIVE", index=True, max_length=20
    )  # ACTIVE | DRAFT | INACTIVE
    sales_channel: Optional[str] = Field(default=None, max_length=80)
    pack_size_label: Optional[str] = Field(default=None, max_length=64)
    units_per_box: Optional[int] = Field(default=None)
    boxes_per_carton: Optional[int] = Field(default=None)
    box_unit_name: str = Field(default="กล่อง", max_length=32)
    carton_unit_name: str = Field(default="ลัง", max_length=32)
    cartons_per_pallet: Optional[int] = Field(default=None)
    pallet_ti: Optional[int] = Field(default=None)
    pallet_hi: Optional[int] = Field(default=None)
    pallet_unit_name: str = Field(default="เลท", max_length=32)
    image_url: Optional[str] = Field(default=None, max_length=255)
    unit: str = Field(default="ชิ้น", max_length=32)
    qty_decimals: Optional[int] = Field(default=None)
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
    mfg_date: Optional[date] = Field(default=None, index=True)
    expiry_date: Optional[date] = Field(default=None, index=True)
    received_at: Optional[datetime] = Field(default=None)
    quantity: float = Field(default=0.0)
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
    quantity: float = Field(default=0.0)
    unit_cost: float = Field(default=0.0)
    input_qty: Optional[float] = Field(default=None)
    input_unit: Optional[str] = Field(default=None, max_length=32)
    units_per_input: Optional[float] = Field(default=None)
    calc_note: Optional[str] = Field(default=None, max_length=200)


class ProductionOrder(SQLModel, table=True):
    __tablename__ = "production_orders"

    id: Optional[int] = Field(default=None, primary_key=True)
    order_no: str = Field(index=True, unique=True, max_length=40)
    client_id: int = Field(foreign_key="clients.id", index=True)
    is_dummy_client: bool = Field(default=False, index=True)
    product_id: int = Field(foreign_key="products.id", index=True)
    po_reference: Optional[str] = Field(default=None, max_length=80)
    is_dummy_po: bool = Field(default=False, index=True)
    dummy_po_reference: Optional[str] = Field(default=None, max_length=80)
    sales_channel: Optional[str] = Field(default=None, max_length=80)
    target_qty: int = Field(default=0)
    delivered_qty: int = Field(default=0)
    stage: str = Field(
        default="BACKLOG", index=True, max_length=30
    )  # BACKLOG | RM_WAIT | PM_WAIT | WEIGHING | MIXING | MICRO_QC | PACKING | READY_TO_SHIP | PARTIAL_SHIPPED | COMPLETED
    priority: str = Field(
        default="NORMAL", index=True, max_length=20
    )  # URGENT | HIGH | NORMAL
    packaging_spec: Optional[str] = Field(default=None, max_length=200)
    subcontractor: Optional[str] = Field(default=None, max_length=120)
    rm_ready_date: Optional[date] = Field(default=None)
    pm_ready_date: Optional[date] = Field(default=None)
    planned_start_date: Optional[date] = Field(default=None)
    due_date: Optional[date] = Field(default=None)
    over_receive_pct: float = Field(default=10.0)
    note: Optional[str] = Field(default=None, max_length=500)
    created_by: int = Field(foreign_key="users.id", index=True)
    created_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)


class ProductionMilestone(SQLModel, table=True):
    __tablename__ = "production_milestones"

    id: Optional[int] = Field(default=None, primary_key=True)
    order_id: int = Field(foreign_key="production_orders.id", index=True)
    title: str = Field(max_length=150)
    stage: Optional[str] = Field(default=None, max_length=30)
    milestone_date: Optional[date] = Field(default=None)
    qty: Optional[int] = Field(default=None)
    note: Optional[str] = Field(default=None, max_length=300)
    created_by: int = Field(foreign_key="users.id", index=True)
    created_at: datetime = Field(default_factory=utc_now)


class ProductComponent(SQLModel, table=True):
    __tablename__ = "product_components"
    __table_args__ = (
        UniqueConstraint(
            "fg_product_id",
            "component_product_id",
            name="uq_product_component",
        ),
        CheckConstraint(
            "fg_product_id <> component_product_id",
            name="ck_product_component_not_self",
        ),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    fg_product_id: int = Field(foreign_key="products.id", index=True)
    component_product_id: int = Field(foreign_key="products.id", index=True)
    qty_per_fg: float = Field(default=1.0)
    note: Optional[str] = Field(default=None, max_length=200)
    created_by: Optional[int] = Field(default=None, foreign_key="users.id")
    created_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)


class ProductionPlanMaterial(SQLModel, table=True):
    __tablename__ = "production_plan_materials"
    __table_args__ = (
        UniqueConstraint(
            "production_order_id",
            "material_product_id",
            name="uq_plan_material",
        ),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    production_order_id: int = Field(foreign_key="production_orders.id", index=True)
    material_product_id: int = Field(foreign_key="products.id", index=True)
    qty_per_fg: float = Field(default=1.0)
    waste_pct: float = Field(default=0.0)
    required_qty: float = Field(default=0.0)
    note: Optional[str] = Field(default=None, max_length=200)
    created_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)


class ProductImage(SQLModel, table=True):
    __tablename__ = "product_images"

    id: Optional[int] = Field(default=None, primary_key=True)
    product_id: int = Field(foreign_key="products.id", index=True)
    file_name: str = Field(max_length=120)
    thumb_name: str = Field(max_length=120)
    tag: str = Field(default="PRODUCT", max_length=32)  # PRODUCT | CARTON_LABEL | DETAIL
    caption: Optional[str] = Field(default=None, max_length=120)
    is_primary: bool = Field(default=False, index=True)
    sort_order: int = Field(default=0)
    file_size: int = Field(default=0)
    width: int = Field(default=0)
    height: int = Field(default=0)
    uploaded_by: Optional[int] = Field(default=None, foreign_key="users.id")
    created_at: datetime = Field(default_factory=utc_now)


class LotImage(SQLModel, table=True):
    __tablename__ = "lot_images"

    id: Optional[int] = Field(default=None, primary_key=True)
    product_id: int = Field(foreign_key="products.id", index=True)
    lot_number: str = Field(default="-", index=True, max_length=80)
    file_name: str = Field(max_length=120)
    thumb_name: str = Field(max_length=120)
    tag: str = Field(default="LOT_LABEL", max_length=32)  # LOT_LABEL | PALLET | COA
    caption: Optional[str] = Field(default=None, max_length=120)
    file_size: int = Field(default=0)
    width: int = Field(default=0)
    height: int = Field(default=0)
    uploaded_by: Optional[int] = Field(default=None, foreign_key="users.id")
    created_at: datetime = Field(default_factory=utc_now)


class InboundOrder(SQLModel, table=True):
    __tablename__ = "inbound_orders"

    id: Optional[int] = Field(default=None, primary_key=True)
    receive_no: str = Field(index=True, unique=True, max_length=40)
    request_id: Optional[str] = Field(default=None, index=True, unique=True, max_length=80)
    receive_type: str = Field(index=True, max_length=12)  # RM | PKG | SEMI | FG
    source_mode: str = Field(max_length=20)  # EXISTING_PO | NEW_PO | PRODUCTION
    warehouse_id: int = Field(foreign_key="warehouses.id", index=True)
    supplier_id: Optional[int] = Field(
        default=None, foreign_key="suppliers.id", index=True
    )
    production_order_id: Optional[int] = Field(
        default=None, foreign_key="production_orders.id", index=True
    )
    reference_no: str = Field(index=True, max_length=80)
    supplier_doc_no: Optional[str] = Field(default=None, index=True, max_length=80)
    document_date: date = Field(index=True)
    vat_percent: float = Field(default=0.0)
    formula_code: Optional[str] = Field(default=None, max_length=80)
    formula_name: Optional[str] = Field(default=None, max_length=160)
    production_sender: Optional[str] = Field(default=None, max_length=120)
    remark: Optional[str] = Field(default=None, max_length=500)
    status: str = Field(
        default="OPEN", index=True, max_length=20
    )  # OPEN | PARTIAL | COMPLETED | CANCELLED
    is_closed: bool = Field(default=False, index=True)
    is_cancelled: bool = Field(default=False, index=True)
    cancelled_by: Optional[int] = Field(default=None, foreign_key="users.id")
    cancelled_at: Optional[datetime] = Field(default=None)
    cancel_reason: Optional[str] = Field(default=None, max_length=255)
    created_by: int = Field(foreign_key="users.id")
    created_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)


class InboundOrderLine(SQLModel, table=True):
    __tablename__ = "inbound_order_lines"

    id: Optional[int] = Field(default=None, primary_key=True)
    inbound_order_id: int = Field(foreign_key="inbound_orders.id", index=True)
    product_id: int = Field(foreign_key="products.id", index=True)
    supplier_product_code: Optional[str] = Field(default=None, max_length=80)
    ordered_qty: float = Field(default=0.0)
    received_qty: float = Field(default=0.0)
    unit_price: float = Field(default=0.0)
    ana_no: Optional[str] = Field(default=None, max_length=80)
    production_lot_no: Optional[str] = Field(default=None, max_length=80)
    calc_note: Optional[str] = Field(default=None, max_length=200)


class InboundReceipt(SQLModel, table=True):
    __tablename__ = "inbound_receipts"

    id: Optional[int] = Field(default=None, primary_key=True)
    inbound_order_id: int = Field(foreign_key="inbound_orders.id", index=True)
    line_id: int = Field(foreign_key="inbound_order_lines.id", index=True)
    request_id: str = Field(index=True, unique=True, max_length=80)
    stock_transaction_id: int = Field(foreign_key="stock_transactions.id", index=True)
    location_id: int = Field(foreign_key="locations.id", index=True)
    quantity: float = Field(default=0.0)
    lot_number: str = Field(default="-", max_length=80)
    mfg_date: Optional[date] = Field(default=None)
    expiry_date: Optional[date] = Field(default=None)
    receive_channel: str = Field(default="DESKTOP", max_length=16)
    received_by: int = Field(foreign_key="users.id")
    received_at: datetime = Field(default_factory=utc_now)
