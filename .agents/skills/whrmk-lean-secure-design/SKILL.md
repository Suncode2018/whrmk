---
name: whrmk-lean-secure-design
description: กรอบออกแบบและวางแผนงาน (Design & Dev/Test Planning) แบบ LEAN + Security-by-Design ครบทั้ง 3 ชั้น (UX/UI · Frontend · Backend/DB) สำหรับระบบคลังสินค้า WHRMK69 ใช้ Skill นี้ทุกครั้งก่อนออกแบบฟีเจอร์ใหม่ ปรับโครงสร้าง UX/UI หรือเขียนแผนพัฒนาและทดสอบ
---

# WHRMK69 LEAN & Secure Design Planning

ใช้ Skill นี้ทุกครั้งในขั้นตอน **ออกแบบ (Design)** และ **วางแผนพัฒนา/ทดสอบ (Dev & Test Plan)** ก่อนลงมือเขียนโค้ด เพื่อให้ทุกฟีเจอร์เล็ก กระชับ ดูแลง่าย และปลอดภัยตั้งแต่ออกแบบ

## 1. หลักคิด LEAN ทั้ง Frontend & Backend
ก่อนเสนอแผนให้เช็กคำถาม 4 ข้อนี้เสมอ:
1. **แก้เฉพาะจุดที่จำเป็น:** แตะไฟล์ให้น้อยที่สุด หากเป็นงาน UI/State ให้พยายามจบที่ Frontend (`0` Backend change, `0` DB migration)
2. **ใช้ของเดิมซ้ำก่อนสร้างใหม่:**
   - **Backend:** ต่อยอด JSON preferences ใน `users.ui_preferences` สำหรับค่าการตั้งค่า UI รายผู้ใช้, ใช้ `stock_service.py` เป็นทางเดียวที่แก้ยอดสต็อก, ใช้ `log_security_event()` เดิมสำหรับ Audit
   - **Frontend:** ใช้ `Modal`, `SearchHistoryDropdown`, `useSearchHistory`, `format.ts`, `exportToCsv`, `MENU_GROUP_ORDER` ที่มีอยู่แล้ว — ห้ามเพิ่ม dependency ใหม่ถ้าไม่จำเป็นจริง
3. **Zero UI Clutter:** ไม่แสดงข้อมูลซ้ำซ้อนระหว่าง Sidebar/Grid/Header, ย่อส่วนที่ไม่ได้ใช้บ่อยไว้เป็นค่าเริ่มต้น, ใช้ค่าเริ่มต้นที่ฉลาด (Auto Default) แต่เปิดให้ผู้ใช้แก้ไขเองได้เมื่อจำเป็น
4. **ไม่เพิ่มตาราง/ขั้นตอนบังคับเกินจริง:** หลีกเลี่ยงตารางเชื่อมโยงแบบบังคับที่ทำให้พนักงานหน้างานทำงานสะดุด ถ้ายังไม่มีความจำเป็นทางธุรกิจจริง

## 2. Security-by-Design 3 ชั้น (ต้องตรวจครบทุกแผน)

### ชั้นที่ 1 — UX / UI (ป้องกันความผิดพลาดจากผู้ใช้งาน)
- **Semantic Color Separation:** แยกสีให้ตรงความหมายเสมอ — **แดง** = อันตราย/หมดอายุ/งานด่วน/ยกเลิก, **ส้ม (`orange-500`)** = ปักหมุด, **อำพัน (`amber-*`)** = แจ้งเตือน/สต็อกต่ำ, **เขียว (`emerald-*`)** = ปกติ/สำเร็จ *(ห้ามใช้สีแดงกับของทั่วไปจนผู้ใช้ชินและมองข้ามแจ้งเตือนจริง)*
- **Accident Guards:** รองรับ `numericScrollGuard` (กันล้อเมาส์เปลี่ยนตัวเลข), ยืนยันก่อนทำรายการลบ/ยกเลิก/ปรับยอด, และซ่อนปุ่มที่ผู้ใช้ไม่มีสิทธิ์
- **Double-Submit & Idempotency:** ปุ่มบันทึกต้อง `disabled` ระหว่าง `isPending` และรายการรับ/จ่ายสต็อกหลายขั้นต้องแนบ `request_id` ป้องกันการกดซ้ำแล้วตัดสต็อก 2 รอบ
- **Display Label Rule:** แสดงรหัสประเภทบรรจุภัณฑ์ใน UI เป็น **`PK`** (ไม่ใช่ `PKG`) และเรียงหน่วยบรรจุจากเล็ก → ใหญ่

### ชั้นที่ 2 — Frontend (ความปลอดภัยฝั่งเบราว์เซอร์ & ข้อมูล)
- **Zero XSS:** ห้ามใช้ `dangerouslySetInnerHTML`, `innerHTML`, หรือ `eval(` เด็ดขาด
- **CSV Formula Guard:** ส่งออกไฟล์ CSV ผ่าน `exportToCsv` เท่านั้น (ป้องกัน Excel formula injection `= + - @`)
- **Signed Media URLs:** รูปสินค้า/รูป Lot ต้องเรียกผ่าน Signed URL ของ Backend — ห้ามเปิดโฟลเดอร์ไฟล์อัปโหลดตรงๆ
- **Untrusted Client:** การซ่อนปุ่มหรือ validate ใน React เป็นเพียง UX — ห้ามถือเป็นการป้องกันสิทธิ์หรือยอดสต็อกสุดท้าย

### ชั้นที่ 3 — Backend & Database (Zero-Trust & ความถูกต้องของสต็อก)
- **RBAC & Anti-IDOR:** บังคับ `require_permission(...)` / `require_admin` ทุก Endpoint และใช้ตัวตนจาก JWT `current_user` เท่านั้น (ห้ามรับ `user_id` หรือสิทธิ์จาก request body/query)
- **Atomic Stock Invariants:** ตรวจยอดคงเหลือ + Row Lock (`with_for_update()`), constraint `quantity >= 0`, บล็อก Lot หมดอายุ, บล็อก Staff นำออกจากโซน `DAMAGE` (`HTTP 403`), และบังคับ `qty_decimals` ใน Transaction เดียว
- **Input & Query Safety:** ตรวจชนิด/ขอบเขตด้วย Pydantic (`Field(ge=..., le=..., max_length=...)`), whitelist ค่าที่ยอมรับ (เช่น scopes/themes/paths), ใช้ SQLModel parameterized query + escape `% / _ / \` ทุกช่องค้นหา
- **Audit Trail:** บันทึก `log_security_event()` สำหรับ action สำคัญ (`STOCK_ADJUSTMENT`, `DAMAGE_REMOVE_DENIED`, `DAMAGE_STOCK_REMOVED`, `INBOUND_ORDER_CREATED`, `INBOUND_ORDER_CANCELLED`, ฯลฯ)
- **Local-only Business Data:** ปฏิบัติตาม [AGENTS.md](file:///c:/code/whrmk/AGENTS.md) — ใช้ตัวอย่างสังเคราะห์เท่านั้น (เช่น `DEMO-001`, `RCV-TEST`) และห้าม commit/push ข้อมูลลูกค้า/สต็อก/`.env`/`whrmk.db`

## 3. แม่แบบการนำเสนอแผน (Standard Plan Template)
เมื่อวางแผนฟีเจอร์ใหม่ ให้สรุปสั้น กระชับ ตามโครงสร้างนี้ก่อนเริ่มเขียนโค้ด:

```markdown
### ขอบเขต & LEAN Budget
- ไฟล์ที่แก้: (ระบุจำนวนไฟล์ Frontend / Backend / DB migration)
- ของเดิมที่นำกลับมาใช้ซ้ำ: (...)
- สิ่งที่ตั้งใจยังไม่ทำ (Out of scope): (...)

### ตรวจความปลอดภัย 3 ชั้น
- **UX/UI:** (สี, double-submit, accident guard, สิทธิ์ปุ่ม)
- **Frontend:** (Zero XSS, CSV guard, signed URL, client validation)
- **Backend/DB:** (RBAC/Anti-IDOR, Atomic lock, Pydantic/escape, Audit log)

### แผนพัฒนา (Dev Steps)
1. ...

### แผนทดสอบ (Test Plan)
- **Automated:** `py_compile`, isolated SQLite E2E, live `401` check, XSS scan, `tsc -b && vite build`
- **Functional / Browser:** T1, T2, T3... (เคสปกติ + เคสสิทธิ์ Staff + เคสธีม Light/Blue/Dark)

### จุดที่ต้องตัดสินใจก่อนลงมือ (ถ้ามี)
- 1. ... (พร้อมตัวเลือกแนะนำ)
```

## 4. Skill ที่เกี่ยวข้องในระบบ WHRMK69
เปิดอ่านประกอบเมื่อแผนแตะหัวข้อนั้นๆ:
- กฎเหล็ก & Security Hardrails: [whrmk-rules](file:///c:/code/whrmk/.agents/skills/whrmk-rules/SKILL.md)
- Production Web & API Hardening: [whrmk-security](file:///c:/code/whrmk/.agents/skills/whrmk-security/SKILL.md)
- ธุรกรรมสต็อก & `DAMAGE` Guard: [whrmk-stock-safety](file:///c:/code/whrmk/.agents/skills/whrmk-stock-safety/SKILL.md)
- ออกแบบฐานข้อมูล LEAN & SQLite ↔ PostgreSQL: [whrmk-database-design](file:///c:/code/whrmk/.agents/skills/whrmk-database-design/SKILL.md)
- มาตรฐานค้นหา & ประวัติซิงค์ข้ามเครื่อง: [whrmk-search-history](file:///c:/code/whrmk/.agents/skills/whrmk-search-history/SKILL.md)
- หน้าจอ EOB (PDA) & การสแกนคลังสินค้า: [whrmk-eob-pda](file:///c:/code/whrmk/.agents/skills/whrmk-eob-pda/SKILL.md)
- โหมดตรวจงานเร็วลดการคลิก (Fast Hands-Free Verify): [whrmk-fast-verify](file:///c:/code/whrmk/.agents/skills/whrmk-fast-verify/SKILL.md)
- อัตลักษณ์แบรนด์ & ธีม UI: [whrmk-brand](file:///c:/code/whrmk/.agents/skills/whrmk-brand/SKILL.md)
- กระบวนการ SDLC: [whrmk-sdlc](file:///c:/code/whrmk/.agents/skills/whrmk-sdlc/SKILL.md)
