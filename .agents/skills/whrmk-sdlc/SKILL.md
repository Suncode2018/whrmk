---
name: whrmk-sdlc
description: >-
  มาตรฐานกระบวนการพัฒนาซอฟต์แวร์ (SDLC) สถาปัตยกรรมระบบ กฎความถูกต้องของสต็อก (FEFO & Atomic Ledger)
  และระบบดีไซน์ Open WebUI สำหรับโปรเจกต์คลังสินค้า WHRMK ใช้ Skill นี้ทุกครั้งเมื่อต้องวางแผนฟีเจอร์ใหม่
  แก้ไขโครงสร้างฐานข้อมูล พัฒนา FastAPI API หรือหน้าจอ React ตรวจสอบคุณภาพโค้ด และเตรียม Deploy ขึ้น Production
---

# WHRMK SDLC Skill (Warehouse Management System)

Skill นี้เป็นคู่มือปฏิบัติการหลัก (Runbook) สำหรับการออกแบบ พัฒนา ทดสอบ และปล่อยระบบจัดการคลังสินค้า **WHRMK** ให้เป็นไปตามมาตรฐานเดียวกันทั้งระบบ

---

## 1. การเลือกอ่านเอกสารอ้างอิง (Progressive Disclosure)

เพื่อประหยัด Context ให้เปิดอ่านเฉพาะไฟล์ใน `references/` ที่เกี่ยวข้องกับงานที่กำลังทำอยู่:

| ขั้นตอนงาน (SDLC Phase) | เมื่อใดที่ต้องเปิดอ่าน | เอกสารอ้างอิง |
| :--- | :--- | :--- |
| **1. ออกแบบ & สถาปัตยกรรม** | วางแผนโมดูลใหม่ เพิ่มตารางฐานข้อมูล ปรับสิทธิ์ผู้ใช้ หรือออกแบบหน้าจอสไตล์ Open WebUI | [design-architecture.md](./references/design-architecture.md) |
| **2. ลงมือพัฒนาโค้ด** | เขียน/แก้ไขโค้ด FastAPI (`backend/`) หรือ React + Tailwind (`frontend/`) และการจัดการแพ็กเกจ | [development-standards.md](./references/development-standards.md) |
| **3. ทดสอบ & เตรียม Release** | รันตรวจสอบความถูกต้องก่อนส่งมอบ ย้ายจาก SQLite ไป PostgreSQL หรือตั้งค่า Docker / Cloud | [testing-release.md](./references/testing-release.md) |
| **4. ความปลอดภัยขึ้นเว็บจริง** | ตั้งค่าความปลอดภัยสำหรับ `www.whrmk.co.th` & `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย` (Punycode, SSL, CORS, Auth, Rate Limit, OWASP) | [../whrmk-security/SKILL.md](../whrmk-security/SKILL.md) |

*(สำหรับนักพัฒนาที่เป็นมนุษย์ ดูตัวอย่างการสั่งงาน Agent ได้ที่ [USAGE.md](./USAGE.md))*

---

## 2. กฎเหล็กของระบบที่ห้ามละเมิด (Core System Invariants)

1. **ห้ามแก้ยอดสต็อกตรงๆ (Immutable Ledger Rule):**
   ยอดคงเหลือในตาราง `stock_balances` ต้องเปลี่ยนแปลงผ่านการสร้างเอกสารใน `app/services/stock_service.py` (`create_stock_transaction`) เท่านั้น ห้ามเขียน API แก้ฟิลด์ `quantity` โดยไม่ผ่าน `stock_transactions` เด็ดขาด
2. **ป้องกันสต็อกติดลบ & จัดสรรแบบ FEFO:**
   รายการ `OUTBOUND` และ `TRANSFER` ต้องตรวจสอบยอดคงเหลือระดับ `(product_id, location_id, lot_number)` ก่อนตัดยอดเสมอ และเรียงลำดับแนะนำล็อตที่วันหมดอายุใกล้ที่สุดก่อน (**FEFO — First Expired, First Out**)
3. **ขอบเขตสิทธิ์การใช้งาน (RBAC):**
   - `admin`: จัดการข้อมูลหลัก (Master Data รวมถึง `clients`, `products`, `users`), สร้าง/ลบใบงานผลิต (`orders`), แก้ `target_qty`/`due_date`/`priority` และทำรายการ `ADJUSTMENT` ได้
   - `staff`: ดูข้อมูล, ค้นหา/สแกนบาร์โค้ด, ทำรายการ `INBOUND`, `OUTBOUND`, `TRANSFER`, อัปเดตขั้นตอน/`delivered_qty`/`note` และเพิ่มไทม์ไลน์ (Milestone) ในใบงานผลิต (`orders`) ได้เท่านั้น
4. **เอกลักษณ์ UI สไตล์ Open WebUI:**
   ค่าเริ่มต้นเป็น **Light mode** (`#f9f9f9` Sidebar, `#ffffff` Workspace/Card/Modal; สามารถสลับเป็น Dark mode `#0d0d0d` / `#171717` / `#212121` ได้ใน `ThemeContext.tsx`) ใช้คลาสมาตรฐาน `.owui-*` ใน `frontend/src/index.css` และใส่ `tabular-nums` กับตัวเลขสต็อก/ราคาทุกจุด
5. **ความเข้ากันได้ของฐานข้อมูล (SQLite -> PostgreSQL):**
   ห้ามเขียน Raw SQL ที่ผูกติดกับ SQLite เท่านั้น ให้ใช้ `SQLModel` / `SQLAlchemy` เพื่อให้สลับ `DATABASE_URL` ไปยัง PostgreSQL บน Production ได้ทันที

---

## 3. ลำดับการทำงานมาตรฐาน (Standard SDLC Workflow)

เมื่อได้รับโจทย์เพิ่มฟีเจอร์หรือแก้ไขระบบ ให้ปฏิบัติตามลำดับดังนี้:

1. **วิเคราะห์ผลกระทบ (Impact Check):**
   อ่าน [design-architecture.md](./references/design-architecture.md) เพื่อตรวจสอบว่ากระทบ Schema, สิทธิ์ `admin`/`staff` หรือกฎการตัดสต็อกหรือไม่ หากเป็นฟีเจอร์ใหญ่ให้สรุปแผนให้ผู้ใช้ยืนยันก่อนเริ่มเขียนโค้ด
2. **พัฒนาตามมาตรฐานโปรเจกต์ (Implementation):**
   อ่าน [development-standards.md](./references/development-standards.md)
   - ฝั่ง Backend: รันคำสั่งผ่าน `backend\.venv\Scripts\python.exe` หรือ `pip.exe` เสมอ (ห้าม `pip install` แบบ Global) และอัปเดต `backend\requirements.txt` ทุกครั้งที่เพิ่มไลบรารี
   - ฝั่ง Frontend: ใช้ `npm.cmd` (หลีกเลี่ยงปัญหา PowerShell Execution Policy กับ `npm.ps1`), อัปเดต Type ใน `frontend/src/types/index.ts` และสั่ง `invalidateQueries` ให้ครบทุก Query Key ที่เกี่ยวข้อง
3. **ตรวจสอบคุณภาพก่อนจบงาน (Verification Gate):**
   ทำตามขั้นตอนใน [testing-release.md](./references/testing-release.md) ทุกครั้งก่อนรายงานผล:
   - ทดสอบ Import และ Logic ของ Backend API
   - รัน `npm.cmd run build` ในโฟลเดอร์ `frontend` เพื่อยืนยันว่า `tsc -b` และ `vite build` ผ่าน 100% โดยไม่มี Error
