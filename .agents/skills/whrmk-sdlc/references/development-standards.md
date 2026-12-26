# มาตรฐานการพัฒนาโค้ด (Development Standards Reference)

เอกสารนี้กำหนดข้อตกลงในการเขียนโค้ดทั้งฝั่ง **Backend (FastAPI)** และ **Frontend (React + TypeScript + Tailwind)** รวมถึงขั้นตอนมาตรฐานเมื่อต้องเพิ่มฟีเจอร์ใหม่ในโปรเจกต์ **WHRMK**

---

## 1. มาตรฐานฝั่ง Backend (`backend/`)

### การจัดการ Python Environment (Windows)
- ใช้ Virtual Environment ที่ `backend\.venv` เสมอ **ห้ามรัน `pip install` แบบ Global เด็ดขาด**
- เรียกใช้งานผ่าน Path เต็มทุกครั้ง:
  - รันสคริปต์: `backend\.venv\Scripts\python.exe ...`
  - ติดตั้งแพ็กเกจ: `backend\.venv\Scripts\pip.exe install <package>`
  - บันทึกรายการแพ็กเกจทุกครั้งหลังติดตั้ง:
    ```powershell
    backend\.venv\Scripts\pip.exe freeze | Out-File -Encoding utf8 backend\requirements.txt
    ```

### โครงสร้าง API & Database Rules
1. **Prefix & Naming:** ทุก Endpoint ต้องขึ้นต้นด้วย `/api/...` (เช่น `/api/products`, `/api/stock/transactions`) เพื่อให้ตรงกับ Proxy ของ Vite
2. **แยก Model และ Schema ชัดเจน:**
   - ตารางใน `app/models/entities.py` ใช้สำหรับ ORM (`table=True`)
   - ข้อมูลขาเข้าและขาออกของ API ต้องนิยามเป็น Pydantic Schema ใน `app/schemas/api_schemas.py` (`*Create`, `*Update`, `*Read`) ห้ามคืนค่า `User.password_hash` ออกทาง API เด็ดขาด
3. **การตรวจสิทธิ์ด้วย Dependency Injection:**
   - Endpoint ทั่วไปสำหรับผู้ใช้ที่ล็อกอินแล้ว: `current_user: Annotated[User, Depends(get_current_user)]`
   - Endpoint สำหรับแก้ไขข้อมูลหลัก / ผู้ใช้ / ปรับยอดสต็อก: `_admin: Annotated[User, Depends(require_admin)]`
4. **Database Transaction & Error Handling:**
   - การบันทึกข้อมูลที่กระทบหลายแถว (เช่น หัวเอกสาร + รายการย่อย + ยอดคงเหลือ) ต้องใช้ `session.flush()` เพื่อเอา ID ระหว่างทาง และเรียก `session.commit()` เพียงครั้งเดียวเมื่อผ่านการตรวจสอบครบทุกแถวแล้วเท่านั้น
   - ข้อความ `detail` ใน `HTTPException` ควรเขียนเป็น **ภาษาไทยที่เข้าใจง่าย** พร้อมระบุรหัส `SKU` หรือลำดับแถวที่มีปัญหา เพื่อให้แสดงบน Banner ฝั่งหน้าบ้านได้ทันที
5. **รองรับทั้ง SQLite และ PostgreSQL และความปลอดภัยของ `.env`:**
   - ใช้ `SQLModel` (`select`, `or_`, `func.coalesce`, `func.sum`) แทนการเขียน SQL เฉพาะของ SQLite
   - ใช้ `datetime.now(timezone.utc)` สำหรับ Timestamp ทั้งหมด
   - การโหลด `.env` ใน `app/core/config.py` ต้องระบุ `dotenv_path` ชี้เฉพาะ `backend/.env` เท่านั้น (ห้ามให้ `load_dotenv()` ไต่ขึ้นไปอ่านไฟล์นอกโปรเจค)
   - การเพิ่มคอลัมน์ใหม่บนฐานข้อมูลเดิมให้ใส่ไว้ใน `app/core/database.py::_ensure_additive_migrations()` และสคริปต์นำเข้าข้อมูล (เช่น `app/scripts/import_catalog_2026.py`) ต้องทำงานแบบ Idempotent (รันซ้ำไม่สร้างข้อมูลซ้ำ)

---

## 2. มาตรฐานฝั่ง Frontend (`frontend/`)

### คำสั่ง NPM บน Windows PowerShell
- เรียกใช้ `npm.cmd` แทน `npm` เสมอ (เช่น `Set-Location frontend; npm.cmd run build`) เพื่อหลีกเลี่ยงข้อจำกัด PowerShell Execution Policy กับไฟล์ `npm.ps1`

### การเรียก API & การจัดการ State (TanStack Query)
1. **ใช้ `apiFetch<T>` จาก `src/api/client.ts` เท่านั้น:**
   - แนบ `Authorization: Bearer <token>` ให้อัตโนมัติ
   - แปลงข้อความ `detail` จาก FastAPI เป็น `Error` message ภาษาไทยให้พร้อมแสดงผล
   - หากได้รับ `401 Unauthorized` จะล้าง Token และส่ง Event `whrmk:unauthorized` เพื่อพากลับหน้า Login อัตโนมัติ
2. **การสั่ง `invalidateQueries` หลังแก้ไขข้อมูล (Cache Sync Matrix):**
   - เมื่อสร้างเอกสารสต็อก (`POST /api/stock/transactions`): ต้อง invalidate `['stock-balances']`, `['stock-balances-all']`, `['products']`, `['products-active']`, `['dashboard-summary']`, `['transactions']`
   - เมื่อเพิ่ม/แก้สินค้า: ต้อง invalidate `['products']`, `['products-active']`, `['categories']`, `['dashboard-summary']`
   - เมื่อเพิ่ม/แก้คลังหรือชั้นวาง: ต้อง invalidate `['warehouses']`, `['locations']`, `['locations-active']`
   - เมื่อเพิ่ม/แก้แบรนด์ลูกค้า (`clients`): ต้อง invalidate `['clients']`, `['clients-list']`, `['dashboard-summary']`
   - เมื่อเพิ่ม/แก้/ลบใบงานผลิต (`orders`) หรือเพิ่ม Milestone: ต้อง invalidate `['orders']`, `['clients']`, `['dashboard-summary']`

### มาตรฐานคอมโพเนนต์และ UX คลังสินค้า
- ใช้คลาส CSS มาตรฐานจาก `src/index.css`: `.owui-card`, `.owui-pill-input`, `.owui-input`, `.owui-btn-primary`, `.owui-btn-secondary`, `.owui-btn-ghost`, `.owui-table-th`, `.owui-table-td`
- ใช้คอมโพเนนต์ `<Modal />` จาก `src/components/Modal.tsx` สำหรับฟอร์มเพิ่ม/แก้ไขข้อมูล (รองรับกด `Esc` เพื่อปิดอัตโนมัติ)
- การส่งออกรายงานเป็นไฟล์ CSV ต้องเรียกใช้ `exportToCsv()` จาก `src/utils/format.ts` เสมอ (มี `\uFEFF` UTF-8 BOM ในตัว ทำให้เปิดภาษาไทยใน Microsoft Excel ได้ไม่เพี้ยน)

---

## 3. ขั้นตอนมาตรฐานในการเพิ่มโมดูลใหม่ (End-to-End Feature Recipe)

1. **Model:** เพิ่มคลาส `SQLModel` ใน `backend/app/models/entities.py`
2. **Schema:** เพิ่ม `*Create`, `*Update`, `*Read` ใน `backend/app/schemas/api_schemas.py`
3. **Service / Router:** สร้าง Logic ใน `backend/app/services/` (ถ้าซับซ้อน) และสร้าง Router ใน `backend/app/routers/` พร้อมผูก `get_current_user` / `require_admin`
4. **Register Router:** นำ Router ไปลงทะเบียนด้วย `app.include_router(...)` ใน `backend/app/main.py`
5. **TypeScript Types:** เพิ่ม Interface ที่ตรงกับ `*Read` / `*Create` ใน `frontend/src/types/index.ts`
6. **UI Page & Navigation:** สร้างหน้าจอใน `frontend/src/pages/` เพิ่ม `<Route>` ใน `frontend/src/App.tsx` และเพิ่มรายการเมนูใน `NAV_ITEMS` ของ `frontend/src/components/AppLayout.tsx`
