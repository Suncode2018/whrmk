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
  - `app/routers/`: แยก Endpoint ตามโดเมน (`auth_users`, `warehouses`, `suppliers`, `products`, `stock`)
- **`frontend/` (พอร์ต `5173`):** React 18 + Vite 6 + TypeScript + Tailwind CSS v3 + TanStack Query v5 + Lucide Icons
  - ช่วงพัฒนาในเครื่อง Vite จะ Proxy `/api/*` ไปยัง `http://127.0.0.1:8000` อัตโนมัติ (ตั้งค่าใน `vite.config.ts`)
  - บน Production สามารถกำหนด `VITE_API_BASE_URL` เพื่อชี้ไปยังโดเมนของ Backend ได้โดยไม่ต้องแก้โค้ด

---

## 2. โครงสร้างตารางฐานข้อมูลหลัก (Core Entities)

| ตาราง (`__tablename__`) | หน้าที่หลัก | คีย์และข้อจำกัดสำคัญ (Constraints) |
| :--- | :--- | :--- |
| `users` | บัญชีผู้ใช้งานระบบ | `username` (Unique), `role` (`"admin"` \| `"staff"`), `is_active` |
| `warehouses` | คลังสินค้าหลัก | `code` (Unique เช่น `WH-BKK`), รองรับหลายคลังพร้อมกัน |
| `locations` | โซนและรหัสชั้นวางย่อย | ผูก `warehouse_id`, Unique คู่ `(warehouse_id, bin_code)` |
| `suppliers` | ข้อมูลคู่ค้า/ผู้ขาย | `code` (Unique), อ้างอิงในสินค้าและใบรับสินค้าเข้า |
| `categories` | หมวดหมู่สินค้า | `name` (Unique), ห้ามลบหมวดหมู่ที่ยังมีสินค้าผูกอยู่ |
| `products` | ข้อมูลสินค้า (Master SKU) | `sku` (Unique), `barcode` (Unique Optional), `min_stock_level`, `track_lot_expiry` |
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
