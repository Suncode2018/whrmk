---
name: whrmk-production-plan
description: มาตรฐานหน้าแผนการผลิต (/production-plans), Dummy PO/SO (DPO-/DSO-), การเก็บ Progress/Milestones, RM/PK MRP และการรับ FG เกินแผนผลิต ใช้เฉพาะเมื่อแก้ไข ProductionPlansPage.tsx, /api/production-plans, Dummy PO/SO หรือเงื่อนไขรับ FG เกินแผน
---

# WHRMK69 Production Plan, Dummy PO/SO & Progress Rules

ใช้ Skill นี้ทุกครั้งเมื่อแก้ไขหรือต่อยอดหน้า **แผนการผลิต (`/production-plans`)**, API `/api/production-plans/*`, ตรรกะ **Dummy PO/SO**, การเก็บ **Progress & Milestones**, หรือการรับ **FG เกินแผนผลิต**

## 1. Dummy PO/SO Lifecycle & Traceability
- เก็บในตาราง `production_orders` เดิมแบบ LEAN (ไม่สร้างตารางใหม่): `po_reference`, `is_dummy_po`, `dummy_po_reference`
- **ตอนสร้างแผน (`POST /api/production-plans`):** บังคับระบุ PO/SO หรือติ๊กโหมด Dummy:
  - โหมดจริง (`is_dummy_po = False`): ห้ามว่าง และห้ามขึ้นต้นด้วย `DPO-` / `DSO-` (`HTTP 400`)
  - โหมด Dummy (`is_dummy_po = True`): สร้างเลขอัตโนมัติ `DPO-YYYYMM-xxxx` / `DSO-YYYYMM-xxxx` ผ่าน `GET /api/production-plans/next-dummy-po` (แก้ไขต่อท้ายได้) และเก็บค่าเริ่มต้นลงทั้ง `po_reference` และ `dummy_po_reference`
- **ตอนเปลี่ยนเป็นเลข ERP จริง (`POST /api/production-plans/{id}/replace-po`):**
  - ครั้งแรก (Dummy → จริง): สิทธิ์ `orders:update` ทำได้, เก็บเลข Dummy เดิมไว้ใน `dummy_po_reference` ถาวร, เปลี่ยน `is_dummy_po = False`, บันทึก `ProductionMilestone` อัตโนมัติ และบันทึก Audit **`PRODUCTION_PLAN_PO_REPLACED`**
  - แก้เลขจริงซ้ำ (จริง → จริงอื่น): เฉพาะ **Admin (`require_admin`)** และบังคับระบุ `reason` (`HTTP 403`/`400`)
- ค้นหา `q` ต้องค้นติดทั้ง `po_reference` และ `dummy_po_reference` ด้วย `_escape_like()` + `escape="\\"`
- **Dispatch & Sync Guardrail:** ตอนจัดส่งลูกค้า (`/dispatch`) หากยังเป็น Dummy PO ต้องแจ้งเตือนสีส้ม และห้าม Sync เลข `DPO-`/`DSO-` กลับ ERP

## 2. RM / PK / FG MRP Calculation Rules
- ดึง BOM จาก `ProductComponent` (`GET /api/production-plans/bom-preview`) และ snapshot ลง `production_plan_materials` ตอนสร้าง/แก้ไขแผน (คำนวณ `required_qty` ฝั่งเซิร์ฟเวอร์เสมอ)
- เผื่อเสียเริ่มต้น: `RM`/`BULK` = `3.0%` (ทศนิยม 4 ตำแหน่ง), `PK` (`PKG`) = `2.0%` (ปัดขึ้นจำนวนเต็ม)
- ยอดสต็อกพร้อมใช้ (`on_hand_qty`) ต้องตัดโซน `DAMAGE` (`zone == "DAMAGE"` หรือ `-DMG-` / ลงท้าย `-DMG`) และตัด Lot ที่ `expiry_date < date.today()` ออกเสมอ
- ยอดค้างเข้า (`incoming_po_qty`) นับเฉพาะ `InboundOrder` ที่ `is_cancelled=False`, `is_closed=False`, `status IN ('OPEN', 'PARTIAL')`, `source_mode IN ('EXISTING_PO', 'NEW_PO')`
- แสดงป้าย **`PK`** (ไม่ใช่ `PKG`) บนหน้าจอ UI ตาม [whrmk-brand](file:///c:/code/whrmk/.agents/skills/whrmk-brand/SKILL.md)

## 3. Progress & Milestone Tracking
- คำนวณ `progress_pct` จากขั้นตอน (`stage`): `BACKLOG=5`, `RM_WAIT=10`, `PM_WAIT=15`, `WEIGHING=30`, `MIXING=45`, `MICRO_QC=60`, `PACKING=75`, `READY_TO_SHIP=90`, `PARTIAL_SHIPPED=95`, `COMPLETED=100`
- บันทึกความคืบหน้าผ่าน `POST /api/production-plans/{id}/progress` (สิทธิ์ `orders:update`): อัปเดต `stage`, แนบ `ProductionMilestone`, และบันทึก Audit **`PRODUCTION_PLAN_PROGRESS_UPDATED`**
- หน้า `/production-plans` แสดงแถบเปอร์เซ็นต์ Progress + Timeline ความคืบหน้า & ประวัติเปลี่ยน PO
- **Search UX & Smart Pickers:** ช่องค้นหาหลักใช้มาตรฐาน [whrmk-search-history](file:///c:/code/whrmk/.agents/skills/whrmk-search-history/SKILL.md) (`250ms` debounce, `/` shortcut, `1200ms` pause history scope `orders`) และค้นหา Backend ครอบคลุม `order_no`, `po_reference`, `dummy_po_reference`, `client`, `sku`, `barcode`, `alt_codes`, `thai_name`, `nickname` แบบ escaped `.ilike()`
- **Modal Combobox (`SearchableSelect`):** เลือก ลูกค้า, `FG`, `RM`, และ `PK` ด้วย multi-token AND + relevance ranking (`แบรนด์นี้` อยู่บนสุด + ป้าย `BOM X`), Auto-Link ลูกค้าเมื่อเลือก `FG` ที่ผูกแบรนด์ไว้, และเพิ่ม `RM`/`PK` เข้าตารางได้ในคลิกเดียว
- **Dummy Client (`DCLI-WAIT`):** หากยังไม่แจ้งชื่อแบรนด์ตอนสร้างแผน ให้ติ๊ก `ใช้ลูกค้า Dummy ชั่วคราว` (`is_dummy_client = True`) และเปลี่ยนเป็นลูกค้าจริงภายหลังผ่าน `POST /api/production-plans/{id}/replace-client` (สิทธิ์ `orders:update` ครั้งแรก, Admin + บังคับ `reason` เมื่อแก้ซ้ำ, บันทึก Timeline + Audit **`PRODUCTION_PLAN_CLIENT_REPLACED`**)

## 4. Controlled Over-Plan FG Receiving
- อนุญาตเฉพาะโหมด `PRODUCTION` (`FG`) ที่ `!is_closed` (ใบรับ `PO` ของ `RM`/`PK` ยังล็อก `<= remaining`)
- รับเกิน `ordered_qty`: บังคับระบุ `note` (`HTTP 400` หากว่าง) · หาก `over_pct > over_receive_pct` (default `10%`) เฉพาะ Admin อนุมัติได้ (Staff ได้ `HTTP 403` + **`INBOUND_OVER_RECEIVE_DENIED`**)
- ปิดใบรับถาวรด้วย `POST /api/inbound/orders/{id}/close` (`is_closed = True` + **`INBOUND_ORDER_CLOSED`**)

## 5. Security & Local Data Rule
- ห้าม embed เลข PO/SO จริง ชื่อลูกค้าจริง หรือ SKU ลับในเอกสาร/Skill/โค้ด — ใช้ตัวอย่างสังเคราะห์เท่านั้น (เช่น `DPO-202612-0001`, `FG-DEMO-1`) ตาม [AGENTS.md](file:///c:/code/whrmk/AGENTS.md)
- ฟิลด์ควบคุมหลัก (`target_qty`, `due_date`, `priority`, `over_receive_pct`, `po_reference` ที่ไม่ใช่ Dummy) แก้ไขได้เฉพาะ Admin
