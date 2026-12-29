---
name: whrmk-eob-pda
description: มาตรฐานหน้าจอ EOB (Handheld PDA) แยกเฉพาะจอเล็ก, Login Auto-Detect (Desktop vs EOB), และ Unified Scan Parser ใช้เฉพาะเมื่อแก้ไข /pda/*, PdaLayout, deviceMode.ts, scanParser.ts หรือ scan-resolve
---

# WHRMK69 EOB (PDA) UX, Auto-Detect Login & Scan Standards

ใช้ Skill นี้ทุกครั้งเมื่อออกแบบ สร้าง แก้ไข หรือตรวจสอบหน้าจอ **EOB (Handheld PDA)** ใต้ `/pda/*`, ระบบตรวจจับอุปกรณ์ตอน Login, ตัวถอดรหัสสแกนบาร์โค้ด/QR (`scanParser.ts`), หรือ `POST /api/inbound/scan-resolve`

## 0. กฎแบ่งขอบเขต EOB vs Desktop (EOB = งานเดินยิงหน้างานเท่านั้น)
- **ห้ามทำทุกหน้าลง EOB:** เครื่อง EOB มีไว้สำหรับ *"เดินหน้างาน + ยิงสแกน + ยืนยันเร็วด้วยมือเดียว"* เท่านั้น
- **ฝั่ง EOB (`/pda/*`):**
  - ✅ ทำได้: **รับเข้า** *(เปิดใช้แล้ว)*, **จัดเก็บ (Putaway)**, **เบิกผลิต / จัดส่ง (Pick / Load)**, **โอนย้าย (Transfer)**, **เช็กของด่วน (Scan Lookup — อ่านอย่างเดียว)**, และ **ยิงนับสต็อกหน้างาน (Cycle Count Scan)**
- **ฝั่ง Desktop เท่านั้น (ไม่สร้างหน้า EOB):**
  - ❌ **ข้อมูลหลักทั้งหมด:** สินค้า, ผูก RM/PK, คู่ค้า, ลูกค้า, คลัง & ชั้นวาง, ผู้ใช้งาน/สิทธิ์
  - ❌ **รายงาน & เอกสาร:** สรุปสถานะคลัง, งานค้างส่ง, ประวัติสต็อก (Ledger), Export CSV, สร้าง PO ยาวๆ, พิมพ์ใบเบิก/ใบส่งของ PDF
  - ❌ **งานอนุมัติความเสี่ยงสูง:** ปรับยอด `ADJUSTMENT`, อนุมัติ/ตั้งสิทธิ์ผู้ใช้, และนำสินค้าออกจากโซน `DAMAGE` *(ให้ Admin ทำบนจอใหญ่เท่านั้น — ผู้ใช้กดปุ่ม `Desktop` บน Top Bar สลับกลับได้)*

## 1. Login Silent Auto-Detect (Desktop vs EOB)
อ้างอิงจาก [deviceMode.ts](file:///c:/code/whrmk/frontend/src/utils/deviceMode.ts), [LoginPage.tsx](file:///c:/code/whrmk/frontend/src/pages/LoginPage.tsx), [App.tsx](file:///c:/code/whrmk/frontend/src/App.tsx), [AppLayout.tsx](file:///c:/code/whrmk/frontend/src/components/AppLayout.tsx), และ [PdaLayout.tsx](file:///c:/code/whrmk/frontend/src/components/PdaLayout.tsx):

- **ห้ามเพิ่มปุ่มสลับ `Desktop | EOB` บนหน้า Login:** ปล่อยให้ `LoginPage.tsx` สะอาดเรียบง่าย และใช้ `detectDeviceMode()` แยกปลายทางให้อัตโนมัติ (PDA UA เช่น Zebra/Honeywell/Urovo/Sunmi → หรืออุปกรณ์ Touch + จอเล็ก ≤ 600px / Mobile ≤ 767px = `'eob'`, นอกนั้น = `'desktop'`)
- **ห้ามซิงค์ `device_mode` ลง `users.ui_preferences`:** ผู้ใช้คนเดียวกันอาจล็อกอินทั้งคอมพิวเตอร์ออฟฟิศและเครื่อง EOB (PDA) ในคลัง
- **ลำดับการ Redirect หลัง Login (`resolvePostLoginPath`):**
  - **บนเครื่อง `eob`:** หาก `from` เป็น deep link ภายใน **`/pda/*`** → กลับไปหน้านั้น; นอกนั้น → พาไป **`/pda`** (ถ้ามีสิทธิ์ `receiving:read` มิฉะนั้นไป `firstAllowedPath`)
  - **บนเครื่อง `desktop`:** หาก `from` ผ่าน `isSafeInternalPath()` → กลับไปหน้านั้น; นอกนั้น → ไป `firstAllowedPath || '/'`
- **ล้าง `state.from` ตอนกด Logout:** ทั้ง `AppLayout.tsx` และ `PdaLayout.tsx` ต้องเรียก `logout(); navigate('/login', { replace: true });` เพื่อไม่ให้ `RequireAuth` จำหน้าเดิมไว้แล้วพากลับผิดโหมดตอนล็อกอินครั้งถัดไป
- **กัน Open Redirect:** ทุกค่า `from` ต้องผ่าน `isSafeInternalPath()` (ขึ้นต้น `/` ตัวเดียว, ห้าม `//`, ห้าม `\`, ห้าม `/login`)
- **ความเหมาะสมกับจอเล็กบน `LoginPage.tsx`:** ช่อง username/password ใช้ `autoCapitalize="none"` + `autoCorrect="off"`, ความกว้างปุ่ม Google คำนวณตามกรอบการ์ด (`min 220px`, `max 320px`), มีระยะห่างใต้แถบสลับ 3 ธีม (`Light` / `Blue` / `Dark`)

## 2. เปลือกหน้าจอ EOB & UX แบบ 2-Screen No-Scroll
อ้างอิงจาก [PdaLayout.tsx](file:///c:/code/whrmk/frontend/src/components/PdaLayout.tsx), [PdaHomePage.tsx](file:///c:/code/whrmk/frontend/src/pages/pda/PdaHomePage.tsx), และ [PdaReceivingPage.tsx](file:///c:/code/whrmk/frontend/src/pages/pda/PdaReceivingPage.tsx):

- **ใช้ API และฐานข้อมูลเดิม 100% (`0` ตาราง DB ใหม่):** แยกเฉพาะเปลือกหน้าจอใต้ `/pda/*` — ห้ามสร้าง Backend endpoint หรือตารางซ้ำซ้อนถ้าของเดิมตอบโจทย์แล้ว
- **โครงสร้างแนวตั้ง 1 คอลัมน์ (`360×640` Zero Horizontal Scroll):**
  - `max-w-lg mx-auto overflow-x-hidden` · **ไม่มี Sidebar** · **ไม่มีตารางกว้าง** · **ไม่ซ้อน Modal**
  - **Sticky Top Bar (`44px`):** โลโก้ + `WHRMK69 EOB`, สลับธีม 3 โหมด, ปุ่มสลับกลับ **`Desktop`**, ปุ่ม Logout
  - **Offline Banner:** ดัก `window` `online`/`offline` แสดงแถบสีแดงเตือนเมื่อ Wi-Fi คลังหลุด
  - **Sticky Bottom Bar (`≥ 48px`):** ปุ่มหลักใหญ่แตะง่ายแม้ใส่ถุงมือ (`touch target ≥ 44px`)
- **มาตรฐานแบรนด์ & หน่วยบรรจุ:**
  - รองรับครบทั้ง 3 ธีม (`Light`, `Blue`, `Dark`)
  - แสดงรหัสบรรจุภัณฑ์ใน UI เป็น **`PK`** (ไม่ใช่ `PKG`) ขณะส่ง `'PKG'` ไป Backend
  - เรียงปุ่มหน่วยบรรจุจากเล็ก → ใหญ่ (เช่น `ชิ้น → กล่อง → ลัง → เลท`) เฉพาะชั้นที่มีข้อมูลบนสินค้า

## 3. Unified Scan Parser & Backend Resolver
อ้างอิงจาก [scanParser.ts](file:///c:/code/whrmk/frontend/src/utils/scanParser.ts) และ `POST /api/inbound/scan-resolve` ใน [inbound.py](file:///c:/code/whrmk/backend/app/routers/inbound.py):

- **Thai Keyboard Auto-Fix (`fixThaiKeyboardLayout`):** แปลงอักขระไทย Kedmanee กลับเป็น ASCII QWERTY อัตโนมัติเมื่อเครื่อง PDA/คอมพ์ค้างแป้นภาษาไทยระหว่างยิงสแกน
- **Multi-Format Parser (`parseScanPayload`, cap `512` chars):**
  1. JSON object (`{ "sku": "DEMO-PK-01", "lot": "LOT-DEMO01", "exp": "2028-01-10", "qty": 2, "unit": "CTN" }`)
  2. Key-Value คั่นด้วย `|` หรือ `;` (`SKU=DEMO-PK-01|LOT=LOT-DEMO01|MFG=2026-01-10|EXP=2028-01-10|QTY=2|UNIT=CTN|DOC=PO-202612-0001`)
  3. GS1-128 parenthesized AIs (`(01)...(10)...(11)...(17)...(30)...`)
  4. เลขเอกสาร (`RCV-`, `PO-`, `MO-`) → `kind: 'DOC'`
  5. รหัสเดี่ยว (`SKU` / `Barcode` / `Bin Code` เช่น `WH01-RCV-01`) → `kind: 'SINGLE'`
- **Backend Read-Only Resolver (`POST /api/inbound/scan-resolve`):**
  - จัดลำดับจับคู่: `ORDER` (`RCV-`/`PO-`/`MO-`/`supplier_doc_no`) → `LOCATION` (`bin_code`) → `PRODUCT` (`barcode`/`sku` → `nickname` → `alt_codes` exact comma-token พร้อม `_escape_like()`) → `NOT_FOUND`
  - คืน `matched_line_id`, `remaining_qty`, และ `category_mismatch` จบใน 1 round-trip
- **2 โหมดนับอัตโนมัติในหน้ารับเข้า:**
  - **`PK` / `FG` → โหมด `นับสะสม` (Default):** ยิงทีละชิ้น/กล่อง/ลัง/เลท → แปลงเป็นหน่วยฐาน → เช็กไม่ให้เกิน `remaining_qty` → กดยืนยันครั้งเดียวได้ 1 Receipt ต่อ Lot
  - **`RM` / `BULK` → โหมด `กรอกจำนวน` (Default):** ยิงจับคู่บรรทัด + เติม `Lot/MFG/EXP` → โฟกัสช่องน้ำหนักรองรับ `qty_decimals` (เช่น 4 ตำแหน่ง)
- **กันพลาดหน้างานบน PDA:**
  - **Double-Scan Cooldown (`500ms`)** กันปืนยิงเบิ้ล + **ปุ่ม `ย้อนล่าสุด` (Undo stack)**
  - **Feedback 3 ระดับ (เสียง Beep + Vibration + สี):** 🟢 สำเร็จ (1 Beep) · 🟡 รอข้อมูลเพิ่มเช่น Lot/EXP/น้ำหนัก (2 Beep) · 🔴 Error/ผิดใบ/ผิดหมวด/เกินยอด (Beep ยาว + สั่น)
  - **Draft Recovery & Idempotency:** เก็บคิวชั่วคราวใน `sessionStorage` (`whrmk_pda_rcv_<orderId>`) กันจอดับ + แนบ UUID **`request_id`** ต่อ 1 รอบยืนยัน (ล้างเมื่อยืนยันสำเร็จเท่านั้น)
  - **Camera Fallback (Optional):** ใช้ `getUserMedia` + `BarcodeDetector` เมื่อหัวอ่านไม่พร้อม และ**ต้องสั่ง `track.stop()` ทุกครั้งเมื่อปิด/unmount**

## 4. Checklist เมื่อขยายเมนู EOB ใหม่ (ระยะที่ 2–4: จัดเก็บ / เบิกผลิต / จัดส่ง / โอนย้าย)
1. นำ [PdaLayout.tsx](file:///c:/code/whrmk/frontend/src/components/PdaLayout.tsx), [scanParser.ts](file:///c:/code/whrmk/frontend/src/utils/scanParser.ts), และ [deviceMode.ts](file:///c:/code/whrmk/frontend/src/utils/deviceMode.ts) กลับมาใช้ซ้ำ
2. เพิ่ม Route ใต้ `<Route path="/pda">` ใน [App.tsx](file:///c:/code/whrmk/frontend/src/App.tsx) พร้อมครอบ `<RequireMenu menu="...">`
3. เปิดการ์ดเมนูใน [PdaHomePage.tsx](file:///c:/code/whrmk/frontend/src/pages/pda/PdaHomePage.tsx) (กรองด้วย `can(menuKey, 'read')`) และเพิ่มปุ่มลัด `โหมด EOB (PDA)` ในหน้า Desktop คู่กัน
4. เรียกใช้ Transaction API เดิมที่ผ่าน [stock_service.py](file:///c:/code/whrmk/backend/app/services/stock_service.py) เท่านั้น พร้อม `request_id` (Idempotency) และ `DAMAGE` Location Guard

## 5. Security & Verification Gates
- **Zero XSS:** ห้ามใช้ `dangerouslySetInnerHTML`, `innerHTML`, หรือ `eval(` — แสดงข้อความที่สแกนผ่าน React text node เท่านั้น และจำกัด `maxLength={512}`
- **Zero-Trust Auth & RBAC:** ทุก `/pda/*` ต้องผ่าน `RequireAuth` + `RequireMenu` และทุก API บังคับ `require_permission(...)` (โหมดอุปกรณ์ไม่ใช้แทนการตรวจสิทธิ์)
- **Local-only Data Rule:** ใช้เฉพาะตัวอย่างสังเคราะห์ในเอกสาร/โค้ด/การทดสอบ (เช่น `DEMO-PK-01`, `RCV-PK-202612-0001`, `PO-202612-0001`, `LOT-DEMO01`, `WH01-RCV-01`) ตาม [AGENTS.md](file:///c:/code/whrmk/AGENTS.md)
- **ตรวจสอบก่อนส่งงาน:**
  1. `py_compile` + isolated in-memory SQLite (`StaticPool`) E2E สำหรับ `scan-resolve` (`ORDER`/`LOCATION`/`PRODUCT`/`%` escape/`category_mismatch`/`NOT_FOUND`), RBAC (`401`/`403`), และ `request_id` idempotency
  2. Unit check `deviceMode.ts` (`resolvePostLoginPath` บน `eob`/`desktop` + `isSafeInternalPath`) และ `scanParser.ts` (JSON/KV/GS1/DOC/Thai IME)
  3. XSS scan (`0 hits`) + `npm.cmd --prefix c:\code\whrmk\frontend run build` (`exit code 0`)
  4. ทดสอบ Browser จริงทั้ง `1280×800` และ **`360×640` mobile/touch** ครบ 3 ธีม (`Light`/`Blue`/`Dark`): `scrollWidth <= innerWidth`, Auto-Redirect ถูกฝั่ง และ `0` console errors
