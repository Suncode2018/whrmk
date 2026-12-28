---
name: whrmk-database-design
description: มาตรฐานการออกแบบฐานข้อมูลแบบ LEAN (Single Source of Truth, Additive Migration, Right-Sized Indexes, Soft-Disable) และความพร้อมสำหรับ SQLite (Local) ↔ PostgreSQL (Production) สำหรับระบบคลังสินค้า WHRMK69
---

# WHRMK69 LEAN Database Design & SQLite ↔ PostgreSQL Readiness

ใช้ Skill นี้ทุกครั้งเมื่อออกแบบตารางใหม่, เพิ่มคอลัมน์หรือ migration ใน [database.py](file:///c:/code/whrmk/backend/app/core/database.py), แก้ไข Model ใน [entities.py](file:///c:/code/whrmk/backend/app/models/entities.py), ตรวจ Index/Constraint, หรือเตรียมสลับฐานข้อมูลขึ้น Server (**PostgreSQL**)

## 1. 5 หลัก LEAN Database Design
1. **ไม่สร้างตารางเผื่ออนาคต (No Speculative Tables):**
   - สร้างตารางเฉพาะ Entity หลักที่ต้อง Query/Join จริง (เช่น `inbound_orders`, `inbound_order_lines`, `inbound_receipts`)
   - ข้อมูลตั้งค่าส่วนบุคคลที่ไม่ต้อง Join (เช่น `pinned_menus`, `theme`, `search_history`) ให้รวมเก็บใน **JSON คอลัมน์เดียว** (`users.ui_preferences`) แทนการแตกหลายตาราง
   - หลีกเลี่ยงตารางเชื่อมโยงแบบบังคับที่ขวางการทำงานหน้างานหากยังไม่มีข้อกำหนดทางธุรกิจชัดเจน
2. **Single Source of Truth & Immutable Ledger:**
   - ยอดคงเหลือปัจจุบันอยู่ที่ `stock_balances` **เพียงจุดเดียว** — ห้ามเก็บยอดสต็อกซ้ำไว้ใน `products` หรือหัวเอกสาร
   - ประวัติเคลื่อนไหวอยู่ที่ `stock_transactions` + `stock_transaction_items` (เขียนเพิ่มเท่านั้น ไม่แก้/ลบย้อนหลัง)
3. **Additive-Only Safe Migrations:**
   - ขยายโครงสร้างบนฐานข้อมูลเดิมด้วย `_ensure_additive_migrations()` ใน [database.py](file:///c:/code/whrmk/backend/app/core/database.py) โดยเพิ่มเฉพาะคอลัมน์ที่เป็น nullable หรือมี `DEFAULT` (เช่น `qty_decimals`, `ui_preferences`)
   - ห้าม `DROP TABLE` หรือเปลี่ยนชนิดคอลัมน์ที่ทำให้ข้อมูลจริงสูญหายโดยไม่ได้รับอนุมัติและสำรองข้อมูลก่อน
4. **Index & Constraint เท่าที่ใช้จริง (Right-Sized Constraints):**
   - สร้าง `INDEX` เฉพาะคอลัมน์ที่ใช้ใน `WHERE`, `JOIN`, หรือ `ORDER BY` จริงเท่านั้น
   - ใช้ DB Constraint เป็นเกราะป้องกันชั้นสุดท้าย: `CHECK(quantity >= 0)`, `UNIQUE(sku)`, `UNIQUE(barcode)`, `UNIQUE(request_id)` (กันรับ/จ่ายเบิ้ล), `UNIQUE(warehouse_id, bin_code)` และเปิด `PRAGMA foreign_keys=ON` บน SQLite
5. **Soft-Disable แทน Hard `DELETE`:**
   - ข้อมูลหลัก (`products`, `suppliers`, `clients`, `warehouses`, `locations`, `users`) ใช้ `is_active = False` แทนการลบแถว เพื่อรักษาความถูกต้องของเอกสารและประวัติสต็อกย้อนหลัง

## 2. กฎ Dual-Database (SQLite Local ↔ PostgreSQL Production)
- **Dialect Neutrality:** ใช้ SQLModel / SQLAlchemy เป็นหลัก; เลี่ยงคำสั่งเฉพาะ SQLite (เช่น `PRAGMA`, `sqlite_master`) นอกบล็อก `if is_sqlite:`
- **Case-Insensitive Search:** ใช้ `.ilike(escaped, escape="\\")` ควบคู่ `_escape_like()` เพื่อให้ทำงานตรงกันทั้ง SQLite และ PostgreSQL
- **ชนิดข้อมูลกลางสำหรับ Additive SQL:** ใช้ `INTEGER`, `VARCHAR(N)`, `TEXT`, `DATE`, `TIMESTAMP`, `REAL` ที่รองรับทั้ง SQLite และ PostgreSQL
- **Row-Level Locking:** ธุรกรรมตัด/โอนสต็อกใน [stock_service.py](file:///c:/code/whrmk/backend/app/services/stock_service.py) ต้องเรียก `_select_balance(..., lock=True)` ซึ่งเปิด `SELECT ... FOR UPDATE` อัตโนมัติเมื่อ `not is_sqlite` (PostgreSQL) เพื่อกัน Race Condition
- **สลับผ่าน `.env` เท่านั้น:** ตั้งค่า `DATABASE_URL` แบบ `postgresql+psycopg://<user>:<pass>@<host>:5432/<db>` ในไฟล์ `.env` บน Server — ห้าม hardcode หรือ commit credential (อ้างอิง [AGENTS.md](file:///c:/code/whrmk/AGENTS.md))

## 3. PostgreSQL Production Go-Live Checklist
ก่อนสลับขึ้น **PostgreSQL** (โลโก้ช้าง) บน Server:
1. สร้างบัญชีฐานข้อมูลแบบสิทธิ์เท่าที่ใช้จริง (Least Privilege — ไม่ใช้ superuser ในแอป)
2. บังคับเชื่อมต่อผ่าน **TLS/SSL** (`sslmode=require`) เมื่อฐานข้อมูลอยู่นอกเครื่องเดียวกัน
3. ทดสอบรัน `init_db()` + `_ensure_additive_migrations()` บน PostgreSQL ว่าง/สำเนาจริงก่อนใช้งาน
4. ตั้งรอบสำรองข้อมูลอัตโนมัติ (`pg_dump` หรือ Snapshot ของ Managed Cloud) และทดสอบกู้คืนอย่างน้อย 1 ครั้ง
5. ตรวจสอบว่าไม่มีไฟล์ `*.db`, `.env`, หรือข้อมูลลูกค้าจริงถูก commit ขึ้น GitHub (ใช้ตัวอย่างสังเคราะห์เท่านั้นในเอกสาร/Skill เช่น `DEMO-001`)

## 4. Skill ที่เกี่ยวข้อง
- ธุรกรรมสต็อก & `DAMAGE` Guard: [whrmk-stock-safety](file:///c:/code/whrmk/.agents/skills/whrmk-stock-safety/SKILL.md)
- กรอบออกแบบ LEAN + ความปลอดภัย 3 ชั้น: [whrmk-lean-secure-design](file:///c:/code/whrmk/.agents/skills/whrmk-lean-secure-design/SKILL.md)
- ความปลอดภัยระดับ Production: [whrmk-security](file:///c:/code/whrmk/.agents/skills/whrmk-security/SKILL.md)
