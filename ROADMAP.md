# WHRMK69 — แผนการพัฒนา (Development Roadmap)

เอกสารนี้บันทึกแผนพัฒนาต่อเนื่องของระบบคลังสินค้า **WHRMK69** เพื่อใช้อ้างอิงร่วมกันทุกรอบ (อัปเดตตามกรอบ [whrmk-lean-secure-design](file:///c:/code/whrmk/.agents/skills/whrmk-lean-secure-design/SKILL.md) และ [whrmk-database-design](file:///c:/code/whrmk/.agents/skills/whrmk-database-design/SKILL.md))

---

## ระยะที่ 1 — ฐานข้อมูลหลัก & เกราะป้องกันพื้นฐาน *(เสร็จแล้ว ✅)*
- อัปเกรดหน้า **ลูกค้า (`/clients`)** เป็นตารางมาตรฐานเดียวกับ **คู่ค้า (`/suppliers`)** + แบ่งหน้า 50 แถว + รหัสไฮบริด (`C###` / `SUP-xxxx`) + Export CSV
- **Global Numeric Scroll Guard** กันล้อเมาส์เผลอเลื่อนเปลี่ยนตัวเลขใน `<input type="number">`
- **`DAMAGE` Location Guard** (Staff ย้ายเข้าได้ แต่เบิก/โอนออกเฉพาะ Admin + กรองออกจาก FEFO + Audit Log)
- **ตั้งค่าทศนิยมจำนวน (`qty_decimals` 0–4)** รายสินค้า และ **Hybrid SKU Auto-Generation**
- **ซิงค์ข้ามเครื่อง** (`users.ui_preferences`): เมนูปักหมุด + ลำดับ, Theme (`Light / Blue / Dark`), และ **ประวัติการค้นหา** (ต้นแบบ `1200ms` pause ครบ 7 หน้า)
- **Collapsible Sidebar Groups** (ย่อไว้เป็นค่าเริ่มต้น + Accordion + Auto-Expand + หมุดสี `orange-500`)
- กฎข้อมูลท้องถิ่น [AGENTS.md](file:///c:/code/whrmk/AGENTS.md) และชุด Skills (`whrmk-stock-safety`, `whrmk-search-history`, `whrmk-lean-secure-design`, `whrmk-database-design`, `whrmk-production-plan`)
- **แผนการผลิต (`/production-plans` · RM / PK / FG) + Dummy PO/SO + Over-Plan FG Receiving *(เสร็จแล้ว ✅)*:**
  - หน้าจอ MRP เทียบสต็อกพร้อมใช้จริง (`RM` 4 ตำแหน่ง / `PK` ปัดขึ้นจำนวนเต็ม, ตัดโซน `DAMAGE` และ Lot หมดอายุ, นับรวม PO ค้างเข้า `OPEN`/`PARTIAL`)
  - ระบบ **Dummy PO/SO (`DPO-` / `DSO-`) → เปลี่ยนเป็นเลข ERP จริงภายหลัง** (เก็บ `dummy_po_reference` ถาวร + Milestone & Audit Log อัตโนมัติ + Admin-only re-edit พร้อมบังคับเหตุผล)
  - ระบบเก็บ **Progress & Milestones** รายขั้นตอนการผลิตพร้อมแถบเปอร์เซ็นต์และ Timeline
  - ระบบ **รับ FG เกินแผนผลิตแบบควบคุมสิทธิ์** (`over_receive_pct`, บังคับ `note`, ปิดใบรับถาวร `is_closed`)

---

## ระยะที่ 2 — แยก "ย้ายเข้าจุดพัก" กับ "ตัดสต็อกจริง" *(รอดำเนินการ)*
1. **เบิกผลิต 2 จังหวะ (`PRD-ISS` → `ISSUE-HOLD` → ส่งมอบ + Reconciliation)**
   - หยิบเข้า `ISSUE-HOLD` (ยอดคลังรวมยังไม่ลด) → ยืนยันส่งมอบผู้รับ (ตัดยอดจริง + พิมพ์ใบเบิก PDF) → บันทึกใช้จริง / คืนของดี / ของเสียบนเอกสารใบเดิม
2. **แผนการจัดส่ง & จัดส่ง 2 จังหวะ (`PO/SO Match` → `PICK` → `OUT` → `LOAD`)**
   - **Match `PO / SO` → สต็อกที่มี (Stock Availability Match):** เทียบจำนวนตามใบสั่งซื้อลูกค้า (`PO` / `SO`) กับสต็อก FG ที่หยิบได้จริง (หักโซน `DAMAGE`, Lot หมดอายุ, และยอดที่ถูกจองรอขึ้นรถในโซน `OUT`) เพื่อแสดงสถานะ **พร้อมส่งครบ / พร้อมส่งบางส่วน / ขาดสต็อก** พร้อมแนะนำคิว Lot ตาม FIFO/FEFO
   - **Match `PO / SO` ↔ สินค้าที่ส่งไปแล้ว (Delivered vs Backlog):** เทียบจำนวนสั่งใน `PO / SO` กับยอดส่งสะสมจริง (รองรับแบ่งส่งหลายรอบ) คำนวณ **`เหลือค้างส่ง = สั่ง - ส่งแล้ว`** แบบ Real-time, กันส่งเกินใบสั่ง, และอัปเดตสถานะเอกสาร (`OPEN` → `PARTIAL` → `COMPLETED`) อัตโนมัติเมื่อยืนยันปล่อยรถ (`LOAD`)
   - **จัดส่ง 2 จังหวะ:** หยิบ FG ตาม FIFO/FEFO เข้าโซน `OUT` → ยืนยันขึ้นรถปล่อยสินค้า (ตัดยอดจริง + ใบส่งของ PDF) + รายงาน `Outstanding OUT`
   - **ถอย Process ยกเลิกใบส่งสินค้า / คืนสต็อกเข้าคลัง (Admin Only · Immutable Reversal):**
     - สงวนสิทธิ์ **`require_admin` เท่านั้น** (Staff ถูกบล็อก `HTTP 403`) และบังคับระบุเหตุผลการยกเลิก (`reason`)
     - **กรณี A (ยังไม่ปล่อยรถ — ของยังอยู่ในโซน `OUT`):** สร้าง `TRANSFER` ย้ายกลับจาก `OUT` → ชั้นวางเดิม (สุทธิ `0`) และเปลี่ยนสถานะใบส่งเป็น `CANCELLED`
     - **กรณี B (ส่งสมบูรณ์ / ตัดสต็อกไปแล้ว):** **ห้ามลบหรือแก้ประวัติเดิม** (Immutable Ledger) แต่รันใน **1 Atomic Transaction** ผ่าน `stock_service.py` พร้อม `request_id` (Idempotency):
       1. สร้างเอกสาร **Reversal `INBOUND`** คืนสต็อกตาม `product_id` / `lot_number` / `mfg_date` / `expiry_date` เดิมเป๊ะ (เลือกปลายทางได้ระหว่าง **ของดี → จุดพัก `RCV` / ชั้นวางเดิม** หรือ **ของชำรุด → โซน `DAMAGE`**)
       2. ถอยยอด `shipped_qty` บน `PO / SO` → คำนวณ `เหลือค้างส่ง` ใหม่ และย้อนสถานะเอกสารอัตโนมัติ (`COMPLETED` → `PARTIAL` / `OPEN`)
       3. เปลี่ยนสถานะใบส่งเป็น `REVERSED` / `CANCELLED` พร้อมเก็บ `cancelled_by`, `cancelled_at`, `cancel_reason`, `reversal_transaction_id` (กันกดยกเลิกซ้ำด้วย `HTTP 409`) และบันทึก Audit Log **`DISPATCH_REVERSED`**
   - **เชื่อมโยงงานจ้างผลิต (Outsource OEM · Direct Drop-Ship):** กรณีส่ง `Bulk + PK` ไปผู้รับจ้างผลิตแล้วส่งตรงลูกค้าปลายทางพร้อมรับคืนของเหลือหลังครบ `PO` ให้ดูรายละเอียดเต็มในหัวข้อ **Planned Backlog — PO-SO จ้างผลิต** ด้านล่าง
   - **`PK` ขายให้ลูกค้าได้ (Sellable PK · Admin Config Only):**
     - **ฐานข้อมูลแบบ LEAN:** เพิ่มคอลัมน์เดียว `products.is_sellable` (Additive Migration: `FG` ค่าเริ่มต้น `True`, `PK`/`RM`/`BULK`/`SEMI` ค่าเริ่มต้น `False` — ไม่เพิ่มตารางใหม่)
     - **Admin-Only Config & RBAC:** เฉพาะ **Admin (`require_admin`)** เท่านั้นที่เปิด/ปิดสิทธิ์ **"ขายได้ / ขายไม่ได้"** บน `PK` รายตัวในหน้า `ข้อมูลสินค้า` (`/products`) พร้อมระบุราคาขาย (`selling_price`) — หาก Staff พยายามแก้ `is_sellable` ให้บล็อก `HTTP 403` และบันทึก Audit Log **`PRODUCT_SELLABLE_UPDATED`**
     - **กฎการจัดส่ง & `PO / SO` Match:** หน้าจัดส่ง (`/dispatch`) และ `PO / SO` รองรับเฉพาะ `item_type == 'FG'` หรือ `item_type == 'PKG' AND is_sellable == True` (หากพยายามขาย/จัดส่ง `PK` ที่ยังไม่เปิดสิทธิ์ → Backend บล็อก `HTTP 400`)
     - **Single Source of Truth & MRP:** ตัดสต็อกจาก `stock_balances` กองเดียวกันผ่าน `stock_service.py` (ยังคง `DAMAGE` Guard, Expired-Lot Block, `qty_decimals = 0`) เพื่อให้หน้า `แผนการผลิต` (`/production-plans`) เห็นสต็อก `PK` คงเหลือจริงแบบ Real-time หลังขายออก
   - **ตรวจ `Dummy PO` ก่อนจัดส่ง (`/dispatch`):** หากแผนการผลิตยังเป็น `Dummy PO/SO` (`is_dummy_po = True`) ให้แสดงแถบเตือนสีส้มก่อนออกใบส่งของ และต้องเปลี่ยนเป็นเลข ERP จริงก่อน Sync กลับ ERP (Open API)
3. **โอนย้ายข้ามคลัง 2 จังหวะ**
   - ต้นทางส่งออก → จุดพัก `RCV` คลังปลายทาง → จัดเก็บขึ้นชั้นวางปลายทาง
4. **ต่อยอดกระบวนการรับเข้า (Inbound Enhancements — *รอดำเนินการ ⏳*)**
   - **การสร้าง PO 2 แบบ (Manual & File Upload · เฉพาะ Desktop):**
     - **แบบที่ 1 — สร้าง PO แบบเดิมที่มีอยู่ (Manual / Scan):** คีย์ผ่านหน้า Desktop (`/receiving`) หรือสแกนสร้างบน EOB (`/pda/receiving`) รองรับ `มี PO`, `สร้าง PO`, และ `ผูกใบงาน (Job)`
     - **แบบที่ 2 — สร้าง PO แบบอัปโหลดไฟล์ (File Upload → Preview → Confirm):**
       - รองรับไฟล์ **`.xlsx` / `.csv`** (จากระบบ ERP หรือ Template มาตรฐาน) และต่อยอด **`.pdf` (ใบสั่งซื้อ PO)**
       - **2-Step Safe Import (ไม่บันทึกเข้าสต็อกทันที):** อัปโหลด → แปลงและ **Preview + Auto-Match** (`Supplier`, `SKU`/`Barcode`/`alt_codes`, จำนวน, `qty_decimals`, ราคา, VAT, เลข `PO`, `Job`) → ไฮไลต์แถวที่จับคู่ไม่ได้หรือผิดหมวดให้แก้ไขบนจอก่อนกดยืนยันสร้างใบรับ (`OPEN`)
       - **Security-by-Design:** จำกัดขนาดไฟล์ + ตรวจชนิดไฟล์จริง (MIME/Magic bytes), กัน Formula Injection (`= + - @`), parse ในหน่วยความจำแล้วทิ้งไม่เก็บไฟล์ค้างบนดิสก์, `require_permission("receiving", "create")`, `request_id` Idempotency, และไม่ commit ไฟล์ PO จริงขึ้น Git ([AGENTS.md](file:///c:/code/whrmk/AGENTS.md))
   - **ถอย Process ใบรับเข้าสต็อกแล้ว (Admin-Only Receipt Reversal):** กรณีรับเข้าจุดพัก `RCV` แล้วพบว่าคีย์จำนวน/Lot ผิด ให้ Admin (`require_admin`) ถอยยอดได้แบบ **Immutable Reversal** ผ่าน `stock_service.py` พร้อม `request_id` Idempotency + บังคับ `reason` + Audit Log **`INBOUND_RECEIPT_REVERSED`** *(ตรวจก่อนว่ายอด Lot นั้นในจุดพักยังมีเหลือพอให้หักกลับ — ถ้าถูกย้าย/เบิกไปแล้วต้องบล็อก `HTTP 400` กันสต็อกติดลบ)* และย้อนสถานะใบรับ `COMPLETED → PARTIAL / OPEN`
   - **พิมพ์ใบรับเข้า & สติกเกอร์ Lot / พาเลทหลังรับเข้า:** เพิ่มปุ่มพิมพ์ใบรับสินค้า (PDF) และสติกเกอร์ QR/Barcode ติดลัง/พาเลท (รูปแบบฟิลด์ `SKU|LOT|MFG|EXP|QTY` ตรงกับ `scanParser.ts`)
   - **เชื่อมจัดเก็บ (`Putaway`) บน EOB (PDA) (`/pda/putaway`):** หลังตรวจรับครบใน `/pda/receiving/:orderId` ให้กดไปจัดเก็บต่อบนเครื่อง EOB ได้ทันทีโดยไม่ต้องสลับกลับหน้า Desktop (ยิงสินค้า/จุดพัก `RCV` → ยิง `Bin Code` ชั้นวางปลายทาง)

---

## ระยะที่ 3 — Multi-Warehouse Scale & Master Data เสริม *(รอดำเนินการ)*
- **Warehouse Scope:** จำกัดสิทธิ์การมองเห็นและทำรายการระดับคลังต่อผู้ใช้
- **Master Data เสริม (เท่าที่ใช้จริง):** ศูนย์กระจายสินค้า (`DC`), ผู้ขนส่ง (`Transports`), ข้อมูลบริษัท (`Company Profile`) สำหรับหัวเอกสาร PDF

---

## ระยะที่ 4 — งานภาคสนาม & ปิดยอดประจำปี *(รอดำเนินการ)*
- **Handheld / Mobile Mode:** หน้าจอมือถือ 2-Screen No-Scroll ใช้ API ชุดเดียวกับ WHRMK69
- **Annual Stocktake & Daily Export:** เทียบไฟล์ตรวจนับประจำปีกับยอดระบบแบบ Read-Only และส่งออก `.xlsx`

---

## Planned Backlog — PO-SO จ้างผลิต (Outsource OEM · Direct Drop-Ship · ปิดยอดรับคืน Bulk / PK / FG) *(ยังไม่ต้องสร้างตอนนี้ ⏳)*
> **สถานะ:** บันทึกไว้ในแผนพัฒนาแล้ว — **ยังไม่เริ่มพัฒนา** จนกว่าจะสั่งเริ่มงาน

- **หลักการคุมสต็อกแบบ LEAN (External Custody `SUBCON` Zone):**
  - ใช้ตำแหน่งเสมือน `zone = "SUBCON"` (เช่น `SUBCON-<CODE>`) แทนการตัดสต็อกขาดทันที เพื่อแยกสต็อกที่ฝากไว้กับผู้รับจ้างผลิตออกจากสต็อกพร้อมใช้ในคลังเรา
  - กรองโซน `SUBCON` ออกจาก MRP (`_load_mrp_stock_maps()`) และ `suggest_fefo_picks()` เช่นเดียวกับโซน `DAMAGE` แต่ยังติดตามยอดคงค้างราย Lot / EXP / `Job` ได้จริง
- **ขั้นตอนที่ 1 — ส่งวัสดุ `Bulk + PK` ไปผู้รับจ้างผลิต (ออกใบส่งของชั่วคราว #1):**
  - ทำ **`TRANSFER`** จากคลังเรา → Bin `SUBCON-<CODE>` ผูก `PO / SO` + `Job` (ยอดคลังหลักลดลงทันที แต่ยอดฝากผลิตที่ผู้รับจ้างผลิตแสดงชัดเจน)
  - พิมพ์ **ใบส่งของชั่วคราว (ส่งวัสดุจ้างผลิต)** ระบุ Lot / MFG / EXP / จำนวน (`Bulk` ทศนิยม 4 ตำแหน่ง, `PK` จำนวนเต็ม)
- **ขั้นตอนที่ 2 — ผู้รับจ้างผลิตได้ `FG` → ส่งตรงลูกค้าปลายทาง (Direct Drop-Ship · ออกใบส่งของชั่วคราว #2 โดยเรา):**
  - รองรับแบ่งส่งหลายรอบ (`OPEN` → `PARTIAL` → `COMPLETED`) โดยเราเป็นผู้ออก **ใบส่งของชั่วคราวส่งลูกค้า** อ้างอิง `PO / SO` เดิม
  - รันใน **1 Atomic Transaction (`stock_service.py` + `request_id` Idempotency)** เมื่อยืนยันส่งมอบจริง:
    1. **ตัดใช้วัสดุ (`OUTBOUND` จาก `SUBCON`)**: คำนวณตาม BOM (`fg_qty × qty_per_fg`) หรือยอดใช้จริงที่ผู้รับจ้างแจ้ง
    2. **บันทึกผลิตได้ FG (`INBOUND` เข้า `SUBCON`)**: เก็บ Lot / MFG / EXP จากผู้รับจ้างผลิต รองรับยอดผลิตเกินแผน (`Over-Yield`) โดยส่วนเกินคงค้างใน `SUBCON` รอส่งคืนเราตอนปิด PO
    3. **ตัดส่งลูกค้า (`OUTBOUND` จาก `SUBCON`)**: อัปเดต `shipped_qty` และ `เหลือค้างส่ง = สั่ง - ส่งแล้ว` บน `PO / SO` อัตโนมัติ (กันส่งเกิน `PO / SO`; หากยกเลิกใบส่งให้ใช้ Admin-Only Immutable Reversal)
- **ขั้นตอนที่ 3 — ปิดยอดหลังครบ PO & รับคืน `Bulk` / `PK` / `FG` ที่เหลือ (End-of-PO Reconciliation):**
  - สูตรเทียบยอดอัตโนมัติรายรายการ: **`ควรเหลือคืน = ส่งไปทั้งหมด (Issued) − ใช้ผลิตตาม FG จริง (Consumed)`** เทียบกับ **`ส่งคืนจริง (Good + Damage)`** → คำนวณ **`ส่วนต่าง / สูญเสีย (Variance & Yield Loss %)`**
  - **รับคืน 3 กลุ่มเข้าคลังเรา (`SUBCON-RET`):**
    - **`Bulk` (RM/BULK) เหลือ:** ของดี → `TRANSFER` จาก `SUBCON` → จุดพัก `RCV` (รอ Putaway) · ของเสื่อม/หมดอายุ → `TRANSFER` เข้าโซน `DAMAGE` (ติด `DAMAGE Location Guard`) · สูญเสียติดถัง/ระเหย → ตัด `SCRAP/LOSS` พร้อม % Loss
    - **`PK` (บรรจุภัณฑ์) เหลือ:** ของดี → `TRANSFER` → `RCV` (จำนวนเต็ม) · บุบ/พิมพ์เสีย → โซน `DAMAGE` หรือตัด `SCRAP`
    - **`FG` ที่เหลือ / เกินแผน (`Over-Yield`):** รับคืนเข้าจุดพัก `RCV` คลังเราพร้อม Lot / MFG / EXP เพื่อเก็บเป็นสต็อกพร้อมขาย/สำรองเคลม (ใช้กฎรับ FG เกินแผน: บังคับระบุเหตุผล + เกิน `over_receive_pct` ต้อง Admin อนุมัติ)
  - **เกณฑ์ความปลอดภัย & ปิดงานถาวร (`OUTSOURCE_RECONCILED`):**
    - หาก `% Loss` เกินเพดานมาตรฐาน (เช่น Bulk `> 3%` หรือ PK `> 2%`) → บังคับระบุเหตุผลและต้อง **Admin (`require_admin`) อนุมัติ**
    - ปิดงานได้เมื่อยอดคงค้างใน Bin `SUBCON` ของ `PO / Job` นั้นเป็น **`0` ทุกรายการ** + ล็อกเอกสาร + บันทึก Audit Log + ไม่ commit ข้อมูลลูกค้า/ผู้รับจ้างจริงขึ้น Git ([AGENTS.md](file:///c:/code/whrmk/AGENTS.md))

---

## Planned Backlog — หน้าจอรับจ้างผลิต OEM (In-House OEM / CMO · ลูกค้ามาจ้างเราผลิต) *(ยังไม่ต้องสร้างตอนนี้ ⏳)*
> **สถานะ:** บันทึกไว้ในแผนพัฒนาแล้ว — **ยังไม่เริ่มพัฒนา** จนกว่าจะสั่งเริ่มงาน *(แยกชัดเจนจาก Outsource OEM ที่เราจ้างโรงงานภายนอก)*

- **รองรับ 2 รูปแบบงาน OEM บนหน้าจอเฉพาะ Desktop (`/oem-jobs`):**
  1. **Turnkey OEM:** เราจัดหา RM / PK และผลิตครบวงจรตาม PO/SO ลูกค้า
  2. **Toll / CMO (ลูกค้าส่งวัสดุมาฝากผลิต):** ลูกค้านำบรรจุภัณฑ์ (`PK`: ขวด/กล่อง/ฉลาก) หรือ `Bulk` มาฝากให้เราผลิตและบรรจุเป็น `FG`
- **คุมสต็อกวัสดุฝากของลูกค้า (Customer-Consigned Material Guard):**
  - แยกความเป็นเจ้าของวัสดุ (`owner_type = COMPANY | CLIENT` + `client_id` บนโครงสร้างสต็อกเดิมแบบ LEAN) เพื่อ **ป้องกันการเบิก PK/Bulk ของแบรนด์ A ข้ามไปใช้กับแบรนด์ B** (Backend Guard) และไม่นำวัสดุของลูกค้าไปบวกเป็นมูลค่าสต็อกบริษัทเรา (`cost = 0`)
- **Flow ครบวงจรในหน้าเดียว (เชื่อมต่อยอดจาก `/production-plans`):**
  - รับวัสดุฝากจากลูกค้า (`CLIENT_INBOUND`) → เช็ก MRP รวม (ของบริษัท + ของลูกค้าฝาก) → ติดตาม Progress / QC / รับ FG (รองรับ `Dummy PO/SO` และรับ FG เกินแผน `Over-Yield`) → จัดส่ง FG ตาม `PO/SO`
  - **สรุปปิดงานคืนวัสดุลูกค้า (End-of-Job Client Reconciliation):** คำนวณ **`ลูกค้าฝากมา − ใช้ผลิตจริง − ของเสีย (Scrap) = คงเหลือของลูกค้า`** เลือกได้ว่าจะ **ส่งคืนลูกค้าพร้อมใบสรุป (PDF)** หรือ **เก็บฝากไว้สำหรับ Job ถัดไปของแบรนด์เดิม**
- **เกณฑ์ LEAN & ความปลอดภัย:** ยอดสต็อกทั้งหมดวิ่งผ่าน `stock_service.py` + `stock_balances` (Single Source of Truth, Atomic Lock, `DAMAGE` Guard, Expired-Lot Block, `qty_decimals`), บังคับ RBAC + Audit Log, และห้ามนำข้อมูลแบรนด์/สูตรลูกค้าจริงขึ้น Git ([AGENTS.md](file:///c:/code/whrmk/AGENTS.md))

---

## Planned Backlog — การจัดการพาเลท (Pallet Management) *(ยังไม่ต้องสร้างตอนนี้ ⏳)*
> **สถานะ:** บันทึกไว้ในแผนพัฒนาแล้ว — **ยังไม่เริ่มพัฒนา** จนกว่าจะสั่งเริ่มงาน *(ปัจจุบันระบบมีเฉพาะหน่วยบรรจุ 4 ชั้น + `Ti×Hi` และแท็กรูป `PALLET`)*

1. **Pallet LPN (รหัสป้ายพาเลทสินค้า เช่น `PLT-202612-0001`):**
   - ผูกสินค้า 1 SKU หรือหลาย SKU/Lot ลงบนรหัสพาเลทเดียว พร้อมพิมพ์สติกเกอร์ติดพาเลท (QR/Barcode)
   - รองรับการทำงานบน **EOB (PDA)** ยิงป้ายพาเลทใบเดียว: **จัดเก็บ (Putaway) / โอนย้ายทั้งพาเลท / แตกพาเลท (Split) / รวมพาเลท (Merge)**
   - **เกณฑ์ LEAN & ความปลอดภัย:** เพิ่มเฉพาะตารางเท่าที่ใช้จริง (`pallets`, `pallet_items` ถ้าเริ่มทำ) โดยยอดสต็อกคงเหลือยังคงอยู่ที่ `stock_balances` และเคลื่อนไหวผ่าน `stock_service.py` เท่านั้น (Atomic + `request_id` Idempotency + Audit Log)
2. **Pallet Asset Control (คุมสต็อกตัวแผ่นพาเลท — ไม้ / พลาสติก / เช่า):**
   - แยกคุมจำนวนตัวแผ่นพาเลท: ว่าง · กำลังใช้งาน · ชำรุด
   - บันทึกบัญชีแลกคืนพาเลท (Pallet Exchange) กับคู่ค้า / ผู้ขนส่ง เพื่อลดปัญหาพาเลทหาย

---

## Planned Backlog — Open API สำหรับ Sync ข้อมูลกับระบบ Local *(ยังไม่ต้องสร้างตอนนี้ ⏳)*
> **สถานะ:** บันทึกไว้ในแผนพัฒนาแล้ว — **ยังไม่เริ่มพัฒนา** จนกว่าจะสั่งเริ่มงาน

- **เป้าหมาย:** เปิด **Versioned Open API** (เช่น `/api/v1/sync/...` พร้อมเอกสาร OpenAPI 3.x `/docs`) เพื่อซิงค์ข้อมูลระหว่าง **Server (PostgreSQL)** กับ **ระบบ Local** (เช่น MSSQL / Local WMS / ERP)
- **ทิศทางข้อมูลที่รองรับ (จะกำหนดละเอียดตอนเริ่มทำ):**
  - ข้อมูลหลัก (Products, Suppliers, Clients, Warehouses/Locations)
  - ยอดสต็อกคงเหลือ / ประวัติเคลื่อนไหว / เอกสารรับ-จ่าย (Delta Sync ผ่าน `updated_since`)
- **มาตรฐานความปลอดภัยที่ต้องมีเมื่อเริ่มพัฒนา (Security-by-Design):**
  1. **Scoped API Key** (เก็บเฉพาะค่า hash ในฐานข้อมูล, หมุน/เพิกถอน key ได้ทันที — ไม่ใช้รหัสผ่านผู้ใช้หรือ user JWT ถาวร)
  2. **Read / Write Scope Separation** (เช่น `sync:read` กับ `sync:write` แยกสิทธิ์ชัดเจน)
  3. **Idempotency Key** (`sync_batch_id` / `request_id`) กันยิงซ้ำแล้วสร้างเอกสารหรือตัด/รับสต็อกเบิ้ล
  4. **IP Allowlist & Rate Limit** จำกัดเฉพาะ IP ระบบ Local หรือเครือข่ายที่อนุญาต
  5. **Audit Log ทุก Sync Job** (เวลา, Key ID, endpoint, จำนวนแถว, สถานะ, error summary)
  6. **บังคับ TLS (HTTPS)** และปฏิบัติตาม [AGENTS.md](file:///c:/code/whrmk/AGENTS.md) — ห้ามนำข้อมูลจริงหรือ API Key ขึ้น GitHub
