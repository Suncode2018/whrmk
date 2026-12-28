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
2. **จัดส่ง 2 จังหวะ (`PICK` → `OUT` → `LOAD`)**
   - หยิบ FG ตาม FIFO/FEFO เข้าโซน `OUT` → ยืนยันขึ้นรถปล่อยสินค้า (ตัดยอดจริง + ใบส่งของ PDF) + รายงาน `Outstanding OUT`
3. **โอนย้ายข้ามคลัง 2 จังหวะ**
   - ต้นทางส่งออก → จุดพัก `RCV` คลังปลายทาง → จัดเก็บขึ้นชั้นวางปลายทาง

---

## ระยะที่ 3 — Multi-Warehouse Scale & Master Data เสริม *(รอดำเนินการ)*
- **Warehouse Scope:** จำกัดสิทธิ์การมองเห็นและทำรายการระดับคลังต่อผู้ใช้
- **Master Data เสริม (เท่าที่ใช้จริง):** ศูนย์กระจายสินค้า (`DC`), ผู้ขนส่ง (`Transports`), ข้อมูลบริษัท (`Company Profile`) สำหรับหัวเอกสาร PDF

---

## ระยะที่ 4 — งานภาคสนาม & ปิดยอดประจำปี *(รอดำเนินการ)*
- **Handheld / Mobile Mode:** หน้าจอมือถือ 2-Screen No-Scroll ใช้ API ชุดเดียวกับ WHRMK69
- **Annual Stocktake & Daily Export:** เทียบไฟล์ตรวจนับประจำปีกับยอดระบบแบบ Read-Only และส่งออก `.xlsx`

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
