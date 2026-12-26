from datetime import date, timedelta
from sqlmodel import Session, select

from app.core.config import (
    INITIAL_ADMIN_FULL_NAME,
    INITIAL_ADMIN_PASSWORD,
    INITIAL_ADMIN_USERNAME,
    IS_PRODUCTION,
)
from app.core.permissions import DEFAULT_STAFF_PERMISSIONS, set_user_permissions
from app.core.security import hash_password
from app.models.entities import (
    Category,
    Location,
    Product,
    Supplier,
    User,
    UserMenuPermission,
    Warehouse,
)
from app.schemas.api_schemas import StockOperationItemInput, StockTransactionCreate
from app.services.stock_service import create_stock_transaction


def seed_initial_data(session: Session) -> None:
    existing_user = session.exec(select(User)).first()
    if existing_user:
        if not IS_PRODUCTION:
            # Backfill default dev emails for Google DEV TEST on existing local DBs
            backfilled = False
            for uname, default_email in (
                ("admin", "admin@whrmk.co.th"),
                ("staff", "staff@whrmk.co.th"),
            ):
                u = session.exec(select(User).where(User.username == uname)).first()
                if u and not u.email:
                    taken = session.exec(
                        select(User).where(User.email == default_email)
                    ).first()
                    if not taken:
                        u.email = default_email
                        session.add(u)
                        backfilled = True
            if backfilled:
                session.commit()
            # Ensure dev staff user has default CRU menu permissions on existing local DBs
            staff_user = session.exec(
                select(User).where(User.username == "staff")
            ).first()
            if staff_user and staff_user.role != "admin":
                has_perms = session.exec(
                    select(UserMenuPermission).where(
                        UserMenuPermission.user_id == staff_user.id
                    )
                ).first()
                if not has_perms:
                    set_user_permissions(
                        session, staff_user.id, DEFAULT_STAFF_PERMISSIONS  # type: ignore[arg-type]
                    )
                    session.commit()
        return

    if IS_PRODUCTION:
        # Never seed demo credentials or sample inventory in production.
        if INITIAL_ADMIN_USERNAME and INITIAL_ADMIN_PASSWORD:
            if len(INITIAL_ADMIN_PASSWORD) < 12:
                raise RuntimeError(
                    "INITIAL_ADMIN_PASSWORD must be at least 12 characters in production."
                )
            prod_admin = User(
                username=INITIAL_ADMIN_USERNAME,
                password_hash=hash_password(INITIAL_ADMIN_PASSWORD),
                full_name=INITIAL_ADMIN_FULL_NAME or "ผู้ดูแลระบบหลัก (Admin)",
                role="admin",
                is_active=True,
                token_version=1,
            )
            session.add(prod_admin)
            session.commit()
        return

    # 1. Users (Admin & Staff — development demo only)
    admin = User(
        username="admin",
        email="admin@whrmk.co.th",
        password_hash=hash_password("admin123"),
        full_name="ผู้ดูแลระบบหลัก (Admin)",
        role="admin",
        is_active=True,
    )
    staff = User(
        username="staff",
        email="staff@whrmk.co.th",
        password_hash=hash_password("staff123"),
        full_name="เจ้าหน้าที่คลังสินค้า (Staff)",
        role="staff",
        is_active=True,
    )
    session.add_all([admin, staff])
    session.flush()
    set_user_permissions(session, staff.id, DEFAULT_STAFF_PERMISSIONS)  # type: ignore[arg-type]

    # 2. Warehouses & Locations (Zones / Bins)
    wh_main = Warehouse(
        code="WH-BKK",
        name="คลังสินค้ากลาง (บางนา)",
        address="88 ถ.เทพรัตน บางนา กรุงเทพฯ",
        is_active=True,
    )
    wh_cold = Warehouse(
        code="WH-COLD",
        name="คลังควบคุมอุณหภูมิ (สมุทรปราการ)",
        address="120 นิคมบางพลี สมุทรปราการ",
        is_active=True,
    )
    session.add_all([wh_main, wh_cold])
    session.flush()

    loc_a1 = Location(
        warehouse_id=wh_main.id,  # type: ignore[arg-type]
        zone="Zone A (อิเล็กทรอนิกส์ & อุปกรณ์)",
        bin_code="A-01-01",
        description="ชั้นวางหลัก แถว A ชั้น 1",
    )
    loc_a2 = Location(
        warehouse_id=wh_main.id,  # type: ignore[arg-type]
        zone="Zone A (อิเล็กทรอนิกส์ & อุปกรณ์)",
        bin_code="A-01-02",
        description="ชั้นวางหลัก แถว A ชั้น 2",
    )
    loc_b1 = Location(
        warehouse_id=wh_main.id,  # type: ignore[arg-type]
        zone="Zone B (บรรจุภัณฑ์)",
        bin_code="B-02-01",
        description="โซนกล่องและวัสดุแพ็คกิ้ง",
    )
    loc_c1 = Location(
        warehouse_id=wh_cold.id,  # type: ignore[arg-type]
        zone="Cold Room 1 (สินค้าควบคุมวันหมดอายุ)",
        bin_code="C-01-01",
        description="ห้องเย็น 4°C ช่องที่ 1",
    )
    session.add_all([loc_a1, loc_a2, loc_b1, loc_c1])
    session.flush()

    # 3. Suppliers
    sup1 = Supplier(
        code="SUP-001",
        name="บริษัท สยามเทค ซัพพลาย จำกัด",
        contact_name="คุณกิตติพงศ์",
        phone="02-123-4567",
        email="sales@siamtech.co.th",
        address="กรุงเทพมหานคร",
    )
    sup2 = Supplier(
        code="SUP-002",
        name="บริษัท โกลบอล แพ็คเกจจิ้ง จำกัด",
        contact_name="คุณพิมพ์ชนก",
        phone="02-987-6543",
        email="order@globalpack.co.th",
        address="สมุทรสาคร",
    )
    sup3 = Supplier(
        code="SUP-003",
        name="บริษัท เฟรชเมด ไบโอเทค จำกัด",
        contact_name="คุณวรพล",
        phone="02-555-8899",
        email="contact@freshmed.co.th",
        address="ปทุมธานี",
    )
    session.add_all([sup1, sup2, sup3])
    session.flush()

    # 4. Categories
    cat_hw = Category(name="อุปกรณ์คลัง & สแกนเนอร์", description="อุปกรณ์ฮาร์ดแวร์และเครื่องมือ")
    cat_pk = Category(name="วัสดุบรรจุภัณฑ์", description="กล่อง เทป และวัสดุกันกระแทก")
    cat_ch = Category(name="เวชภัณฑ์ & เคมีภัณฑ์", description="สินค้าควบคุมเลข Lot และวันหมดอายุ")
    session.add_all([cat_hw, cat_pk, cat_ch])
    session.flush()

    # 5. Products
    p1 = Product(
        sku="SKU-SCN-200",
        barcode="8850001002001",
        name="เครื่องสแกนบาร์โค้ดไร้สาย 2D Industrial",
        category_id=cat_hw.id,
        default_supplier_id=sup1.id,
        unit="เครื่อง",
        cost_price=2450.0,
        selling_price=3590.0,
        min_stock_level=10,
        track_lot_expiry=False,
    )
    p2 = Product(
        sku="SKU-LBL-100",
        barcode="8850001001004",
        name="สติกเกอร์บาร์โค้ดความร้อน Direct Thermal 100x150mm",
        category_id=cat_pk.id,
        default_supplier_id=sup2.id,
        unit="ม้วน",
        cost_price=135.0,
        selling_price=210.0,
        min_stock_level=50,
        track_lot_expiry=False,
    )
    p3 = Product(
        sku="SKU-BOX-M02",
        barcode="8850002003007",
        name="กล่องลูกฟูก 5 ชั้น ขนาด M (แพ็ค 20 ใบ)",
        category_id=cat_pk.id,
        default_supplier_id=sup2.id,
        unit="แพ็ค",
        cost_price=280.0,
        selling_price=420.0,
        min_stock_level=30,
        track_lot_expiry=False,
    )
    p4 = Product(
        sku="SKU-SOL-500",
        barcode="8850003005000",
        name="น้ำยาทำความสะอาดฆ่าเชื้อเกรดอุตสาหกรรม 5L",
        category_id=cat_ch.id,
        default_supplier_id=sup3.id,
        unit="แกลลอน",
        cost_price=480.0,
        selling_price=750.0,
        min_stock_level=20,
        track_lot_expiry=True,
    )
    p5 = Product(
        sku="SKU-GEL-250",
        barcode="8850003002504",
        name="ชุดตรวจคุณภาพความชื้น Silica Indicator Pack",
        category_id=cat_ch.id,
        default_supplier_id=sup3.id,
        unit="กล่อง",
        cost_price=320.0,
        selling_price=520.0,
        min_stock_level=15,
        track_lot_expiry=True,
    )
    session.add_all([p1, p2, p3, p4, p5])
    session.commit()
    for obj in [admin, sup1, sup2, sup3, loc_a1, loc_a2, loc_b1, loc_c1, p1, p2, p3, p4, p5]:
        session.refresh(obj)

    today = date.today()

    # 6. Initial Inbound Stock Transactions
    create_stock_transaction(
        session,
        StockTransactionCreate(
            tx_type="INBOUND",
            supplier_id=sup1.id,
            reference_no="PO-2026-0101",
            note="รับสินค้าล็อตเปิดคลังสินค้าเริ่มต้น",
            items=[
                StockOperationItemInput(
                    product_id=p1.id,  # type: ignore[arg-type]
                    to_location_id=loc_a1.id,
                    lot_number="LOT-HW-26A",
                    quantity=8,  # Intentionally < min_stock_level (10) to demo Low Stock alert
                    unit_cost=2450.0,
                ),
            ],
        ),
        admin,
    )

    create_stock_transaction(
        session,
        StockTransactionCreate(
            tx_type="INBOUND",
            supplier_id=sup2.id,
            reference_no="PO-2026-0102",
            note="รับสติกเกอร์และกล่องบรรจุภัณฑ์เข้าโซน B",
            items=[
                StockOperationItemInput(
                    product_id=p2.id,  # type: ignore[arg-type]
                    to_location_id=loc_b1.id,
                    lot_number="LOT-PK-01",
                    quantity=120,
                    unit_cost=135.0,
                ),
                StockOperationItemInput(
                    product_id=p3.id,  # type: ignore[arg-type]
                    to_location_id=loc_b1.id,
                    lot_number="LOT-BOX-09",
                    quantity=22,  # Intentionally < min_stock_level (30) to demo Low Stock alert
                    unit_cost=280.0,
                ),
            ],
        ),
        admin,
    )

    create_stock_transaction(
        session,
        StockTransactionCreate(
            tx_type="INBOUND",
            supplier_id=sup3.id,
            reference_no="PO-2026-0103",
            note="รับสินค้าควบคุมวันหมดอายุเข้าห้องเย็น (ทดสอบ FEFO)",
            items=[
                StockOperationItemInput(
                    product_id=p4.id,  # type: ignore[arg-type]
                    to_location_id=loc_c1.id,
                    lot_number="LOT-2601-SOON",
                    expiry_date=today + timedelta(days=14),  # Near expiry (< 30 days)
                    quantity=15,
                    unit_cost=480.0,
                ),
                StockOperationItemInput(
                    product_id=p4.id,  # type: ignore[arg-type]
                    to_location_id=loc_c1.id,
                    lot_number="LOT-2606-NEW",
                    expiry_date=today + timedelta(days=180),
                    quantity=30,
                    unit_cost=480.0,
                ),
                StockOperationItemInput(
                    product_id=p5.id,  # type: ignore[arg-type]
                    to_location_id=loc_a2.id,
                    lot_number="LOT-2512-WARN",
                    expiry_date=today + timedelta(days=21),  # Near expiry (< 30 days)
                    quantity=25,
                    unit_cost=320.0,
                ),
            ],
        ),
        admin,
    )

    # Demo 1 Outbound movement
    create_stock_transaction(
        session,
        StockTransactionCreate(
            tx_type="OUTBOUND",
            reference_no="REQ-2026-0001",
            note="เบิกสติกเกอร์บาร์โค้ดให้แผนกแพ็คสินค้า",
            items=[
                StockOperationItemInput(
                    product_id=p2.id,  # type: ignore[arg-type]
                    from_location_id=loc_b1.id,
                    lot_number="LOT-PK-01",
                    quantity=10,
                )
            ],
        ),
        staff,
    )
