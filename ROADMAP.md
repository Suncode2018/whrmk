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
- กฎข้อมูลท้องถิ่น [AGENTS.md](file:///c:/code/whrmk/AGENTS.md) และชุด Skills (`whrmk-stock-safety`, `whrmk-search-history`, `whrmk-lean-secure-design`, `whrmk-database-design`)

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
