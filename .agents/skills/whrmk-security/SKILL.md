---
name: whrmk-security
description: >-
  มาตรฐานความปลอดภัยระดับ Production (Web & API Security Hardening) สำหรับระบบคลังสินค้า WHRMK
  เพื่อเตรียมขึ้นใช้งานบนอินเทอร์เน็ตสาธารณะภายใต้โดเมน www.whrmk.co.th และโดเมนภาษาไทย IDN
  แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย ใช้ Skill นี้ทุกครั้งเมื่อพัฒนาหรือตรวจสอบระบบ Login/JWT, สิทธิ์ RBAC,
  CORS/TrustedHost, Punycode/SSL, Security Headers (CSP/HSTS), Rate Limiting, การป้องกัน Race Condition ของสต็อก,
  การป้องกัน CSV Injection และการตั้งค่า Nginx/Cloudflare สำหรับ Production
---

# WHRMK Public Web Security Skill

Skill นี้เป็นคู่มือบังคับด้านความมั่นคงปลอดภัย (Security Runbook) เนื่องจากระบบ **WHRMK** จะถูกนำไปเปิดใช้งานบนอินเทอร์เน็ตสาธารณะจริงที่โดเมน:
- โดเมนภาษาอังกฤษหลัก: **`www.whrmk.co.th`** (และ `whrmk.co.th`)
- โดเมนภาษาไทย (IDN): **`แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย`**
  - ค่า ASCII Punycode มาตรฐาน: **`xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h`**

---

## 1. การเลือกอ่านเอกสารอ้างอิง (Progressive Disclosure)

เปิดอ่านเฉพาะไฟล์ใน `references/` ที่ตรงกับงานด้านความปลอดภัยที่กำลังดำเนินการ:

| หมวดหมู่ความปลอดภัย | เมื่อใดที่ต้องเปิดอ่าน | เอกสารอ้างอิง |
| :--- | :--- | :--- |
| **1. โดเมนคู่, Punycode, TLS, CORS & Headers** | ตั้งค่า `www.whrmk.co.th` คู่กับ `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย`, ตั้งค่า Nginx/Cloudflare, SSL, `CORS_ORIGINS`, `TrustedHost`, `CSP`, `HSTS` | [domain-tls-cors-headers.md](./references/domain-tls-cors-headers.md) |
| **2. การยืนยันตัวตน, เซสชัน & สิทธิ์ (Auth & RBAC)** | แก้ไขระบบ Login, JWT/Cookie, ป้องกันยิงรหัสผ่าน (Rate Limit), ปิด `/docs` บน Prod, ลบปุ่มรหัสผ่านตัวอย่าง และตรวจสิทธิ์ `admin`/`staff` | [auth-session-rbac.md](./references/auth-session-rbac.md) |
| **3. ความปลอดภัย API, ข้อมูลสต็อก & Audit Log** | ป้องกันสต็อกเพี้ยนเมื่อยิงพร้อมกัน (`FOR UPDATE`), ป้องกัน CSV Formula Injection บน Excel, กรอง Input, ซ่อน Stack Trace, บันทึก Audit & PDPA | [api-data-audit-hardening.md](./references/api-data-audit-hardening.md) |

*(คู่มือและตัวอย่างคำสั่งสำหรับผู้พัฒนา ดูได้ที่ [USAGE.md](./USAGE.md) และใช้ควบคู่กับมาตรฐานการพัฒนาใน [whrmk-sdlc](../whrmk-sdlc/SKILL.md))*

---

## 2. กฎเหล็กด้านความปลอดภัย 8 ข้อสำหรับ Public Web (Non-Negotiable Rules)

1. **ต้องระบุ Punycode ของโดเมนภาษาไทยเสมอ:**
   เบราว์เซอร์ทุกค่ายจะแปลง `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย` เป็น `xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h` ใน Header `Origin` และ `Host` เสมอ ห้ามใส่เฉพาะภาษาไทยล้วนใน `CORS_ORIGINS`, `TrustedHostMiddleware`, ใบรับรอง SSL หรือ `server_name` ของ Nginx เด็ดขาด
2. **บังคับ HTTPS 100% และล็อก Origin ที่ได้รับอนุญาตเท่านั้น:**
   ห้ามตั้งค่า `allow_origins=["*"]` บน Production เด็ดขาด ต้อง Whitelist เฉพาะ `https://www.whrmk.co.th`, `https://whrmk.co.th` และ Punycode `https://xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h` (หรือทำ 301 Redirect มารวมที่ Canonical Domain เดียว)
3. **ห้ามปล่อยข้อมูลบัญชีทดสอบและหน้า Swagger เปิดสาธารณะบน Production:**
   เมื่อ `APP_ENV=production`:
   - ต้องปิด `/docs`, `/redoc`, และ `/openapi.json` ของ FastAPI ไม่ให้บอทสแกนโครงสร้าง API
   - ห้ามรัน Seed รหัสผ่าน `admin123` / `staff123` และต้องซ่อนปุ่มกดเลือกบัญชีทดสอบและแผง **Google Login (DEV TEST)** ในหน้า `LoginPage.tsx` (`!import.meta.env.PROD`)
   - Endpoint `POST /api/auth/google/dev-test` ต้องคืน `HTTP 404 Not Found` ทันที และ `GET /api/auth/google/config` ต้องคืน `dev_test_enabled=false`
   - แอปต้องปฏิเสธการสตาร์ท (`RuntimeError`) ทันทีหาก `SECRET_KEY` ยังเป็นค่า Default
4. **ป้องกันการสุ่มรหัสผ่าน (Brute-Force Defense):**
   Endpoint `/api/auth/login`, `/api/auth/token`, `/api/auth/google` และ `/api/auth/google/dev-test` ต้องมี Rate Limit (เช่น ไม่เกิน 5 ครั้งต่อ 1 นาทีต่อ IP / ล็อก 15 นาทีเมื่อผิดเกินกำหนด) และไม่เปิดเผยว่า "ไม่พบชื่อผู้ใช้" หรือ "รหัสผ่านผิด" แยกกัน (ใช้ข้อความรวมข้อความเดียวเสมอ)
5. **เพิกถอนสิทธิ์ได้ทันที (Immediate Session Revocation):**
   ทุกครั้งที่ตรวจ JWT ใน `get_current_user` ต้องเช็ก `user.is_active == True` (และ `token_version` หากมีการเปลี่ยนรหัสผ่าน) จากฐานข้อมูลเสมอ พร้อมกำหนดอายุเซสชันตามกะการทำงาน (เช่น 8–9 ชั่วโมง)
6. **ป้องกัน Race Condition ตอนตัดสต็อกบนเว็บออนไลน์:**
   บน PostgreSQL เมื่อทำรายการ `OUTBOUND`, `TRANSFER`, `ADJUSTMENT` ต้องล็อกแถวข้อมูลสต็อกด้วย `with_for_update()` เพื่อป้องกันพนักงานหลายจุดยิงตัดสต็อกพร้อมกันในเสี้ยววินาทีแล้วทำให้ยอดติดลบ
7. **ป้องกัน CSV Formula Injection (Excel Exploit):**
   ข้อมูลข้อความที่ผู้ใช้กรอกได้ (ชื่อสินค้า, หมายเหตุ, เลขอ้างอิง, ชื่อคู่ค้า) หากขึ้นต้นด้วยอักขระสูตร `=`, `+`, `-`, `@`, `\t`, `\r` ต้องเติมเครื่องหมาย `'` นำหน้าก่อน Export ออกเป็นไฟล์ `.csv` เสมอ
8. **ซ่อนรายละเอียดข้อผิดพลาดภายใน (No Info Leak):**
   ห้ามส่ง Python Traceback, ชื่อตาราง SQL หรือ Path ไฟล์ในเซิร์ฟเวอร์กลับไปใน HTTP 500 Response เด็ดขาด ให้บันทึกไว้ใน Server Log และส่งข้อความภาษาไทยทั่วไปกลับไปแทน

---

## 3. ขั้นตอนตรวจสอบความปลอดภัยก่อนขึ้นเว็บจริง (Security Gate Workflow)

1. **ตรวจการตั้งค่าโดเมน & Headers:** เทียบกับเช็กลิสต์ใน [domain-tls-cors-headers.md](./references/domain-tls-cors-headers.md)
2. **ตรวจระบบ Auth & สิทธิ์ทุก Endpoint:** เทียบกับเกณฑ์ใน [auth-session-rbac.md](./references/auth-session-rbac.md) (ยืนยันว่าไม่มี API ใดลืมใส่ `Depends(get_current_user)` ยกเว้น `/api/health`, `/api/auth/login`, `/api/auth/token`, `/api/auth/google/config`, `/api/auth/google` และ `/api/auth/google/dev-test` เฉพาะ dev)
3. **ตรวจช่องโหว่ข้อมูล & Concurrency:** เทียบกับเกณฑ์ใน [api-data-audit-hardening.md](./references/api-data-audit-hardening.md)
4. **รัน Build & Regression Check:** รัน Verification Gate ใน `whrmk-sdlc` เพื่อให้มั่นใจว่าการเพิ่มระบบความปลอดภัยไม่ทำให้ฟังก์ชันคลังสินค้าเดิมเสียหาย
