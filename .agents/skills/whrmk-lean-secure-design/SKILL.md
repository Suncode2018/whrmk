---
name: whrmk-lean-secure-design
description: กรอบวางแผน ออกแบบฟีเจอร์ใหม่ สถาปัตยกรรม SDLC และแผน Dev/Test แบบ LEAN + Security-by-Design 3 ชั้น (Tier 1 Entry Point) ใช้เฉพาะเมื่อวางแผนฟีเจอร์ใหม่ ปรับโครงสร้าง UX/UI หรือออกแบบระบบก่อนลงมือเขียนโค้ด
---

# WHRMK69 LEAN & Secure Design Planning (Tier 1 · SDLC Entry)

ใช้เป็นจุดเริ่มต้นเดียวเมื่อ **ออกแบบ วางแผนฟีเจอร์ใหม่ หรือเขียนแผน Dev/Test** *(กฎที่ใช้ทุกงาน เช่น Local Data, Fast Verify, Hard Guardrails อยู่ใน [AGENTS.md](file:///c:/code/whrmk/AGENTS.md) แบบ Always-On แล้ว)*

## 1. หลักคิด LEAN ทั้ง Frontend & Backend (4 คำถามก่อนเสนอแผน)
1. **แก้เฉพาะจุดที่จำเป็น:** แตะไฟล์ให้น้อยที่สุด งาน UI/State จบที่ Frontend ได้ให้จบ (`0` Backend / `0` DB migration)
2. **ใช้ของเดิมซ้ำก่อนสร้างใหม่:**
   - **Backend:** ต่อยอด JSON ใน `users.ui_preferences`, แก้สต็อกผ่าน `stock_service.py` เท่านั้น, บันทึก Audit ผ่าน `log_security_event()`
   - **Frontend:** ใช้ `Modal`, `SearchHistoryDropdown`, `useSearchHistory`, `format.ts`, `exportToCsv`, `MENU_GROUP_ORDER`, `PdaLayout`, `scanParser.ts` ที่มีอยู่แล้ว
3. **Zero UI Clutter:** ไม่แสดงข้อมูลซ้ำซ้อน, ย่อส่วนที่ไม่ได้ใช้บ่อย, ใช้ Auto Default ที่แก้ไขเองได้
4. **ไม่สร้างตาราง/ขั้นตอนบังคับเกินจริง:** หลีกเลี่ยงตารางเชื่อมโยงที่ขวางการทำงานหน้างานหากยังไม่มีข้อกำหนดจริง

## 2. Security-by-Design 3 ชั้น (ต้องตรวจครบทุกแผน)
- **ชั้นที่ 1 — UX / UI:** แยกสีสื่อความหมาย (แดง=อันตราย/หมดอายุ/ยกเลิก · ส้ม `orange-500`=ปักหมุด · อำพัน=เตือน/สต็อกต่ำ · เขียว=ปกติ/สำเร็จ), `numericScrollGuard`, Confirm ก่อนลบ/ยกเลิก/ปรับยอด, `disabled` ระหว่าง `isPending` + `request_id` (UUID), ใช้ป้าย **`PK`** (ไม่ใช่ `PKG`), เรียงหน่วยเล็ก → ใหญ่
- **ชั้นที่ 2 — Frontend:** Zero XSS (ห้าม `dangerouslySetInnerHTML`/`innerHTML`/`eval(`), Export CSV ผ่าน `exportToCsv()`, รูปสินค้า/Lot ผ่าน Signed URL, ไม่เชื่อการซ่อนปุ่มแทนสิทธิ์ Backend
- **ชั้นที่ 3 — Backend / DB:** บังคับ `require_permission(...)` / `require_admin` + ตัวตนจาก JWT, Atomic lock (`with_for_update()`) + `CHECK(quantity >= 0)` + บล็อก Lot หมดอายุ + `DAMAGE` guard + `qty_decimals`, Pydantic `Field(ge/le/max_length)`, escape `%/_/\` ใน `.ilike()`, `log_security_event()`, ข้อมูลสังเคราะห์ตาม [AGENTS.md](file:///c:/code/whrmk/AGENTS.md)

## 3. SDLC References (Progressive Disclosure — เปิดเฉพาะไฟล์ที่ต้องใช้)
| ขั้นตอน SDLC | เมื่อใดที่ต้องเปิดอ่าน | ไฟล์อ้างอิง |
| :--- | :--- | :--- |
| **ออกแบบ & สถาปัตยกรรม** | วางโมดูลใหม่ เพิ่มตาราง หรือตรวจโครงสร้าง Open WebUI | [design-architecture.md](./references/design-architecture.md) |
| **มาตรฐานการพัฒนา** | แนวทางเขียน FastAPI (`backend\.venv`) / React (`npm.cmd`) | [development-standards.md](./references/development-standards.md) |
| **ทดสอบ & Deploy** | Checklist release, ย้าย SQLite → PostgreSQL, Docker/Cloud | [testing-release.md](./references/testing-release.md) |

## 4. แม่แบบแผนมาตรฐาน (Standard Plan Template)
```markdown
### ขอบเขต & LEAN Budget
- ไฟล์ที่แก้: (Frontend / Backend / DB migration)
- ของเดิมที่นำกลับมาใช้ซ้ำ: (...)
- Out of scope รอบนี้: (...)

### ตรวจความปลอดภัย 3 ชั้น
- **UX/UI:** (สี, double-submit, accident guard, สิทธิ์ปุ่ม)
- **Frontend:** (Zero XSS, CSV guard, signed URL, client validation)
- **Backend/DB:** (RBAC/Anti-IDOR, Atomic lock, Pydantic/escape, Audit log)

### แผนพัฒนา (Dev Steps) & ทดสอบ (Test Plan)
- Dev: 1. ... 2. ...
- Automated: ตามกฎ Fast Verify ใน AGENTS.md
- Functional (เฉพาะเมื่อผู้ใช้ขอทดสอบ Browser): T1, T2...
```

## 5. Tier-2 Domain Skills (โหลดเพิ่มเฉพาะที่ตรงงาน `0–2` ตัว)
- Auth / JWT / RBAC / CORS / Punycode / CSP / Prod: [whrmk-security](file:///c:/code/whrmk/.agents/skills/whrmk-security/SKILL.md)
- Schema / Migration / Indexes / PostgreSQL: [whrmk-database-design](file:///c:/code/whrmk/.agents/skills/whrmk-database-design/SKILL.md)
- ธุรกรรมสต็อก / Inbound / `DAMAGE` / `qty_decimals`: [whrmk-stock-safety](file:///c:/code/whrmk/.agents/skills/whrmk-stock-safety/SKILL.md)
- สี / 3 ธีม / หมุดส้ม / Typography / Sidebar: [whrmk-brand](file:///c:/code/whrmk/.agents/skills/whrmk-brand/SKILL.md)
- ประวัติค้นหา (`1200ms` pause, sync): [whrmk-search-history](file:///c:/code/whrmk/.agents/skills/whrmk-search-history/SKILL.md)
- หน้าจอ EOB (PDA) `/pda/*` / Login Auto-Detect / Scan: [whrmk-eob-pda](file:///c:/code/whrmk/.agents/skills/whrmk-eob-pda/SKILL.md)
