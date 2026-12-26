"""Idempotent import script for "สรุปสินค้า ณ 20.10.2026" (7 brands, 55 SKUs, Slide 30 & key orders).

Run from c:\\code\\whrmk\\backend:
    .\\.venv\\Scripts\\python.exe -m app.scripts.import_catalog_2026
"""

from datetime import date
from typing import Optional
from sqlmodel import Session, select

from app.core.database import engine, init_db
from app.models.entities import (
    Category,
    Client,
    Product,
    ProductionMilestone,
    ProductionOrder,
    User,
)
from app.seed import seed_initial_data


CLIENTS_DATA = [
    {
        "code": "CLI-PIMRY",
        "name": "Pimrypie",
        "channels": "ออนไลน์",
        "note": "ลูกค้ากลุ่มหลัก (VIP / Mumu / Billy Lab / Skin Series)",
    },
    {
        "code": "CLI-FERN",
        "name": "คุณเฟิร์น (Pretty Girl)",
        "channels": "7-11,ออนไลน์",
        "note": "สินค้ากลุ่ม Pretty Girl และซองเข้า 7-11",
    },
    {
        "code": "CLI-GANGNAM",
        "name": "Gangnam",
        "channels": "7-11,คลินิก",
        "note": "รุ่นต่อจาก Waterbooste เปลี่ยนชื่อเป็น Clearface",
    },
    {
        "code": "CLI-LALIZA",
        "name": "Laliza Clinic",
        "channels": "คลินิก,ออนไลน์",
        "note": "กลุ่มเวชสำอางคลินิก & สินค้าเสนอเพิ่ม",
    },
    {
        "code": "CLI-GAME",
        "name": "คุณเกม (Somi / Aura Labs)",
        "channels": "ออนไลน์",
        "note": "Somi ม่วง/ดำ, รองพื้น Aura Labs, Charlotte Tone-Up",
    },
    {
        "code": "CLI-GUMI",
        "name": "Gumi Brand",
        "channels": "ออนไลน์",
        "note": "กลุ่มโลชั่นซองและมาสก์ PDRN / Vit C",
    },
    {
        "code": "CLI-CLASS",
        "name": "Class Clinic & Soul Clinic",
        "channels": "คลินิก",
        "note": "เจลและทรีตเมนต์สำหรับคลินิกความงาม",
    },
]

CATEGORIES_DATA = [
    ("เซรั่ม & สกินแคร์", "เซรั่มและเอสเซนส์บำรุงผิว OEM"),
    ("ครีม & โลชั่น", "ครีมบำรุง มอยส์เจอร์ไรเซอร์ และโลชั่นซอง"),
    ("กันแดด & เมคอัพ", "กันแดดหน้า/ตัว รองพื้น บีบี และโทนอัพ"),
    ("คลีนซิ่ง & ไมเซล่า", "คลีนซิ่งเจล คลีนซิ่งมิลค์ และไมเซล่า วอเตอร์"),
    ("เจล & มาสก์คลินิก", "เจล IPL/อัลตร้าซาวด์ มาสก์หน้า และเจลทรีตเมนต์"),
    ("บรรจุภัณฑ์ (PM)", "ขวด หลอด ซอง กล่องสี ลังลูกฟูก ฟอยล์ ชริ้ง สคบ."),
]

# Tuple format:
# (num, client_code, category_name, name, unit, pack_size_label, units_per_box, boxes_per_carton, sales_channel, status, thumb)
PRODUCTS_DATA: list[
    tuple[int, str, str, str, str, Optional[str], Optional[int], Optional[int], Optional[str], str, str]
] = [
    # Slide 1-2: Pimrypie
    (1, "CLI-PIMRY", "ครีม & โลชั่น", "VIP ฟ้า 500 มล.", "ซอง", "500 มล.", 12, None, "ออนไลน์", "ACTIVE", "sachet.png"),
    (2, "CLI-PIMRY", "ครีม & โลชั่น", "VIP ชมพู 500 มล.", "ซอง", "500 มล.", 12, None, "ออนไลน์", "ACTIVE", "sachet.png"),
    (3, "CLI-PIMRY", "ครีม & โลชั่น", "Mumu แดง 800 มล.", "ซอง", "800 มล.", 10, None, "ออนไลน์", "ACTIVE", "sachet.png"),
    (4, "CLI-PIMRY", "ครีม & โลชั่น", "Mumu ชมพู 800 มล.", "ซอง", "800 มล.", 10, None, "ออนไลน์", "ACTIVE", "sachet.png"),
    (5, "CLI-PIMRY", "ครีม & โลชั่น", "Mumu เค้ก 800 มล.", "ซอง", "800 มล.", 10, None, "ออนไลน์", "ACTIVE", "sachet.png"),
    # Slide 3-4: คุณเฟิร์น (Pretty Girl)
    (6, "CLI-FERN", "ครีม & โลชั่น", "Pretty Girl สีฟ้า", "ชิ้น", None, None, None, "ออนไลน์", "ACTIVE", "cream-jar.png"),
    (7, "CLI-FERN", "ครีม & โลชั่น", "Pretty Girl ชมพู", "ชิ้น", None, None, None, "ออนไลน์", "ACTIVE", "cream-jar.png"),
    (8, "CLI-FERN", "ครีม & โลชั่น", "Pretty Girl Dragon Blood กระปุก", "กระปุก", None, None, None, "ออนไลน์", "ACTIVE", "cream-jar.png"),
    (9, "CLI-FERN", "กันแดด & เมคอัพ", "BB Pretty Girl หลอด", "หลอด", None, None, None, "ออนไลน์", "ACTIVE", "cream-tube.png"),
    (10, "CLI-FERN", "เซรั่ม & สกินแคร์", "Pretty Girl Dragon Blood แบบซอง (7-11)", "ซอง", "ซอง 7-11", 6, 10, "7-11", "ACTIVE", "sachet.png"),
    # Slide 5-13: Gangnam
    (11, "CLI-GANGNAM", "ครีม & โลชั่น", "Underarm Cream รักแร้ 15 กรัม / หลอด", "ซอง", "15 กรัม / 50 กรัม", 6, None, "7-11,คลินิก", "ACTIVE", "cream-tube.png"),
    (12, "CLI-GANGNAM", "เซรั่ม & สกินแคร์", "Gangnam Clearface Hya Serum (7g/30g)", "ซอง", "ซอง 7g / ขวด 30g", 6, None, "7-11,คลินิก", "ACTIVE", "serum-bottle.png"),
    (13, "CLI-GANGNAM", "ครีม & โลชั่น", "Gangnam Clearface Repair Cream (7g/50g)", "ซอง", "ซอง 7g / หลอด 50g", 6, None, "7-11,คลินิก", "ACTIVE", "cream-tube.png"),
    (14, "CLI-GANGNAM", "คลีนซิ่ง & ไมเซล่า", "Gangnam Clearface Cleansing Gel (15g/80g)", "หลอด", "ซอง 15g / หลอด 80g", 6, None, "7-11,คลินิก", "ACTIVE", "cream-tube.png"),
    (15, "CLI-GANGNAM", "กันแดด & เมคอัพ", "กันแดดหน้า Gangnam Clearface UV (7g/30g)", "ซอง", "ซอง 7g / หลอด 30g", 6, None, "7-11,คลินิก", "ACTIVE", "sachet.png"),
    (16, "CLI-GANGNAM", "กันแดด & เมคอัพ", "กันแดดตัว Gangnam Clearface Body UV (15g/450g)", "ซอง", "ซอง 15g / แกลลอน 450g", 6, None, "7-11,คลินิก", "ACTIVE", "gallon.png"),
    (17, "CLI-GANGNAM", "เซรั่ม & สกินแคร์", "Glycolic 7% Gangnam", "ขวด", None, None, None, "คลินิก", "NEW", "serum-bottle.png"),
    (18, "CLI-GANGNAM", "คลีนซิ่ง & ไมเซล่า", "Micella Water Gangnam", "กล่อง", "ใส่กล่องสี+ชริ้ง", 1, 50, "7-11,คลินิก", "NEW", "micellar-bottle.png"),
    # Slide 14-21: Laliza Clinic
    (19, "CLI-LALIZA", "คลีนซิ่ง & ไมเซล่า", "Laliza Micella Water (150 มล. / 1 ลิตร)", "แกลลอน", "150 มล. / 1 ลิตร", None, None, "คลินิก", "ACTIVE", "gallon.png"),
    (20, "CLI-LALIZA", "ครีม & โลชั่น", "LALIZA Whitening Radiance Cream 30 g.", "กระปุก", "30 g.", None, None, "คลินิก", "ACTIVE", "cream-jar.png"),
    (21, "CLI-LALIZA", "ครีม & โลชั่น", "Laliza Spot Corrector 15 g.", "หลอด", "15 g.", None, None, "คลินิก", "ACTIVE", "cream-tube.png"),
    (22, "CLI-LALIZA", "เซรั่ม & สกินแคร์", "LALIZA Advanced Vitamin C Serum 20 ml.", "ขวด", "20 ml.", None, None, "คลินิก", "ACTIVE", "serum-bottle.png"),
    (23, "CLI-LALIZA", "คลีนซิ่ง & ไมเซล่า", "Laliza Anti Acne Gel Cleanser 50 g.", "หลอด", "50 g.", None, None, "คลินิก", "ACTIVE", "cream-tube.png"),
    (24, "CLI-LALIZA", "เจล & มาสก์คลินิก", "Laliza Anti Acne Gel แบบซอง", "ซอง", "แบบซอง", None, None, "คลินิก,ออนไลน์", "ACTIVE", "sachet.png"),
    (25, "CLI-LALIZA", "เจล & มาสก์คลินิก", "Laliza Pore Mask หลอด", "หลอด", "แบบหลอด", None, None, "คลินิก", "ACTIVE", "cream-tube.png"),
    (26, "CLI-LALIZA", "เจล & มาสก์คลินิก", "Laliza Pore Mask แบบซอง", "ซอง", "แบบซอง", None, None, "คลินิก,ออนไลน์", "ACTIVE", "sachet.png"),
    (27, "CLI-LALIZA", "ครีม & โลชั่น", "Hyaluronic Ceramide Moisturizer 15 g.", "หลอด", "15 g.", None, None, "คลินิก", "NEW", "cream-tube.png"),
    (28, "CLI-LALIZA", "ครีม & โลชั่น", "Hyaluronic Ceramide Moisturizer 50 g.", "หลอด", "50 g.", None, None, "คลินิก", "NEW", "cream-tube.png"),
    (29, "CLI-LALIZA", "คลีนซิ่ง & ไมเซล่า", "Hydrating Cream Cleanser 50 g.", "หลอด", "50 g.", None, None, "คลินิก", "ACTIVE", "cream-tube.png"),
    (30, "CLI-LALIZA", "เจล & มาสก์คลินิก", "LALIZA Recovery Gel 15 ml.", "หลอด", "15 ml.", None, None, "คลินิก", "ACTIVE", "cream-tube.png"),
    (31, "CLI-LALIZA", "กันแดด & เมคอัพ", "Laliza UV Protection 15 g.", "หลอด", "15 g.", None, None, "คลินิก", "ACTIVE", "cream-tube.png"),
    (32, "CLI-LALIZA", "กันแดด & เมคอัพ", "Laliza UV Protection 50 g.", "หลอด", "50 g.", None, None, "คลินิก", "ACTIVE", "cream-tube.png"),
    (33, "CLI-LALIZA", "เจล & มาสก์คลินิก", "Laliza เจลแต้มสิวยุบ", "หลอด", None, None, None, "คลินิก", "ACTIVE", "cream-tube.png"),
    # Slide 22: คุณเกม (Somi)
    (34, "CLI-GAME", "เซรั่ม & สกินแคร์", "Somi ม่วง", "ขวด", None, None, None, "ออนไลน์", "ACTIVE", "serum-bottle.png"),
    (35, "CLI-GAME", "เซรั่ม & สกินแคร์", "Somi ดำ 150 ml.", "ขวด", "150 ml.", None, None, "ออนไลน์", "ACTIVE", "micellar-bottle.png"),
    # Slide 23-24: Pimrypie
    (36, "CLI-PIMRY", "เซรั่ม & สกินแคร์", "Billy Lab", "ขวด", None, None, None, "ออนไลน์", "NEW", "serum-bottle.png"),
    (37, "CLI-PIMRY", "เซรั่ม & สกินแคร์", "Skin Series Dragon Blood ซอง", "ซอง", "แบบซอง", None, None, "ออนไลน์", "ACTIVE", "sachet.png"),
    (38, "CLI-PIMRY", "ครีม & โลชั่น", "Series Skin Day", "ชิ้น", None, None, None, "ออนไลน์", "ACTIVE", "cream-jar.png"),
    (39, "CLI-PIMRY", "ครีม & โลชั่น", "Series Skin Night", "ชิ้น", None, None, None, "ออนไลน์", "ACTIVE", "cream-jar.png"),
    # Slide 25: Gumi Brand
    (40, "CLI-GUMI", "ครีม & โลชั่น", "Gumi Lotion ซอง 30 กรัม", "ซอง", "30 กรัม", None, None, "ออนไลน์", "ACTIVE", "sachet.png"),
    (41, "CLI-GUMI", "เจล & มาสก์คลินิก", "Gumi Mask PDRN", "แผ่น", "แผ่นมาสก์", None, None, "ออนไลน์", "ACTIVE", "sheet-mask.png"),
    (42, "CLI-GUMI", "เจล & มาสก์คลินิก", "Gumi Mask Vit C", "แผ่น", "แผ่นมาสก์", None, None, "ออนไลน์", "ACTIVE", "sheet-mask.png"),
    # Slide 26-27: Class Clinic & Soul Clinic
    (43, "CLI-CLASS", "เจล & มาสก์คลินิก", "IPL Gel", "แกลลอน", "Clinic Pack", None, None, "คลินิก", "ACTIVE", "gallon.png"),
    (44, "CLI-CLASS", "เจล & มาสก์คลินิก", "Aloe Vera Gel", "แกลลอน", "Clinic Pack", None, None, "คลินิก", "ACTIVE", "gallon.png"),
    (45, "CLI-CLASS", "เซรั่ม & สกินแคร์", "HYA Serum (Class/Soul)", "ขวด", "Clinic Pack", None, None, "คลินิก", "ACTIVE", "serum-bottle.png"),
    (46, "CLI-CLASS", "เจล & มาสก์คลินิก", "Collagen Gel", "แกลลอน", "Clinic Pack", None, None, "คลินิก", "ACTIVE", "gallon.png"),
    (47, "CLI-CLASS", "เจล & มาสก์คลินิก", "Vit C Gel", "แกลลอน", "Clinic Pack", None, None, "คลินิก", "ACTIVE", "gallon.png"),
    (48, "CLI-CLASS", "เจล & มาสก์คลินิก", "Ultrasound Gel", "แกลลอน", "Clinic Pack", None, None, "คลินิก", "ACTIVE", "gallon.png"),
    (49, "CLI-CLASS", "เจล & มาสก์คลินิก", "Transamine Gel", "แกลลอน", "Clinic Pack", None, None, "คลินิก", "ACTIVE", "gallon.png"),
    (50, "CLI-CLASS", "เจล & มาสก์คลินิก", "AHA Gel", "แกลลอน", "Clinic Pack", None, None, "คลินิก", "ACTIVE", "gallon.png"),
    (51, "CLI-CLASS", "คลีนซิ่ง & ไมเซล่า", "Cleansing Milk", "แกลลอน", "Clinic Pack", None, None, "คลินิก", "ACTIVE", "micellar-bottle.png"),
    # Slide 28: คุณเกม (Aura Labs / Charlotte)
    (52, "CLI-GAME", "กันแดด & เมคอัพ", "รองพื้น 3 สี Aura Labs", "กล่อง", "6 pcs x 3 SKUs/กล่อง", 6, None, "ออนไลน์", "ACTIVE", "makeup-box.png"),
    (53, "CLI-GAME", "กันแดด & เมคอัพ", "Charlotte Waterfull Glow Tone-Up 30 g.", "ชิ้น", "30 g.", None, None, "ออนไลน์", "ACTIVE", "cream-tube.png"),
    # Slide 29: Laliza Clinic (เสนอเพิ่ม)
    (54, "CLI-LALIZA", "เซรั่ม & สกินแคร์", "Laliza สูตรลดฝ้ากระ (เสนอเพิ่ม)", "ขวด", None, None, None, "คลินิก", "PROPOSED", "serum-bottle.png"),
    (55, "CLI-LALIZA", "เซรั่ม & สกินแคร์", "Laliza สูตรลดสิวใหม่ (เสนอเพิ่ม)", "ขวด", None, None, None, "คลินิก", "PROPOSED", "serum-bottle.png"),
]

# Deterministic orders from Slide 30 (8 urgent backlog items) + key highlighted deck orders
ORDERS_DATA = [
    # Slide 30 — 8 Urgent Backlog Items
    {
        "order_no": "JOB-202610-0001",
        "client_code": "CLI-GANGNAM",
        "sku": "OEM-011",
        "target_qty": 11722,
        "delivered_qty": 0,
        "stage": "PACKING",
        "priority": "URGENT",
        "sales_channel": "7-11,คลินิก",
        "packaging_spec": "รักแร้หลอด 50 กรัม กล่องสี+ชริ้ง",
        "note": "Slide 30: งานค้างส่ง 11,722 หลอด",
        "milestones": [],
    },
    {
        "order_no": "JOB-202610-0002",
        "client_code": "CLI-GANGNAM",
        "sku": "OEM-014",
        "target_qty": 10000,
        "delivered_qty": 0,
        "stage": "PACKING",
        "priority": "URGENT",
        "sales_channel": "7-11,คลินิก",
        "packaging_spec": "หลอด 80 กรัม กล่องสี+ชริ้ง",
        "note": "Slide 30: งานค้างส่ง Cleansing Gel 10,000 หลอด",
        "milestones": [],
    },
    {
        "order_no": "JOB-202610-0003",
        "client_code": "CLI-GANGNAM",
        "sku": "OEM-015",
        "target_qty": 30000,
        "delivered_qty": 0,
        "stage": "PACKING",
        "priority": "URGENT",
        "sales_channel": "7-11",
        "packaging_spec": "ซอง 7 กรัม (5,000 กล่อง) กล่องสี+ชริ้ง",
        "note": "Slide 30: กันแดดหน้า 30,000 ซอง",
        "milestones": [],
    },
    {
        "order_no": "JOB-202610-0004",
        "client_code": "CLI-GANGNAM",
        "sku": "OEM-016",
        "target_qty": 30000,
        "delivered_qty": 0,
        "stage": "PACKING",
        "priority": "URGENT",
        "sales_channel": "7-11",
        "packaging_spec": "ซอง 15 กรัม (5,000 กล่อง) กล่องสี+ชริ้ง",
        "note": "Slide 30: กันแดดตัว 30,000 ซอง",
        "milestones": [],
    },
    {
        "order_no": "JOB-202610-0005",
        "client_code": "CLI-GANGNAM",
        "sku": "OEM-018",
        "target_qty": 5000,
        "delivered_qty": 0,
        "stage": "PACKING",
        "priority": "URGENT",
        "sales_channel": "7-11,คลินิก",
        "packaging_spec": "ใส่กล่องสี+ชริ้ง ใส่ลังละ 50 กล่อง (ลังลูกฟูกไม่สกรีนอยู่ที่ WH)",
        "note": "Slide 30: Micella Water Gangnam เหลือใส่กล่องสี+ชริ้ง 5,000 กล่อง",
        "milestones": [],
    },
    {
        "order_no": "JOB-202610-0006",
        "client_code": "CLI-LALIZA",
        "sku": "OEM-019",
        "target_qty": 50,
        "delivered_qty": 0,
        "stage": "PACKING",
        "priority": "URGENT",
        "sales_channel": "คลินิก",
        "packaging_spec": "1 L. แกลลอน+ชริ้ง",
        "note": "Slide 30: Laliza Micella 1 L. 50 แกลลอน",
        "milestones": [],
    },
    {
        "order_no": "JOB-202610-0007",
        "client_code": "CLI-LALIZA",
        "sku": "OEM-028",
        "target_qty": 1000,
        "delivered_qty": 0,
        "stage": "BACKLOG",
        "priority": "URGENT",
        "sales_channel": "คลินิก",
        "packaging_spec": "หลอด 50 g.",
        "note": "Slide 30: Hyaluronic Moist 50 g. 1,000 หลอด",
        "milestones": [],
    },
    {
        "order_no": "JOB-202610-0008",
        "client_code": "CLI-LALIZA",
        "sku": "OEM-022",
        "target_qty": 500,
        "delivered_qty": 0,
        "stage": "RM_WAIT",
        "priority": "URGENT",
        "sales_channel": "คลินิก",
        "packaging_spec": "ขวด 20 ml.",
        "rm_ready_date": date(2026, 11, 30),
        "note": "Slide 30: Vit C 20 ml. 500 ขวด > รอเนื้อ (สารเข้าอีกครั้ง 30 Nov.)",
        "milestones": [],
    },
    # Key Highlighted Deck Orders
    {
        "order_no": "JOB-202610-0009",
        "client_code": "CLI-FERN",
        "sku": "OEM-010",
        "target_qty": 315000,
        "delivered_qty": 0,
        "stage": "PM_WAIT",
        "priority": "HIGH",
        "sales_channel": "7-11",
        "packaging_spec": "6 ซอง/กล่อง (52,500 กล่อง) | 10 กล่อง/carton",
        "note": "เช็ค PO สั่งซื้อส่งพี่กัญ และส่ง 1 carton ไปวัด label ก่อน",
        "milestones": [
            {"title": "ส่ง 1 carton ไปวัด label", "stage": "PM_WAIT", "qty": 60, "note": "รอยืนยันขนาดสติกเกอร์"},
        ],
    },
    {
        "order_no": "JOB-202610-0010",
        "client_code": "CLI-GAME",
        "sku": "OEM-034",
        "target_qty": 200000,
        "delivered_qty": 0,
        "stage": "PM_WAIT",
        "priority": "HIGH",
        "sales_channel": "ออนไลน์",
        "pm_ready_date": date(2026, 11, 4),
        "due_date": date(2026, 11, 22),
        "note": "แบ่งขวดเข้า 2 รอบ (50,000 / 150,000 ขวด)",
        "milestones": [
            {"title": "ขวดเข้ารอบที่ 1", "stage": "PM_WAIT", "milestone_date": date(2026, 11, 4), "qty": 50000, "note": "4-6 พ.ย. คาดหวังเริ่มส่ง 12/11 จบ 19/11"},
            {"title": "ขวดเข้ารอบที่ 2", "stage": "PM_WAIT", "milestone_date": date(2026, 11, 10), "qty": 150000, "note": "10-12 พ.ย. คาดหวังเริ่มส่ง 20/11 จบ 22/11"},
        ],
    },
    {
        "order_no": "JOB-202610-0011",
        "client_code": "CLI-GAME",
        "sku": "OEM-035",
        "target_qty": 20000,
        "delivered_qty": 0,
        "stage": "RM_WAIT",
        "priority": "HIGH",
        "sales_channel": "ออนไลน์",
        "rm_ready_date": date(2026, 11, 5),
        "due_date": date(2026, 11, 21),
        "note": "20,000 ขวด x 150 ml. สารเข้า 5/11 คาดหวังส่ง 20-21/11",
        "milestones": [],
    },
    {
        "order_no": "JOB-202610-0012",
        "client_code": "CLI-PIMRY",
        "sku": "OEM-036",
        "target_qty": 100000,
        "delivered_qty": 0,
        "stage": "WEIGHING",
        "priority": "HIGH",
        "sales_channel": "ออนไลน์",
        "packaging_spec": "ปิดฟอยล์กันรั่วปากขวด > ชริ้ง > ติดสติกเกอร์ สคบ.",
        "rm_ready_date": date(2026, 12, 4),
        "due_date": date(2026, 12, 14),
        "note": "Billy Lab 100,000 ขวด แบ่งส่ง 50,000 / 50,000",
        "milestones": [
            {"title": "สารต้องครบ", "stage": "RM_WAIT", "milestone_date": date(2026, 12, 4), "qty": None},
            {"title": "ชั่งสาร", "stage": "WEIGHING", "milestone_date": date(2026, 12, 5), "qty": None},
            {"title": "ผสมเนื้อ", "stage": "MIXING", "milestone_date": date(2026, 12, 7), "qty": None},
            {"title": "รอผลจุลย์ 1 วัน", "stage": "MICRO_QC", "milestone_date": date(2026, 12, 7), "qty": None},
            {"title": "เริ่มบรรจุ & แบ่งส่งรอบแรก", "stage": "PACKING", "milestone_date": date(2026, 12, 8), "qty": 50000},
            {"title": "ส่งมอบรอบที่ 1", "stage": "PARTIAL_SHIPPED", "milestone_date": date(2026, 12, 14), "qty": 50000},
        ],
    },
    {
        "order_no": "JOB-202610-0013",
        "client_code": "CLI-PIMRY",
        "sku": "OEM-037",
        "target_qty": 50000,
        "delivered_qty": 0,
        "stage": "PACKING",
        "priority": "HIGH",
        "sales_channel": "ออนไลน์",
        "subcontractor": "Astrid + มั่งคั่งแล็บ",
        "due_date": date(2026, 11, 30),
        "note": "แบ่งให้โรงงานอื่นบรรจุ (Astrid + มั่งคั่งแล็บ) เริ่มส่ง 5 Nov จบภายในเดือน Nov",
        "milestones": [],
    },
    {
        "order_no": "JOB-202610-0014",
        "client_code": "CLI-PIMRY",
        "sku": "OEM-001",
        "target_qty": 12000,
        "delivered_qty": 0,
        "stage": "BACKLOG",
        "priority": "URGENT",
        "sales_channel": "ออนไลน์",
        "packaging_spec": "12 ซอง/ลัง (500 มล.)",
        "note": "งานค้าง เร่งให้จบ — เช็ค Stock FG / ขอแผน / เช็ค RM",
        "milestones": [],
    },
]


def import_catalog() -> dict[str, int]:
    init_db()
    stats = {"clients": 0, "categories": 0, "products": 0, "orders": 0, "milestones": 0}

    with Session(engine) as session:
        seed_initial_data(session)
        admin = session.exec(select(User).where(User.role == "admin").order_by(User.id)).first()
        if not admin:
            raise RuntimeError("No admin user found. Create an admin user before importing.")

        # 1. Upsert Clients
        client_map: dict[str, Client] = {}
        for cdata in CLIENTS_DATA:
            client = session.exec(
                select(Client).where(Client.code == cdata["code"])
            ).first()
            if not client:
                client = Client(**cdata)
                session.add(client)
                session.flush()
                stats["clients"] += 1
            else:
                client.name = cdata["name"]
                client.channels = cdata["channels"]
                client.note = cdata["note"]
                session.add(client)
            client_map[client.code] = client

        # 2. Upsert Categories
        cat_map: dict[str, Category] = {}
        for name, desc in CATEGORIES_DATA:
            cat = session.exec(select(Category).where(Category.name == name)).first()
            if not cat:
                cat = Category(name=name, description=desc)
                session.add(cat)
                session.flush()
                stats["categories"] += 1
            cat_map[name] = cat

        # 3. Upsert 55 OEM Products
        product_map: dict[str, Product] = {}
        for (
            num,
            client_code,
            cat_name,
            name,
            unit,
            pack_size_label,
            units_per_box,
            boxes_per_carton,
            sales_channel,
            p_status,
            thumb,
        ) in PRODUCTS_DATA:
            sku = f"OEM-{num:03d}"
            image_url = f"/thumbnails/{thumb}"
            client = client_map[client_code]
            cat = cat_map[cat_name]
            prod = session.exec(select(Product).where(Product.sku == sku)).first()
            if not prod:
                prod = Product(
                    sku=sku,
                    barcode=None,
                    name=name,
                    category_id=cat.id,
                    client_id=client.id,
                    item_type="FG",
                    product_status=p_status,
                    sales_channel=sales_channel,
                    pack_size_label=pack_size_label,
                    units_per_box=units_per_box,
                    boxes_per_carton=boxes_per_carton,
                    image_url=image_url,
                    unit=unit,
                    cost_price=0.0,
                    selling_price=0.0,
                    min_stock_level=0,
                    track_lot_expiry=True,
                    is_active=True,
                )
                session.add(prod)
                session.flush()
                stats["products"] += 1
            else:
                prod.name = name
                prod.category_id = cat.id
                prod.client_id = client.id
                prod.item_type = "FG"
                prod.product_status = p_status
                prod.sales_channel = sales_channel
                prod.pack_size_label = pack_size_label
                prod.units_per_box = units_per_box
                prod.boxes_per_carton = boxes_per_carton
                prod.image_url = image_url
                prod.unit = unit
                session.add(prod)
            product_map[sku] = prod

        # 4. Upsert Backlog & Production Orders
        for odata in ORDERS_DATA:
            existing = session.exec(
                select(ProductionOrder).where(ProductionOrder.order_no == odata["order_no"])
            ).first()
            if existing:
                continue

            client = client_map[odata["client_code"]]
            prod = product_map[odata["sku"]]
            order = ProductionOrder(
                order_no=odata["order_no"],
                client_id=client.id,  # type: ignore[arg-type]
                product_id=prod.id,  # type: ignore[arg-type]
                sales_channel=odata.get("sales_channel"),
                target_qty=odata["target_qty"],
                delivered_qty=odata["delivered_qty"],
                stage=odata["stage"],
                priority=odata["priority"],
                packaging_spec=odata.get("packaging_spec"),
                subcontractor=odata.get("subcontractor"),
                rm_ready_date=odata.get("rm_ready_date"),
                pm_ready_date=odata.get("pm_ready_date"),
                due_date=odata.get("due_date"),
                note=odata.get("note"),
                created_by=admin.id,  # type: ignore[arg-type]
            )
            session.add(order)
            session.flush()
            stats["orders"] += 1

            for ms in odata.get("milestones", []):
                milestone = ProductionMilestone(
                    order_id=order.id,  # type: ignore[arg-type]
                    title=ms["title"],
                    stage=ms.get("stage"),
                    milestone_date=ms.get("milestone_date"),
                    qty=ms.get("qty"),
                    note=ms.get("note"),
                    created_by=admin.id,  # type: ignore[arg-type]
                )
                session.add(milestone)
                stats["milestones"] += 1

        session.commit()

    return stats


if __name__ == "__main__":
    result = import_catalog()
    print(f"IMPORT_COMPLETE: {result}")
