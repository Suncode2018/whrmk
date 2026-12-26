---
name: whrmk-rules
description: >-
  กฎบังคับด้านความปลอดภัย (Security Rules & Hard Guardrails) ของโปรเจกต์คลังสินค้า WHRMK
  ใช้กฎชุดนี้ทุกครั้งเมื่อเขียน แก้ไข หรือตรวจสอบโค้ด Backend/Frontend, ระบบ Login/JWT/Google Login,
  สิทธิ์ RBAC, ข้อมูลสต็อก/ใบงานผลิต, การส่งออก CSV, ตัวแปรสภาพแวดล้อม .env และการตั้งค่า Production
---

# WHRMK Security Rules (กฎบังคับด้านความปลอดภัย)

ไฟล์นี้สรุปกฎเหล็กแบบ **DO / DON'T** ที่ต้องปฏิบัติตามอย่างเคร่งครัดในทุกการแก้ไขโค้ดของโปรเจกต์ **WHRMK**
*(ดูรายละเอียดเชิงลึกและแม่แบบการตั้งค่าได้ที่ [whrmk-security](../whrmk-security/SKILL.md) และมาตรฐานการพัฒนาที่ [whrmk-sdlc](../whrmk-sdlc/SKILL.md))*

---

## 1. การยืนยันตัวตน, เซสชัน & Google Login (Auth Rules)

- **DO:** ตรวจสอบ `user.is_active == True`, `user.approval_status == "APPROVED"` และ `user.token_version == payload["ver"]` จากฐานข้อมูลใน `get_current_user` ทุกคำขอ
- **DO:** เมื่อเปลี่ยน `role`, `is_active`, `password`, `email` หรืออนุมัติ/ปฏิเสธผู้ใช้ ต้องบวก `token_version += 1` เสมอ (และถ้าเปลี่ยน `email` ต้องล้าง `google_sub = None`)
- **DO:** ใช้ `POST /api/auth/google` แบบ **Pending Approval Only** — บัญชี Google ใหม่ที่ยังไม่อยู่ในระบบจะถูกสร้างเป็น `approval_status="PENDING"`, `is_active=False`, `role="staff"` และ **ห้ามออก JWT Token** จนกว่า Admin จะกดอนุมัติผ่าน `POST /api/users/{id}/approve` (Fail-closed ด้วย `HTTP 503` หากยังไม่ตั้งค่า `GOOGLE_CLIENT_ID`)
- **DO:** บังคับ Rate Limit กับทุก Auth Endpoint: `/api/auth/login`, `/api/auth/token`, `/api/auth/google`, `/api/auth/google/dev-test`
- **DO:** คืนข้อความ Error รวมข้อความเดียว (`"ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง"`) และใช้ `verify_password_constant_time` เพื่อป้องกัน Username Enumeration และ Timing Attack
- **DON'T:** **ห้าม**ออก JWT หรือให้สิทธิ์เข้าใช้งานคลังสินค้ากับบัญชีที่ `approval_status` เป็น `PENDING` หรือ `REJECTED` เด็ดขาด
- **DON'T:** **ห้าม**ปล่อย `POST /api/auth/google/dev-test` ทำงานบน Production (ต้องคืน `HTTP 404` ทันทีเมื่อ `APP_ENV=production`) และต้องซ่อนแผงบัญชีทดสอบ/DEV TEST ใน `LoginPage.tsx` ด้วย `!import.meta.env.PROD`
- **DON'T:** **ห้าม**รัน Seed รหัสผ่านตัวอย่าง (`admin123` / `staff123`) หรือสตาร์ทแอปด้วย `SECRET_KEY` ค่า Default เมื่อ `APP_ENV=production`

---

## 2. การควบคุมสิทธิ์ฝั่งเซิร์ฟเวอร์ (Strict RBAC & Per-User Menu CRU Matrix)

- **DO:** ใช้ `require_permission(menu_key, "read" | "create" | "update")` หรือ `require_any_read(...)` จาก `app/core/permissions.py` (ตาราง `user_menu_permissions`) คุมทุก Endpoint โดยฝั่ง `staff` ต้องมีสิทธิ์ตรงตามเมนูและการกระทำที่ Admin อนุมัติไว้ (Default Deny)
- **DO:** บังคับกฎ Cascade ทั้งฝั่ง Backend และ UI: ติ๊ก `C` หรือ `U` → เปิด `R` อัตโนมัติ, ปิด `R` → ปิด `C` และ `U` อัตโนมัติ, และ Strip เมนู `users` ออกจากสิทธิ์ของ `staff` เสมอ
- **DO:** สงวนสิทธิ์ `require_admin` สำหรับการลบ (`DELETE`), การจัดการ `/api/users*` (รวม `/approve`, `/reject`, `/permissions`), การปรับยอดสต็อก (`ADJUSTMENT`), และการแก้ไข `target_qty`/`due_date`/`priority` ในใบงานผลิต
- **DO:** เมื่อแก้สิทธิ์เมนู (`PATCH /api/users/{id}/permissions`) ต้องบวก `token_version += 1` เพื่อเพิกถอนเซสชันเดิมทันที และบันทึก `USER_PERMISSIONS_UPDATED`
- **DON'T:** **ห้าม**พึ่งพาการซ่อนปุ่ม/เมนูบน React UI เพื่อควบคุมสิทธิ์แทนการเช็กฝั่ง FastAPI

---

## 3. โดเมนคู่, Punycode, CORS, TrustedHost & Security Headers

- **DO:** ระบุรหัส ASCII Punycode ของ `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย` (`xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h`) ทั้ง Apex และ `www` ใน `CORS_ORIGINS`, `TRUSTED_HOSTS`, SSL SANs และ Nginx `server_name`
- **DO:** ปิด `/docs`, `/redoc`, `/openapi.json` เมื่อ `APP_ENV=production`
- **DO:** คงชุด Security Headers (`HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`) โดย CSP อนุญาตเฉพาะ `self`, Google Fonts และ `https://accounts.google.com/gsi/*` สำหรับ Google Sign-In
- **DON'T:** **ห้าม**ใช้ `allow_origins=["*"]` หรือ `TRUSTED_HOSTS=["*"]` บน Production
- **DON'T:** **ห้าม**เชื่อ `X-Forwarded-For` จากภายนอกโดยไม่ผ่านการกรอง `TRUSTED_PROXY_IPS`

---

## 4. ข้อมูลสต็อก, ฐานข้อมูล & ไฟล์ `.env`

- **DO:** แก้ไขยอด `stock_balances.quantity` ผ่าน `app/services/stock_service.py::create_stock_transaction` เท่านั้น (Immutable Ledger Rule) และล็อกแถวด้วย `.with_for_update()` เมื่อไม่ใช่ SQLite
- **DO:** ระบุ `dotenv_path=Path(__file__).resolve().parents[2] / ".env"` ใน `config.py` เพื่อให้โหลดเฉพาะ `backend/.env` เท่านั้น
- **DO:** ใช้ ORM ของ `SQLModel`/`SQLAlchemy` (Parameterized Queries) และเพิ่มคอลัมน์ใหม่ผ่าน `_ensure_additive_migrations()`
- **DON'T:** **ห้าม**เขียน Raw SQL ที่นำ Input จากผู้ใช้มาต่อ String หรือผูกติดกับ SQLite เท่านั้น
- **DON'T:** **ห้าม** Commit ไฟล์ `.env`, `SECRET_KEY`, รหัสผ่าน DB หรือ `whrmk.db` ที่มีข้อมูลจริงขึ้น Git

---

## 5. การกรอง Input, Export CSV, XSS & การซ่อน Error

- **DO:** กำหนด `max_length` และขอบเขตตัวเลข (`ge`/`le`) ใน Pydantic Schema ทุกตัว (`*Create` / `*Update`) ให้สอดคล้องกับขนาดคอลัมน์ในฐานข้อมูล
- **DO:** ส่งออกไฟล์ CSV ผ่าน `exportToCsv()` ใน `frontend/src/utils/format.ts` เสมอ (มี `sanitizeCsvFormula` ป้องกัน Excel Formula Injection `=`, `+`, `-`, `@`, `\t`, `\r`)
- **DO:** ใช้ Global Exception Handler คืนข้อความภาษาไทยทั่วไปสำหรับ HTTP 500 และบันทึก Traceback ลง Server Log เท่านั้น
- **DON'T:** **ห้าม**ใช้ `dangerouslySetInnerHTML`, `innerHTML` หรือ `eval(` ในโค้ด Frontend
- **DON'T:** **ห้าม**พิมพ์รหัสผ่าน, JWT Token หรือข้อมูลส่วนบุคคล (PDPA) ลงใน Application Log

---

## 6. การบันทึก Security Audit Log (`app/core/audit.py`)

ต้องเรียก `log_security_event(...)` ทุกครั้งเมื่อเกิดเหตุการณ์สำคัญต่อไปนี้:
- Auth: `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGIN_RATE_LIMITED`, `LOGIN_INACTIVE_USER`
- Google Auth: `LOGIN_GOOGLE_SUCCESS`, `LOGIN_GOOGLE_DEV_TEST`, `LOGIN_GOOGLE_PENDING_CREATED`, `LOGIN_GOOGLE_PENDING`, `LOGIN_GOOGLE_REJECTED`, `LOGIN_GOOGLE_INVALID_TOKEN`
- ผู้ใช้งาน: `USER_CREATED`, `USER_UPDATED`, `USER_APPROVED`, `USER_REJECTED`, `USER_PERMISSIONS_UPDATED` (ระบุรายการฟิลด์/เมนูที่เปลี่ยน)
- สต็อกและต้นทุน: `STOCK_ADJUSTMENT`, `PRODUCT_COST_UPDATED` (บันทึก `old_cost`, `new_cost`)
- ใบงานผลิต: `ORDER_CREATED`, `ORDER_UPDATED`, `ORDER_MILESTONE_ADDED`, `ORDER_DELETED`

---

## 7. เช็กลิสต์ตรวจความปลอดภัยด่วนก่อนจบงาน

1. **Backend Check:** ทดสอบ Endpoint ที่แก้ว่าคืน `401` เมื่อไม่มี Token, `403` เมื่อ `staff` เรียกงาน `admin`, และ `422` เมื่อส่งข้อมูลเกิน `max_length`
2. **Production Guard Check:** ตรวจว่า `APP_ENV=production` บล็อก `SECRET_KEY` ค่า Default และ `POST /api/auth/google/dev-test` คืน `404`
3. **Frontend Build & XSS Scan:** รัน `npm.cmd --prefix c:\code\whrmk\frontend run build` ผ่าน 100% และไม่มี `dangerouslySetInnerHTML`/`innerHTML`/`eval(`
