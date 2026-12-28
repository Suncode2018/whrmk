# WHRMK69 — ระบบจัดการคลังสินค้า (Open WebUI Theme)

ระบบจัดการคลังสินค้า (Warehouse Management System) ออกแบบด้วยโทนสีและโครงสร้างมินิมอลสไตล์ **Open WebUI** รองรับ **3 ธีม** (`Light`, `Blue`, `Dark`) พร้อมซิงค์ธีมและเมนูปักหมุดผูกกับบัญชีผู้ใช้ข้ามเครื่อง

## สถาปัตยกรรม (Tech Stack)
- **Frontend:** React 18 + Vite + TypeScript + Tailwind CSS + TanStack Query + Lucide Icons
- **Backend:** Python FastAPI + SQLModel (SQLAlchemy + Pydantic) + JWT Authentication (`PyJWT` + `bcrypt`)
- **Database:** SQLite (`backend/whrmk.db` พร้อมใช้งานทันที) และรองรับการสลับ `DATABASE_URL` ไปยัง PostgreSQL ได้ทันที

## ฟีเจอร์หลัก
1. **ระบบยืนยันตัวตน & สิทธิ์การใช้งาน (JWT Auth):** แบ่งบทบาท `Admin` และ `Staff` พร้อมสิทธิ์รายเมนูและซิงค์เมนูปักหมุด + ลำดับ + ธีมข้ามเครื่อง
2. **รองรับหลายคลังสินค้า & โซนชั้นวาง:** จัดการ `Warehouse` -> `Zone` & `Bin Code`
3. **ข้อมูลสินค้า & บาร์โค้ด:** รหัส SKU แบบไฮบริด (Auto-Generate ต่อจาก `T18888/T28888/T38888/T48888/T58888` หรือกำหนดเองได้), รหัสรอง (`alt_codes`), Barcode, หมวดหมู่, คู่ค้าหลัก, ต้นทุน/ราคาขาย, Min Stock, ตั้งค่าทศนิยมจำนวน (`0–4` ตำแหน่ง) รายสินค้า, โครงสร้างหน่วย 4 ชั้น + Ti×Hi, รูปสินค้าหลายรูป และบังคับคุม Lot/วันหมดอายุ
4. **ระบบปฏิบัติการสต็อก & FEFO:**
   - รับสินค้าเข้า 2 ขั้นตอน (`/receiving`) พร้อมระบุคู่ค้า เลข Lot วันหมดอายุ และต้นทุน
   - จัดเก็บขึ้นชั้นวาง (`/putaway`), เบิกผลิต (`/production-issue`), เบิกจ้างผลิต (`/outsource-issue`), จัดส่ง (`/dispatch`) พร้อมระบบ **FEFO** และสแกนบาร์โค้ด/รหัสรอง
   - โอนย้ายระหว่างชั้นวาง/ข้ามคลัง (`/transfer`), รับคืน/กักกัน (`/returns`)
   - ปรับปรุงยอดจากการตรวจนับจริง (`/cycle-count` สำหรับ Admin)
5. **รายงาน & ตรวจสอบย้อนหลัง:** สรุปสถานะคลัง แจ้งเตือนสต็อกต่ำกว่าเกณฑ์ & ล็อตใกล้หมดอายุ ประวัติสต็อกพร้อมตารางขยายรายละเอียด Lot และส่งออกไฟล์ **CSV (รองรับภาษาไทยบน Excel)**

---

## วิธีรันใช้งานในเครื่องผ่าน IDE (Local Development)

เปิด **Terminal 2 แท็บ** ใน IDE (แนะนำ PowerShell) แล้วรันแยกกัน:

### 1. แท็บที่ 1 — Backend API (พอร์ต `8000`)
```powershell
cd c:\code\whrmk\backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```
- API Docs (Swagger UI): http://127.0.0.1:8000/docs

### 2. แท็บที่ 2 — Frontend Web App (พอร์ต `5173`)
```powershell
cd c:\code\whrmk\frontend
npm.cmd run dev
```
- เปิดเว็บแอปที่: http://localhost:5173

> **หมายเหตุ:**
> - ถ้า Terminal ใน IDE ใช้ **Command Prompt (`cmd`)** สามารถตัด `.\` หน้าคำสั่ง Backend ออก หรือใช้ `npm run dev` ได้เลย
> - กด `Ctrl + C` ในแต่ละแท็บเมื่อต้องการหยุดเซิร์ฟเวอร์
> - หากขึ้น `port already in use` แปลว่ามีเซิร์ฟเวอร์เดิมเปิดอยู่แล้ว ให้ปิดตัวเดิมก่อนหรือเปลี่ยนพอร์ต

---

## บัญชีผู้ใช้งานเริ่มต้น (Seed Accounts)
| บทบาท | Username | Password | สิทธิ์การใช้งาน |
| :--- | :--- | :--- | :--- |
| **ผู้ดูแลระบบ (Admin)** | `admin` | `admin123` | จัดการข้อมูลหลักทั้งหมด, ปรับปรุงยอดสต็อก (Adjustment), จัดการผู้ใช้งาน |
| **เจ้าหน้าที่คลัง (Staff)** | `staff` | `staff123` | ดูภาพรวม, ค้นหา/สแกนบาร์โค้ด, รับสินค้าเข้า, เบิกออก, โอนย้ายชั้นวาง |
