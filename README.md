# WHRMK — ระบบจัดการคลังสินค้า (Open WebUI Theme)

ระบบจัดการคลังสินค้า (Warehouse Management System) ออกแบบด้วยโทนสีและโครงสร้างมินิมอลสไตล์ **Open WebUI** รองรับทั้งโหมดมืด (Dark) และโหมดสว่าง (Light)

## สถาปัตยกรรม (Tech Stack)
- **Frontend:** React 18 + Vite + TypeScript + Tailwind CSS + TanStack Query + Lucide Icons
- **Backend:** Python FastAPI + SQLModel (SQLAlchemy + Pydantic) + JWT Authentication (`PyJWT` + `bcrypt`)
- **Database:** SQLite (`backend/whrmk.db` พร้อมใช้งานทันที) และรองรับการสลับ `DATABASE_URL` ไปยัง PostgreSQL ได้ทันที

## ฟีเจอร์หลัก
1. **ระบบยืนยันตัวตน & สิทธิ์การใช้งาน (JWT Auth):** แบ่งบทบาท `Admin` และ `Staff`
2. **รองรับหลายคลังสินค้า & โซนชั้นวาง:** จัดการ `Warehouse` -> `Zone` & `Bin Code`
3. **ข้อมูลสินค้า & บาร์โค้ด:** รหัส SKU, Barcode, หมวดหมู่, คู่ค้าหลัก, ต้นทุน/ราคาขาย, Min Stock และการบังคับคุม Lot/วันหมดอายุ
4. **ระบบปฏิบัติการสต็อก & FEFO:**
   - รับสินค้าเข้า (`INBOUND`) พร้อมระบุคู่ค้า เลข Lot วันหมดอายุ และต้นทุน
   - เบิกสินค้าออก (`OUTBOUND`) พร้อมระบบ **จัดสรรล็อตอัตโนมัติตามวันหมดอายุ (FEFO - First Expired, First Out)** และช่องสแกนบาร์โค้ดด่วน
   - โอนย้ายระหว่างชั้นวาง/ข้ามคลัง (`TRANSFER`)
   - ปรับปรุงยอดจากการตรวจนับจริง (`ADJUSTMENT` สำหรับ Admin)
5. **รายงาน & ตรวจสอบย้อนหลัง:** Dashboard สรุปมูลค่าคลัง แจ้งเตือนสต็อกต่ำกว่าเกณฑ์ & ล็อตใกล้หมดอายุ พร้อมส่งออกไฟล์ **CSV (รองรับภาษาไทยบน Excel)**

---

## วิธีรันใช้งานในเครื่อง (Local Development)

### 1. รัน Backend API (พอร์ต `8000`)
```powershell
cd c:\code\whrmk\backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```
- API Docs (Swagger UI): http://127.0.0.1:8000/docs

### 2. รัน Frontend Web App (พอร์ต `5173`)
เปิด Terminal อีกหน้าต่าง:
```powershell
cd c:\code\whrmk\frontend
npm.cmd run dev
```
- เปิดเว็บแอปที่: http://localhost:5173

---

## บัญชีผู้ใช้งานเริ่มต้น (Seed Accounts)
| บทบาท | Username | Password | สิทธิ์การใช้งาน |
| :--- | :--- | :--- | :--- |
| **ผู้ดูแลระบบ (Admin)** | `admin` | `admin123` | จัดการข้อมูลหลักทั้งหมด, ปรับปรุงยอดสต็อก (Adjustment), จัดการผู้ใช้งาน |
| **เจ้าหน้าที่คลัง (Staff)** | `staff` | `staff123` | ดูภาพรวม, ค้นหา/สแกนบาร์โค้ด, รับสินค้าเข้า, เบิกออก, โอนย้ายชั้นวาง |
