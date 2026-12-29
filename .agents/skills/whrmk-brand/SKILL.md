---
name: whrmk-brand
description: >-
  อัตลักษณ์แบรนด์และสไตล์ดีไซน์ WHRMK69 (3 ธีม Light/Blue/Dark, หมุดสี orange-500, ฟอนต์/tabular-nums, ป้าย PK, .owui-*, Thumbnails, และ Sidebar Collapsible Accordion)
  ใช้เฉพาะเมื่อออกแบบหรือแก้ไขสี ธีม ฟอนต์ ป้ายสถานะ รูปสินค้า ไอคอน หรือเลย์เอาต์ Sidebar/การ์ด/ตาราง
---

# WHRMK Brand Style & Design System

คู่มือนี้กำหนดมาตรฐานอัตลักษณ์แบรนด์และการออกแบบหน้าจอของระบบ **WHRMK — แวร์เฮาส์รวยมั่งคั่ง (Warehouse OS)** ภายใต้สไตล์ **Open WebUI Minimalist Theme** ที่เน้นความสะอาดตา อ่านง่าย คมชัด และใช้งานคลังสินค้าได้รวดเร็วทั้งโหมดสว่างและโหมดมืด

---

## 1. อัตลักษณ์แบรนด์ & น้ำเสียง (Brand Identity & Voice)

- **ชื่อแบรนด์หลัก:** `WHRMK69` *(ชื่อเต็ม: แวร์เฮาส์รวยมั่งคั่ง 69 / มั่งคั่งแล็บ)*
- **โลโก้หลัก:** ไฟล์ `frontend/public/logo-rmk69.png` (`/logo-rmk69.png`, ขนาด 512×512 PNG โปร่งใส) — ตราสัญลักษณ์ **`69 RMK`** สีกรมท่า แสดงในกรอบวงกลมพื้นขาว (`rounded-full bg-white ring-1 ring-neutral-200/80 dark:ring-white/15`) เพื่อความคมชัดทั้งโหมดสว่างและโหมดมืด และใช้เป็น Browser Favicon ด้วย
- **บุคลิกแบรนด์:** เรียบง่าย มืออาชีพ แม่นยำ เชื่อถือได้ (Minimal, Clinical, Industrial Precision)
- **น้ำเสียงของข้อความ (UX Copy):**
  - ใช้ภาษาไทยที่กระชับ ชัดเจน ลงมือทำได้ทันที (เช่น *"รับสินค้าเข้า"*, *"เบิกสินค้าออก (FEFO)"*, *"งานค้างส่งเร่งด่วน"*)
  - ใส่วงเล็บคำศัพท์มาตรฐานสากลเฉพาะจุดที่ช่วยให้ทีมคลังเข้าใจเร็วขึ้น เช่น `FG`, `RM`, `PK`, `SEMI`, `BULK`, `FEFO`, `SKU`, `Lot`, `Min Stock`, `Adjust` *(ใช้ป้าย **`PK`** สำหรับบรรจุภัณฑ์ใน UI แทน `PKG`)*
  - ข้อความแจ้งเตือน/Error ต้องบอก **สาเหตุและสิ่งที่จะต้องทำต่อ** พร้อมระบุรหัส `SKU` หรือเลขที่เอกสารเมื่อเกี่ยวข้อง

---

## 2. โทนสีและธีม (Color Palette & Theme Tokens)

> **ธีมเริ่มต้น (Default Theme): Light Mode**
> `frontend/index.html` ไม่มี `class="dark"` และ `ThemeContext.tsx` รองรับ **3 ธีม** คือ **`Light` (Default)**, **`Blue`** (`class="theme-blue"`, โทน Slate-Blue & Cobalt `#eef3f9` / `#1a73e8`), และ **`Dark`** (`class="dark"`) โดยบันทึกใน `localStorage` คีย์ `whrmk_theme` และ **ซิงค์รายบัญชีข้ามเครื่อง** ผ่าน `users.ui_preferences.theme` (`PUT /api/auth/me/preferences`)

### สีพื้นผิวหลัก (Surfaces)
| บทบาท | Light Mode *(Default)* | Blue Mode (`theme-blue`) | Dark Mode |
| :--- | :--- | :--- | :--- |
| **Sidebar** | `#f9f9f9` (`bg-[#f9f9f9]`) | `#f5f8fc` / `#ffffff` | `#0d0d0d` (`dark:bg-[#0d0d0d]`) |
| **Main Workspace** | `#ffffff` (`bg-white`) | `#eef3f9` | `#171717` (`dark:bg-[#171717]`) |
| **Card / Modal / Table Container** | `#ffffff` (`bg-white`) | `#ffffff` (`#dde6f2` border) | `#212121` (`dark:bg-[#212121]`) |
| **Table Header** | `bg-neutral-50/80` | `#f5f8fc` | `dark:bg-[#1b1b1b]` |
| **Input / Search Bar** | `bg-neutral-50` / `bg-neutral-100/90` | `#ffffff` (`#cbd5e1` border, `#2563eb` focus) | `dark:bg-[#171717]` / `dark:bg-[#212121]` |
| **Border (ขอบบางพิเศษ)** | `border-neutral-200/80` | `#dde6f2` | `dark:border-white/[0.07]` – `[0.08]` |
| **Primary Button** | `bg-neutral-900 text-white` | `#1a73e8` (`hover: #1557b0`) | `dark:bg-white dark:text-neutral-950` |

### สีสถานะที่มีความหมาย (Semantic Accents)
ใช้สีฉูดฉาดเฉพาะกับ **Badge สถานะ, ไอคอนเตือน, หมุดเมนู และตัวเลขสำคัญ** เท่านั้น ห้ามใช้เป็นสีพื้นหลังหลักของหน้า:

| ความหมาย | สีที่ใช้ | ตัวอย่างการใช้งาน |
| :--- | :--- | :--- |
| **ปกติ / สำเร็จ / รับเข้า / FG** | `emerald` (`bg-emerald-500/15 text-emerald-700 dark:text-emerald-400`) | สต็อกปกติ, `INBOUND`, ประเภท `FG`, พร้อมส่ง/เสร็จสิ้น |
| **ปักหมุดเมนู / จัดเรียงหมุด** | `orange` (`orange-500`, e.g. `text-orange-500`) | ไอคอนหมุดปักเมนู, ป้ายลำดับหมุด, ปุ่ม Unlock/ลากจัดเรียง *(แยกจาก `amber` แจ้งเตือน และไม่ใช้สีแดง `red`)* |
| **เฝ้าระวัง / ใกล้หมด / เบิกออก / PK** | `amber` (`bg-amber-500/15 text-amber-700 dark:text-amber-300`) | `Low Stock`, ใกล้หมดอายุ (≤30 วัน), `OUTBOUND`, `PK`, ความด่วน `HIGH` |
| **ข้อมูล / โอนย้าย / คุมล็อต / RM** | `sky` (`bg-sky-500/15 text-sky-700 dark:text-sky-300`) | `TRANSFER`, ประเภท `RM`, `WEIGHING`/`MIXING`, แบ่งส่ง |
| **พิเศษ / ปรับยอด / QC / SEMI** | `purple` (`bg-purple-500/15 text-purple-700 dark:text-purple-300`) | `ADJUSTMENT`, `MICRO_QC`, ประเภท `SEMI` |
| **วิกฤต / หมดอายุ / ด่วนมาก / Error** | `red` (`bg-red-500/15 text-red-700 dark:text-red-400`) | `EXPIRED`, `URGENT` (ด่วนมาก), `RM_WAIT`, ข้อผิดพลาดระบบ |

---

## 3. ตัวอักษรและการจัดวางตัวเลข (Typography)

อ้างอิงจาก `frontend/tailwind.config.js`:
- **ข้อความทั่วไป (`font-sans`):** `Inter`, `"Noto Sans Thai"`, `system-ui`, `sans-serif`
- **รหัสอ้างอิง (`font-mono`):** `"JetBrains Mono"`, `ui-monospace`, monospace — **ต้องใช้กับ `SKU`, `Barcode`, `Bin Code`, `Lot Number`, `Doc No`, `Order No`, `@username` และ `email` ทุกจุด**
- **ตัวเลขจำนวน & เงิน (`tabular-nums`):** **ต้องใส่คลาส `tabular-nums` กับตัวเลขสต็อก, ราคา, มูลค่า, KPI และเปอร์เซ็นต์ทุกจุด** เพื่อให้หลักตัวเลขตรงแนวเดียวกันในตาราง
- **สมดุลตัวอักษรย่ออังกฤษในชื่อเมนูภาษาไทย:** ย่อ **`RM/PK`** ลง **20% (`text-[0.8em]`)** ผ่าน helper `renderMenuLabel()` ใน [navItems.ts](file:///c:/code/whrmk/frontend/src/config/navItems.ts) (ใช้ทั้ง Sidebar, หัวหน้า `currentPage` และการ์ดเมนู โดยคง string `item.label` เดิมสำหรับ `title` / `aria-label`)

---

## 4. มาตรฐานคอมโพเนนต์ (`.owui-*` Components)

ใช้คลาสมาตรฐานจาก `frontend/src/index.css` เสมอ:
- **`.owui-card`:** การ์ดและกรอบตาราง (`rounded-2xl` + ขอบบาง `border-neutral-200/80 dark:border-white/[0.07]`)
- **`.owui-pill-input`:** ช่องค้นหา/สแกนบาร์โค้ดและ Filter หลักเหนือตาราง (ทรงแคปซูล `rounded-2xl`)
- **`.owui-input`:** ช่องกรอกข้อมูลในฟอร์มและ Modal (`rounded-xl`)
- **`.owui-btn-primary` / `.owui-btn-secondary` / `.owui-btn-ghost`:** ปุ่มแอ็กชันหลัก / รอง / ไอคอน (`rounded-xl`)
- **`.owui-table-th` / `.owui-table-td`:** หัวตารางและเซลล์ข้อมูลมาตรฐาน
- **Icons:** ใช้ **Lucide React** (`lucide-react`) ขนาดมาตรฐาน `w-4 h-4` (ในปุ่ม/เมนู) หรือ `w-3.5 h-3.5` (ใน Badge/ตารางย่อย)

---

## 5. มาตรฐานรูปภาพสินค้า (Product Thumbnails — Nano Banana Style)

- เก็บไฟล์ไว้ที่ `frontend/public/thumbnails/*.png` (อ้างอิงด้วย `/thumbnails/<name>.png` เพื่อให้สอดคล้องกับ CSP `img-src 'self'`)
- สไตล์บังคับ: **Square 1:1**, ภาพบรรจุภัณฑ์สไตล์คลินิก/สกินแคร์มินิมอล, พื้นหลังสตูดิโอสีเทาอ่อนสะอาด (`#f4f4f5`) เงาเบา ๆ, **ไม่มีข้อความ โลโก้ หรือลายน้ำ**
- การแสดงผลในตาราง: `w-8 h-8` หรือ `w-10 h-10 rounded-lg object-cover border border-neutral-200/80 dark:border-white/[0.08] shrink-0 bg-neutral-100`

---

## 6. กฎเหล็ก DO / DON'T ด้านสไตล์แบรนด์

- **DO:** รักษาพื้นหลังที่สบายตาในทั้ง 3 ธีม (**Light**, **Blue**, **Dark**) และตรวจสอบความคมชัด (Contrast) ทุกครั้งเมื่อเพิ่มหน้าหรือคอมโพเนนต์ใหม่
- **DO:** ใช้สี **`orange-500`** สำหรับหมุดเมนู (Pins / Unlock / Drag) เพื่อแยกชัดเจนจาก `amber` (แจ้งเตือน) และ `red` (อันตราย/Error)
- **DO:** จัดกลุ่มเมนู 4 หมวดหลัก (**`ปักหมุด`**, **`งานคลัง`**, **`รายงาน`**, **`ข้อมูลหลัก`**) ให้สอดคล้องกันทั้งหน้าเมนู (`/`) และ Sidebar แบบ **Collapsible Accordion** (ย่อเป็นค่าเริ่มต้น, ขยายอัตโนมัติตามหน้าที่เปิดอยู่, ซิงค์ลำดับหมุดผ่าน `users.ui_preferences`)
- **DON'T:** **ห้าม**ใช้สีแดง (`red`) กับไอคอนปักหมุดเมนู และ**ห้าม**ใช้ Gradient สีฉูดฉาดหรือสีนีออนเป็นพื้นหลังการ์ด/ปุ่มหลัก
- **DON'T:** **ห้าม**โหลดรูปภาพหรือฟอนต์จาก CDN ภายนอกที่ไม่ได้อยู่ใน CSP ของ `deploy/nginx-whrmk.conf`
- **DON'T:** **ห้าม**เขียนสไตล์ปุ่มหรือ Input แบบสุ่มนอกเหนือจากคลาส `.owui-*` โดยไม่มีเหตุผลจำเป็น
