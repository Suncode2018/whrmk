# สถาปัตยกรรมระบบและการออกแบบ UI (Design & Architecture Reference)

เอกสารนี้อธิบายโครงสร้างสถาปัตยกรรม แบบจำลองข้อมูล (Data Model) กฎทางธุรกิจของคลังสินค้า และระบบดีไซน์ **Open WebUI Theme** ของโปรเจกต์ **WHRMK**

---

## 1. ภาพรวมสถาปัตยกรรม (Monorepo Topology)

ระบบแยกการทำงานระหว่าง **Frontend SPA** และ **Backend REST API** ออกจากกันอย่างชัดเจน:

- **`backend/` (พอร์ต `8000`):** Python 3.11 + FastAPI + SQLModel (SQLAlchemy 2 + Pydantic v2) + JWT Auth (`PyJWT` + `bcrypt`)
  - `app/core/`: ตั้งค่าระบบ (`config.py`), เชื่อมต่อฐานข้อมูล (`database.py`), ยืนยันตัวตนและตรวจสิทธิ์ (`security.py`)
  - `app/models/entities.py`: นิยามตารางฐานข้อมูลทั้งหมดด้วย `SQLModel`
  - `app/schemas/api_schemas.py`: โครงสร้าง JSON Request / Response แยกจาก Entity (`*Create`, `*Update`, `*Read`)
  - `app/services/stock_service.py`: ศูนย์กลาง Business Logic การเคลื่อนไหวสต็อกและอัลกอริทึม FEFO
  - `app/routers/`: แยก Endpoint ตามโดเมน (`auth_users`, `clients`, `orders`, `warehouses`, `suppliers`, `products`, `stock`)
  - `app/scripts/import_catalog_2026.py`: สคริปต์นำเข้าข้อมูลแบบ Idempotent (7 แบรนด์, 55 SKUs, 14 ใบงาน/งานค้างส่ง Slide 30 และ 9 Milestones)
- **`frontend/` (พอร์ต `5173`):** React 18 + Vite 6 + TypeScript + Tailwind CSS v3 + TanStack Query v5 + Lucide Icons
  - ช่วงพัฒนาในเครื่อง Vite จะ Proxy `/api/*` ไปยัง `http://127.0.0.1:8000` อัตโนมัติ (ตั้งค่าใน `vite.config.ts`)
  - บน Production สามารถกำหนด `VITE_API_BASE_URL` เพื่อชี้ไปยังโดเมนของ Backend ได้โดยไม่ต้องแก้โค้ด

---

## 2. โครงสร้างตารางฐานข้อมูลหลัก (Core Entities)

| ตาราง (`__tablename__`) | หน้าที่หลัก | คีย์และข้อจำกัดสำคัญ (Constraints) |
| :--- | :--- | :--- |
| `users` | บัญชีผู้ใช้งานระบบ | `username` (Unique), `email` (Unique Optional), `google_sub` (Unique Optional), `role` (`"admin"` \| `"staff"`), `approval_status` (`"APPROVED"` \| `"PENDING"` \| `"REJECTED"`), `token_version`, `is_active` |
| `user_menu_permissions` | สิทธิ์ CRU รายเมนูของผู้ใช้ | Unique คู่ `(user_id, menu_key)`, `can_read`, `can_create`, `can_update` (Cascade: C/U บังคับ R; Delete & ADJUSTMENT สงวนเฉพาะ Admin) |
| `clients` | ลูกค้า / แบรนด์ OEM | `code` (Unique เช่น `CLI-PIMRY`), `name`, `channels`, `is_active` |
| `warehouses` | คลังสินค้าหลัก | `code` (Unique เช่น `WH-BKK`), รองรับหลายคลังพร้อมกัน |
| `locations` | โซนและรหัสชั้นวางย่อย | ผูก `warehouse_id`, Unique คู่ `(warehouse_id, bin_code)` |
| `suppliers` | ข้อมูลคู่ค้า/ผู้ขาย | `code` (Unique), อ้างอิงในสินค้าและใบรับสินค้าเข้า |
| `categories` | หมวดหมู่สินค้า | `name` (Unique), ห้ามลบหมวดหมู่ที่ยังมีสินค้าผูกอยู่ |
| `products` | ข้อมูลสินค้า (Master SKU) | `sku` (Unique), `barcode` (Unique Optional), `client_id` (FK `clients`), `item_type` (`RM`\|`PKG`\|`FG`\|`SEMI`\|`BULK`), `product_status` (`ACTIVE`\|`DRAFT`\|`INACTIVE`), `sales_channel`, `pack_size_label`, `units_per_box`, `boxes_per_carton`, `image_url`, `min_stock_level`, `track_lot_expiry` |
| `production_orders` | ใบงานค้างส่ง & แผนผลิต OEM | `order_no` (Unique `JOB-YYYYMM-XXXX`), `client_id`, `product_id`, `target_qty`, `delivered_qty`, `stage`, `priority`, `packaging_spec`, `subcontractor`, `rm_ready_date`, `pm_ready_date`, `due_date` |
| `production_milestones` | ไทม์ไลน์ย่อยของใบงาน | ผูก `order_id`, `title`, `stage`, `milestone_date`, `qty`, `note` |
| `stock_balances` | ยอดคงเหลือปัจจุบัน | แยกตาม `(product_id, location_id, lot_number)` พร้อม `expiry_date` |
| `stock_transactions` | หัวเอกสารความเคลื่อนไหว | `doc_no` (Unique: `IN/OUT/TRF/ADJ-YYYYMM-XXXX`), `tx_type`, `created_by` |
| `stock_transaction_items` | รายการสินค้าในเอกสาร | เก็บ `from_location_id`, `to_location_id`, `lot_number`, `expiry_date`, `quantity`, `unit_cost` |

---

## 3. กฎทางธุรกิจของคลังสินค้า (WMS Domain Rules)

1. **ประเภทเอกสารสต็อก (`tx_type`):**
   - `INBOUND` (`IN-YYYYMM-XXXX`): ต้องระบุ `to_location_id` และ `quantity > 0` หากสินค้าเปิด `track_lot_expiry = True` ต้องบังคับกรอก `lot_number` (ที่ไม่ใช่ `"-"`) และ `expiry_date` เสมอ
   - `OUTBOUND` (`OUT-YYYYMM-XXXX`): ต้องระบุ `from_location_id` และ `quantity > 0` ระบบต้องเช็กว่า `stock_balances.quantity >= item.quantity` มิฉะนั้นต้องยกเลิกทั้งบิล (`HTTP 400`)
   - `TRANSFER` (`TRF-YYYYMM-XXXX`): ต้องระบุทั้ง `from_location_id` และ `to_location_id` (ห้ามซ้ำกัน) หักยอดต้นทางและเพิ่มยอดปลายทางโดยคงค่า `lot_number` และ `expiry_date` เดิมไว้
   - `ADJUSTMENT` (`ADJ-YYYYMM-XXXX`): **อนุญาตเฉพาะ `admin` เท่านั้น** คำนวณผลต่าง `delta = counted_quantity - current_quantity` และบันทึกค่า `delta` (บวกหรือลบ) ลงในรายการเอกสาร
2. **อัลกอริทึมแนะนำการหยิบสินค้า (FEFO — First Expired, First Out):**
   - ในฟังก์ชัน `suggest_fefo_picks` จะดึงเฉพาะชั้นวางและคลังที่ `is_active = True` และมียอด `quantity > 0`
   - เรียงลำดับความสำคัญ: **(1) รายการที่มี `expiry_date` มาก่อนรายการที่ไม่มีวันหมดอายุ** -> **(2) `expiry_date` น้อยที่สุด (ใกล้หมดอายุที่สุด) มาก่อน** -> **(3) `id` น้อยกว่ามาก่อน (FIFO)**
3. **เกณฑ์แจ้งเตือนวันหมดอายุ (`NEAR_EXPIRY_DAYS = 30`):**
   - `days < 0` -> `EXPIRED` (หมดอายุแล้ว)
   - `0 <= days <= 30` -> `NEAR_EXPIRY` (ใกล้หมดอายุ)
   - `days > 30` -> `NORMAL` (ปกติ)

---

## 4. ระบบการออกแบบ UI สไตล์ Open WebUI (Design Tokens)

การสร้างหน้าจอหรือคอมโพเนนต์ใหม่ต้องยึดแนวทาง **Standard Admin Layout ภายใต้โทนมินิมอลของ Open WebUI**:

- **ธีมเริ่มต้นและโครงสร้างเมนู:**
  - **Default Theme:** **Light mode** (`frontend/index.html` ไม่มี `class="dark"` และ `ThemeContext.tsx` เริ่มต้นที่ `'light'` เว้นแต่ผู้ใช้เลือกบันทึก `'dark'` ใน `localStorage`)
  - **Sidebar 4 หมวด (`AppLayout.tsx`):** `ภาพรวม & งานค้างส่ง` (`/`, `/orders`), `ปฏิบัติการคลัง (WMS)` (`/operations`, `/inventory`, `/ledger`), `แบรนด์ & แคตตาล็อก OEM` (`/clients`, `/products`), `ข้อมูลหลัก & ระบบ` (`/warehouses`, `/suppliers`, `/users`)
  - **รูปภาพสินค้า (Thumbnails):** เก็บแบบ Local ใน `frontend/public/thumbnails/*.png` (สร้างจาก Nano Banana) เพื่อสอดคล้องกับ CSP `img-src 'self'`
- **พื้นหลังและพื้นผิว (Surfaces):**
  - **Sidebar:** โหมดมืด `#0d0d0d` (`dark:bg-[#0d0d0d]`) / โหมดสว่าง `#f9f9f9` (`bg-[#f9f9f9]`)
  - **Main Workspace:** โหมดมืด `#171717` (`dark:bg-[#171717]`) / โหมดสว่าง `#ffffff` (`bg-white`)
  - **Card / Table Container / Modal:** โหมดมืด `#212121` (`dark:bg-[#212121]`) / โหมดสว่าง `#ffffff` พร้อมขอบบางพิเศษ `border-neutral-200/80 dark:border-white/[0.07]` (คลาส `.owui-card`)
- **ปุ่มและช่องกรอกข้อมูล (Controls):**
  - **Primary Action (`.owui-btn-primary`):** ปุ่ม Monochrome คอนทราสต์สูง โหมดมืดพื้นขาวตัวอักษรดำ (`dark:bg-white dark:text-neutral-950`) โหมดสว่างพื้นดำตัวอักษรขาว (`bg-neutral-900 text-white`) ขอบมน `rounded-xl`
  - **Search / Scanner Bar (`.owui-pill-input`):** ช่องค้นหาหลักเหนือตารางใช้ทรงแคปซูลมน `rounded-2xl` คล้ายช่อง Prompt ของ Open WebUI
- **ฟอนต์และการแสดงตัวเลข (Typography):**
  - ข้อความทั่วไป: `Inter` + `Noto Sans Thai`
  - รหัสอ้างอิง (`SKU`, `Barcode`, `Bin Code`, `Lot Number`, `Doc No`): ใช้ `font-mono` (`JetBrains Mono`) เสมอ
  - จำนวนสต็อกและจำนวนเงิน: ต้องใส่คลาส `tabular-nums` เสมอเพื่อให้หลักตัวเลขตรงแนวเดียวกันในตาราง
- **การใช้สีสถานะ (Semantic Accents):**
  หลีกเลี่ยงสีฉูดฉาดในโครงสร้างหลัก ใช้สีเฉพาะกับ Badge สถานะที่สื่อความหมายเท่านั้น (`emerald` = ปกติ/รับเข้า, `amber` = สต็อกต่ำ/ใกล้หมดอายุ/เบิกออก, `sky` = โอนย้าย/คุมล็อต, `red` = หมดอายุ/ข้อผิดพลาด)
