---
name: whrmk-fast-verify
description: มาตรฐานการตรวจสอบงานแบบเร็วและลดการคลิกอนุมัติ (Fast Hands-Free Verify) ของ WHRMK69 — ใช้ชุดทดสอบอัตโนมัติ (py_compile, isolated SQLite E2E, XSS scan, TS build) เป็นค่าเริ่มต้น และไม่เรียก browser subagent / chrome_devtools MCP อัตโนมัติเว้นแต่ผู้ใช้สั่ง
---

# WHRMK69 Fast Hands-Free Verification & Low-Friction Workflow

ใช้ Skill นี้ทุกครั้งหลังแก้ไขโค้ด เพื่อให้งานตรวจสอบ **รวดเร็ว ปลอดภัย และลดหน้าต่างถามสิทธิ์ MCP ซ้ำๆ** สำหรับผู้ใช้

## 1. การตรวจสอบเริ่มต้น (Default Automated Verify — ไม่เรียก Browser MCP)
หลังแก้โค้ดเสร็จ ให้รันชุดตรวจอัตโนมัติที่จบในเครื่องโดยไม่เด้งถาม MCP:

- **Backend (เมื่อแก้ไฟล์ `.py`):**
  1. `py_compile` เฉพาะไฟล์ที่แก้ไข
  2. Static audit: ตรวจ duplicate routes (เช็กผ่าน `router.routes` ของแต่ละโมดูล + OpenAPI) และตรวจ `.ilike()` ต้องมี `escape="\\"`
  3. Isolated in-memory SQLite (`StaticPool`) E2E test — **ห้ามแตะ `backend/whrmk.db` จริง** และใช้ตัวอย่างสังเคราะห์เท่านั้น (เช่น `DEMO-001`)
  4. Read-only live `401` check บน endpoint ใหม่ (ถ้ามี dev server รันอยู่)
- **Frontend (เมื่อแก้ไฟล์ `.ts` / `.tsx` / `.css`):**
  1. XSS static scan (`dangerouslySetInnerHTML`, `.innerHTML =`, `.outerHTML =`, `document.write(`, `eval(`, `new Function(`) → **`0` hits**
  2. Unit check ฟังก์ชัน logic สำคัญ (ถ้ามี เช่น `deviceMode.ts`, `scanParser.ts`)
  3. `npm.cmd --prefix c:\code\whrmk\frontend run build` (`tsc -b && vite build`) → **`exit code 0`**

> **กฎสำคัญ:** **ห้ามเรียก `browser` subagent / `chrome_devtools` MCP อัตโนมัติ** เว้นแต่ผู้ใช้ขอให้เปิดตรวจหน้าเว็บ/ทดสอบ UI ในเบราว์เซอร์โดยตรง (เช่น *"เช็กหน้าจอจริงให้ด้วย"*, *"เปิดใน browser"*)

## 2. กฎลดแรงเสียดทานระหว่างทำงาน (Low-Friction Delivery)
- **Batch แบบขนาน:** รวมการอ่านไฟล์ แก้ไฟล์ และคำสั่งตรวจสอบที่ไม่ขึ้นต่อกันไว้ในรอบเดียว เพื่อลดจำนวน turn
- **ไม่รัน Dev Server ซ้ำ:** ไม่เปิด `uvicorn` / `vite` background daemon แข่งกับเซิร์ฟเวอร์ที่ผู้ใช้รันอยู่ใน IDE
- **GitHub Push Command:** ห้ามรัน `git commit` หรือ `git push` เอง ให้สรุปคำสั่ง **`cmd` บรรทัดเดียว** ที่เชื่อมด้วย `&&` และใช้ `git --no-pager diff --cached --name-only`
- **Local-only Data Rule:** ปฏิบัติตาม [AGENTS.md](file:///c:/code/whrmk/AGENTS.md) เสมอ — ห้ามอ่าน/แสดง `backend/.env` และห้ามนำข้อมูลลูกค้า/สต็อกจริงลงโค้ดหรือเอกสาร

## 3. คู่มือตั้งค่า Antigravity IDE (ฝั่งผู้ใช้ตั้งค่าเอง)
> **หมายเหตุ:** Skill นี้ควบคุมพฤติกรรมของ Agent เท่านั้น — หน้าต่างถามสิทธิ์และแถบ `Accept all` เป็นการตั้งค่าของตัว **Antigravity IDE**

1. **ลดกล่อง `Allow using this MCP tool?` (`Submit`):**
   - เมื่อเด้งขึ้นมา ให้เลือกข้อ **`3 Yes, and always allow`** (กดเลข `3` บนคีย์บอร์ด) แล้วกด **`Submit`** ครั้งเดียวจบ
   - หรือตั้งล่วงหน้าใน **Settings (⚙) → Permissions**
2. **ลดการกด `Accept all`:**
   - ไฟล์ถูกเขียนลงดิสก์จริงแล้วตั้งแต่ Agent แก้เสร็จ ไม่จำเป็นต้องกด `Accept all` ทุกครั้ง
   - เปิดโหมด **`Turbo`** และตรวจสอบ `antigravity.autoAcceptOnChat: true` ใน **Settings (`Ctrl + ,`)** เพื่อให้ข้อความแชทถัดไป Auto-accept รายการค้างอัตโนมัติ
