---
name: whrmk-stock-safety
description: มาตรฐานความปลอดภัยธุรกรรมสต็อก (Atomic Lock, Movement Audit, DAMAGE Guard, Expired-Lot Block, qty_decimals) ใช้เฉพาะเมื่อแก้ไข stock_service.py, inbound.py, ธุรกรรมรับ-จ่าย-โอน-ปรับยอด หรือเงื่อนไขสต็อก
---

# WHRMK69 Stock Safety & Movement Audit

ใช้ Skill นี้ทุกครั้งเมื่อแก้ไขหรือตรวจสอบ logic ที่เกี่ยวข้องกับสต็อกใน [stock_service.py](file:///c:/code/whrmk/backend/app/services/stock_service.py), [inbound.py](file:///c:/code/whrmk/backend/app/routers/inbound.py), หรือรายงานเคลื่อนไหวสต็อก

## 1. Atomic Transaction Locking & Rollback
- ตรวจสอบยอดคงเหลือพร้อม row lock (`SELECT ... FOR UPDATE` บน PostgreSQL ผ่าน `_select_balance(..., lock=True)`) **ภายใน Transaction เดียว** กับการตัด/เพิ่มยอดและเขียน `StockTransactionItem`
- ห้ามเชื่อผลอ่านจาก Frontend หรือ query ก่อนหน้าเป็นการตรวจสอบสุดท้าย
- คง constraint `quantity >= 0` บน `StockBalance` — หาก validation หรือการเขียนส่วนใดล้มเหลว ให้ raise `HTTPException` เพื่อ Rollback ทั้งเอกสาร

## 2. แยกความหมาย Movement Types (Movement Audit)
| `tx_type` | ความหมาย | ผลต่อยอดรวมคลัง |
| :--- | :--- | :--- |
| `INBOUND` | รับสินค้าเข้าจุดพัก/ชั้นวาง | **เพิ่ม** ยอดรวมคลัง |
| `OUTBOUND` | เบิกผลิต / เบิกจ้างผลิต / จัดส่ง | **ลด** ยอดรวมคลัง |
| `TRANSFER` | ย้ายชั้นวาง/คลังภายในระบบ | **สุทธิ = 0** (ห้ามบวกทั้งฝั่งต้นทางและปลายทางเป็นรับ/จ่ายแยก) |
| `ADJUSTMENT` | ปรับยอดจากการตรวจนับจริง (Admin เท่านั้น) | **เปลี่ยนตามส่วนต่าง `delta`** พร้อม `log_security_event("STOCK_ADJUSTMENT", ...)` |

## 3. `DAMAGE` Location Guard
- โลเคชั่นชำรุดคือตำแหน่งที่ `zone == "DAMAGE"` หรือ `bin_code` มี `-DMG-` / ลงท้าย `-DMG` (เช่น `WH01-DMG-01`)
- **Staff** สามารถโอนสินค้า **เข้า** โซน `DAMAGE` ได้ (สำหรับงานรับคืน/กักกัน)
- **ห้าม Staff** เบิก (`OUTBOUND`) หรือโอน (`TRANSFER`) สินค้า **ออก** จากโซน `DAMAGE` → บล็อกด้วย `HTTP 403` และบันทึก `DAMAGE_REMOVE_DENIED`
- **Admin** นำออกได้และระบบบันทึก `DAMAGE_STOCK_REMOVED` เพื่อ Audit ย้อนหลัง
- `suggest_fefo_picks()` ต้องกรองโซน `DAMAGE` ออกเสมอ

## 4. Expired-Lot & Precision Invariants
- ห้ามเบิก/จัดส่ง Lot ที่ `expiry_date < date.today()` (`HTTP 400`) และต้องกรองออกจาก `suggest_fefo_picks()`
- บังคับตรวจทศนิยมจำนวนด้วย `get_effective_qty_decimals()` + `validate_qty_precision()` ทั้งใน `create_stock_transaction`, `create_inbound_order`, และ `confirm_inbound_receive` (`RM`/`BULK` = 4, `SEMI` หน่วยน้ำหนัก/ปริมาตร = 4, `PKG`/`FG` = 0 เว้นแต่ตั้งค่า override รายสินค้า)
- การยกเลิกเอกสารใบรับ (`InboundOrder`) ทำได้เฉพาะเมื่อ `received_qty == 0` เท่านั้น — ห้ามถือว่าการยกเลิกเอกสารคืนสต็อกอัตโนมัติ
