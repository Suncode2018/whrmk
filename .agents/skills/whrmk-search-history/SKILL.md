---
name: whrmk-search-history
description: มาตรฐานช่องค้นหาและประวัติค้นหา (1200ms pause, pin, 12 items, ซิงค์ users.ui_preferences.search_history) ใช้เฉพาะเมื่อแก้ไข useSearchHistory, SearchHistoryDropdown หรือเพิ่ม search scope ใหม่
---

# WHRMK69 Search UX & Server-Synced Search History

ใช้ Skill นี้ทุกครั้งเมื่อสร้าง แก้ไข หรือตรวจสอบช่องค้นหาและ Dropdown ประวัติการค้นหาในระบบ WHRMK69 เพื่อให้ทุกหน้าทำงานตรงกับต้นแบบหน้า **ข้อมูลสินค้า (`ProductsPage`)** และซิงค์ข้ามเครื่องได้อย่างปลอดภัย

## 1. มาตรฐานช่องค้นหา (Search UX & Backend Query)
- **Frontend Input:**
  - ใช้ Debounce **`250ms`** ก่อนยิง API (ยกเว้นหน้ารับเข้าแบบ `<form>` ที่กด Enter/ปุ่มค้นหา)
  - รองรับคีย์ลัด **`/`** เพื่อโฟกัสช่องค้นหา (ข้ามเมื่อโฟกัสอยู่ใน `INPUT`, `TEXTAREA`, `SELECT`, หรือ `contentEditable`)
  - มีปุ่มล้างคำค้นหา **`X`** ภายในช่อง และรีเซ็ตกลับหน้า `1` เมื่อคำค้นหรือตัวกรองเปลี่ยน
  - ใช้ `useSearchParams` ซิงค์ `?q=...` กับ URL ในหน้าข้อมูลหลัก (เช่น `products`, `suppliers`, `clients`)
  - **ค้นหาย้อนหลังเป็นช่วงละ 3 เดือน (3-Month Chunk):** แท็บ `ย้อนหลัง` (เช่น `/receiving`) ใช้ค่าเริ่มต้น **3 เดือนล่าสุด**, มีปุ่ม `◀ 3 เดือนก่อน` / `3 เดือนถัดไป ▶` ผ่าน [dateRanges.ts](file:///c:/code/whrmk/frontend/src/utils/dateRanges.ts) และ Backend บังคับช่วงไม่เกิน `93` วัน (`HTTP 400` หากเกิน)
- **Backend Query:**
  - แยกคำค้นแบบ **Multi-token AND** (สูงสุด `8` คำ) และต้อง **escape `%`, `_`, `\`** (`escape="\\"`) ก่อนส่งเข้า `.ilike()`
  - จัดอันดับผลลัพธ์ (Relevance Ranking): ตรงรหัสหลักเป๊ะ → ตรงรหัสรองเป๊ะ → ขึ้นต้นด้วยรหัส/ชื่อ → มีคำค้นอยู่ในชื่อ/รายละเอียด

## 2. กฎการบันทึกประวัติการค้นหา (ต้นแบบหน้า `ข้อมูลสินค้า`)
อ้างอิงการทำงานจาก [useSearchHistory.ts](file:///c:/code/whrmk/frontend/src/hooks/useSearchHistory.ts), [SearchHistoryDropdown.tsx](file:///c:/code/whrmk/frontend/src/components/SearchHistoryDropdown.tsx) และ [ProductsPage.tsx](file:///c:/code/whrmk/frontend/src/pages/ProductsPage.tsx):

- **Auto-record pause timer:** หน่วง **`1200ms`** หลังหยุดพิมพ์และโหลดเสร็จ (`!isLoading`) จึงค่อยบันทึก เพื่อกันคำค้างระหว่างพิมพ์รกประวัติ
- **เงื่อนไขการบันทึก:**
  - ความยาว **`2–120` ตัวอักษร** หลัง `trim()`
  - บันทึกเฉพาะคำที่ **ค้นเจอผลลัพธ์ (`resultCount > 0`)** พร้อมเก็บจำนวนผลลัพธ์ล่าสุด
  - กดเลือกคำจาก Dropdown → เรียก `recordSearch(chosen)` เพื่ออัปเดต `lastUsedAt` ให้ขึ้นบนสุด
- **การจัดระเบียบ & กันซ้ำ:**
  - **Prefix consolidation (`8s`):** รวมคำที่พิมพ์ต่อกันภายใน `8,000ms` (เช่น `DEMO` → `DEMO SERUM`) โดยไม่ทับรายการที่ปักหมุด
  - **No-op dedup (`60s`):** ข้ามการเขียน/ยิง API ซ้ำหากคำบนสุดตรงกัน (case-insensitive) และจำนวนผลลัพธ์เท่าเดิมภายใน `60,000ms`
  - **จำกัดจำนวน:** เก็บสูงสุด **`12` รายการต่อ scope** โดยเรียง **ปักหมุดไว้บนสุด → `lastUsedAt` ล่าสุด**
  - **ล้างประวัติแบบ 2 ขั้น:** คลิกแรกจะล้างเฉพาะคำที่ *ไม่ได้* ปักหมุด; หากเหลือแต่คำที่ปักหมุด คลิกอีกครั้งจึงล้างทั้งหมด
- **Keyboard Navigation:**
  - `ArrowDown` / `ArrowUp`: เลื่อนไฮไลต์รายการใน `filterHistoryItems(items, currentQuery)`
  - `Enter`: หากมีรายการที่ไฮไลต์ให้เลือกทันที (ถ้าอยู่ใน `<form>` เช่นหน้า `ReceivingPage` ต้องเรียก `e.preventDefault()` กัน form submit ซ้ำ)
  - `Escape` หรือคลิกนอก `searchBoxRef`: ปิด Dropdown และรีเซ็ตไฮไลต์

## 3. การซิงค์ข้ามเครื่อง (Server-Synced `ui_preferences`)
- **Storage:** เก็บใน `localStorage` (`whrmk_search_history:<scope>:<username>`) ควบคู่กับ **`users.ui_preferences.search_history`** ในฐานข้อมูล (JSON text — ไม่ต้องเพิ่มตารางใหม่)
- **API:** `PUT /api/auth/me/preferences` ([auth_users.py](file:///c:/code/whrmk/backend/app/routers/auth_users.py))
  - แก้ไขได้เฉพาะบัญชี `current_user` ของตัวเองเท่านั้น (ห้ามรับ `user_id` จาก client)
  - **Per-scope merge:** ส่ง `{ search_history: { [scope]: next } }` เพื่ออัปเดตเฉพาะ scope นั้นโดย **ห้ามทับ** scope อื่น, `pinned_menus`, หรือ `theme`
  - Backend ตรวจ whitelist `VALID_SEARCH_SCOPES`, deduplicate case-insensitive (เก็บสถานะ `pinned` ไว้หากรายการใดปักหมุดอยู่), เรียง pinned-first และตัดเหลือ `12` รายการ
- **Frontend Hydration & Optimistic UI:**
  - [AuthContext.tsx](file:///c:/code/whrmk/frontend/src/context/AuthContext.tsx) ใช้ `prefQueueRef` เรียงคิว `PUT` ป้องกันคำขอสลับลำดับ
  - อัปเดต UI + `localStorage` ทันที (`0ms`) และซิงค์เบื้องหลัง (catch error เงียบๆ ไม่ให้ UI ค้างเวลาออฟไลน์)
  - ดึงค่าจาก Server มาทับ `localStorage` ครั้งเดียวต่อการล็อกอิน (`hydratedPinsUserIdRef`) และ **auto-migrate** scope ที่ยังมีในเครื่องแต่ยังไม่มีบน Server ขึ้น DB อัตโนมัติ

## 4. Scope ที่เปิดใช้งาน & Checklist เพิ่มหน้าใหม่
**Scope ปัจจุบัน (7 หน้า):**
`products` · `inventory` · `suppliers` · `clients` · `receiving` · `ledger` · `orders`

**Checklist เมื่อต้องการเพิ่มช่องค้นหาใหม่:**
1. **`backend/app/routers/auth_users.py`** — เพิ่มชื่อ scope ใน `VALID_SEARCH_SCOPES`
2. **`frontend/src/types/index.ts`** — เพิ่มชื่อ scope ใน union `SearchHistoryScope`
3. **`frontend/src/hooks/useSearchHistory.ts`** — เพิ่มชื่อ scope ใน `SEARCH_HISTORY_SCOPES`
4. **หน้า React ใหม่** — ต่อ `useSearchHistory('<scope>', user?.username)`, `SearchHistoryDropdown` (ส่ง `items={searchHistory.items}`), `1200ms` pause timer, `ArrowUp/ArrowDown/Enter/Escape`, outside-click close และปุ่มล้าง `X`

## 5. Security & Verification Gates
- **ห้ามเก็บข้อมูลความลับหรือข้อมูลลูกค้าจริง** ในตัวอย่างโค้ด/Skill นี้ (อ้างอิง [AGENTS.md](file:///c:/code/whrmk/AGENTS.md)) — ใช้ตัวอย่างสังเคราะห์เท่านั้น (เช่น `DEMO-001`, `RCV-TEST`)
- **Zero XSS:** ห้ามใช้ `dangerouslySetInnerHTML`, `innerHTML`, หรือ `eval(` ใน dropdown หรือ history rendering
- **ตรวจสอบก่อนส่งงาน:**
  1. `py_compile` บน `api_schemas.py` และ `auth_users.py`
  2. ทดสอบ E2E บน SQLite ชั่วคราว: per-scope merge ไม่ทับ scope อื่น + `pinned_menus`/`theme` คงอยู่, dedup/pin/trim `12`, กรอง invalid scope และคำ `< 2` ตัวอักษร
  3. ทดสอบ unauthenticated `PUT /api/auth/me/preferences` คืน `HTTP 401`
  4. `npm.cmd --prefix c:\code\whrmk\frontend run build` (`tsc -b && vite build`) ผ่านด้วย `exit code 0`
