---
name: whrmk-security
description: มาตรฐานความปลอดภัย Web & API ระดับ Production ของ WHRMK69 (Auth/JWT/Google Pending Approval, RBAC CRU, CORS/TrustedHost/Punycode, CSP/HSTS, Rate Limit, Audit Log, CSV Injection, Nginx) ใช้เฉพาะเมื่อแก้ไขระบบความปลอดภัย Auth/สิทธิ์/Deploy/Production
---

# WHRMK69 Security Rules & Public Web Hardening

คู่มือบังคับด้านความมั่นคงปลอดภัยสำหรับใช้งานสาธารณะที่ `www.whrmk.co.th` (`whrmk.co.th`) และโดเมนภาษาไทย IDN `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย` (`xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h`) *(กฎฐานข้อมูล/XSS/Fast Verify ทั่วไปอยู่ใน [AGENTS.md](file:///c:/code/whrmk/AGENTS.md))*

## 1. เอกสารอ้างอิงเชิงลึก (เปิดเฉพาะหมวดที่กำลังทำ)
| หมวดหมู่ | เมื่อใดที่ต้องเปิดอ่าน | ไฟล์อ้างอิง |
| :--- | :--- | :--- |
| **โดเมนคู่, Punycode, TLS, CORS & Headers** | Nginx/Cloudflare, SSL SANs, `CORS_ORIGINS`, `TrustedHost`, `CSP`, `HSTS` | [domain-tls-cors-headers.md](./references/domain-tls-cors-headers.md) |
| **Auth, Session, Google Login & RBAC** | Login/JWT, Rate Limit, Pending Approval, Per-User Menu CRU | [auth-session-rbac.md](./references/auth-session-rbac.md) |
| **API, Stock Concurrency, CSV & Audit** | `FOR UPDATE`, CSV Formula Guard, Pydantic, No Info Leak, PDPA | [api-data-audit-hardening.md](./references/api-data-audit-hardening.md) |

*(ดูตัวอย่างคำสั่งได้ที่ [USAGE.md](./USAGE.md) และกรอบวางแผน/SDLC ที่ [whrmk-lean-secure-design](../whrmk-lean-secure-design/SKILL.md))*

## 2. กฎเหล็ก Auth, Session & Google Login (DO / DON'T)
- **DO:** ตรวจ `user.is_active == True`, `user.approval_status == "APPROVED"` และ `user.token_version == payload["ver"]` จาก DB ใน `get_current_user` ทุกคำขอ
- **DO:** เมื่อแก้ `role`, `is_active`, `password`, `email`, `permissions` หรืออนุมัติ/ปฏิเสธผู้ใช้ ต้องบวก **`token_version += 1`** เสมอ (แก้ `email` ต้องล้าง `google_sub = None`)
- **DO:** Google Login (`POST /api/auth/google`) ใช้แบบ **Pending Approval Only** — บัญชีใหม่สร้างเป็น `PENDING`, `is_active=False`, `role="staff"` ห้ามออก JWT จนกว่า Admin กด `/approve` (Fail-closed `HTTP 503` หากไม่มี `GOOGLE_CLIENT_ID`)
- **DO:** บังคับ Rate Limit กับ `/api/auth/login`, `/api/auth/token`, `/api/auth/google`, `/api/auth/google/dev-test` และคืนข้อความ Error รวมข้อความเดียว (`verify_password_constant_time` กัน Timing Attack / Enumeration)
- **DON'T:** ห้ามออก JWT ให้บัญชี `PENDING` / `REJECTED` · ห้ามปล่อย `POST /api/auth/google/dev-test` ทำงานบน Production (`HTTP 404` เมื่อ `APP_ENV=production`) · ห้าม Seed `admin123`/`staff123` หรือสตาร์ทด้วย `SECRET_KEY` ค่า Default บน Production

## 3. กฎเหล็ก RBAC, โดเมนคู่, Headers & Input
- **RBAC (Default Deny):** ใช้ `require_permission(menu_key, "read"|"create"|"update")` / `require_any_read(...)` — Cascade ทั้ง Backend & UI: เปิด `C`/`U` → เปิด `R` อัตโนมัติ, ปิด `R` → ปิด `C`/`U` อัตโนมัติ, Strip เมนู `users` ออกจาก `staff` เสมอ; สงวน `require_admin` สำหรับ `DELETE`, `/api/users*`, `ADJUSTMENT`, และฟิลด์แผนหลัก (`target_qty`/`due_date`/`priority`)
- **Punycode & Headers:** ใส่ `xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h` ทั้ง Apex/www ใน `CORS_ORIGINS`, `TRUSTED_HOSTS`, SSL SANs, Nginx; ห้าม `allow_origins=["*"]` หรือ `TRUSTED_HOSTS=["*"]` บน Prod; ปิด `/docs`, `/redoc`, `/openapi.json` บน Prod; คง `HSTS`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `CSP` (อนุญาตเฉพาะ `self`, Google Fonts, `accounts.google.com/gsi/*`); กรอง `X-Forwarded-For` ด้วย `TRUSTED_PROXY_IPS`
- **Data, `.env` & Error Handling:** โหลดเฉพาะ `backend/.env` (`Path(__file__).resolve().parents[2] / ".env"`), ล็อกแถว `with_for_update()` นอก SQLite, Pydantic `max_length` + `ge`/`le`, CSV ผ่าน `exportToCsv()`, HTTP 500 คืนข้อความไทยทั่วไปเท่านั้น ห้ามพิมพ์รหัสผ่าน/JWT/PDPA ลง Log

## 4. Security Audit Log (`app/core/audit.py`)
ต้องเรียก `log_security_event(...)` เมื่อเกิดเหตุการณ์สำคัญ:
- **Auth:** `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGIN_RATE_LIMITED`, `LOGIN_INACTIVE_USER`
- **Google Auth:** `LOGIN_GOOGLE_SUCCESS`, `LOGIN_GOOGLE_DEV_TEST`, `LOGIN_GOOGLE_PENDING_CREATED`, `LOGIN_GOOGLE_PENDING`, `LOGIN_GOOGLE_REJECTED`, `LOGIN_GOOGLE_INVALID_TOKEN`
- **Users:** `USER_CREATED`, `USER_UPDATED`, `USER_APPROVED`, `USER_REJECTED`, `USER_PERMISSIONS_UPDATED`
- **Stock & Orders:** `STOCK_ADJUSTMENT`, `DAMAGE_REMOVE_DENIED`, `DAMAGE_STOCK_REMOVED`, `PRODUCT_COST_UPDATED`, `INBOUND_ORDER_CREATED`, `INBOUND_ORDER_CANCELLED`, `ORDER_CREATED`, `ORDER_UPDATED`, `ORDER_MILESTONE_ADDED`, `ORDER_DELETED`

## 5. Security Gate Checklist (ก่อนขึ้น Production)
1. ยืนยันทุก API บังคับ Auth (ยกเว้น `/api/health`, `/api/auth/login`, `/api/auth/token`, `/api/auth/google/config`, `/api/auth/google`, และ `/api/auth/google/dev-test` เฉพาะ dev)
2. ตรวจ `401` (no token), `403` (`staff` เรียกงาน `admin`), `422` (เกิน `max_length`) และ `APP_ENV=production` ปิด dev-test (`404`) + บล็อก default `SECRET_KEY`
3. รัน Verification Gate ใน [AGENTS.md](file:///c:/code/whrmk/AGENTS.md) (`py_compile`, XSS scan `0` hits, `npm.cmd run build`)
