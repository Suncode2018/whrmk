# มาตรฐานการยืนยันตัวตน เซสชัน และสิทธิ์การใช้งาน (Auth, Session & RBAC Security)

เมื่อนำ **WHRMK** ขึ้นสู่อินเทอร์เน็ตสาธารณะ ระบบเข้าสู่ระบบและการควบคุมสิทธิ์จะต้องถูกยกระดับจากโหมดพัฒนาในเครื่อง (Local Dev) ตามเกณฑ์ต่อไปนี้

---

## 1. การแยกโหมด `development` vs `production` อย่างเด็ดขาด

เพิ่มตัวแปร `APP_ENV = os.getenv("APP_ENV", "development")` ใน `backend/app/core/config.py` และบังคับกฎเมื่อ `APP_ENV == "production"`:

1. **บังคับเปลี่ยน `SECRET_KEY`:**
   - หาก `SECRET_KEY` ยังเป็นค่า Default หรือมีความยาวน้อยกว่า 32 ตัวอักษร ให้โยน `RuntimeError` หยุดการสตาร์ทแอปทันที
   - สร้างคีย์ปลอดภัยด้วยคำสั่ง:
     ```powershell
     python -c "import secrets; print(secrets.token_urlsafe(64))"
     ```
2. **ปิดหน้าเอกสาร API สาธารณะ (`/docs`, `/redoc`, `/openapi.json`):**
   ```python
   is_prod = APP_ENV == "production"
   app = FastAPI(
       title=PROJECT_NAME,
       docs_url=None if is_prod else "/docs",
       redoc_url=None if is_prod else "/redoc",
       openapi_url=None if is_prod else "/openapi.json",
       lifespan=lifespan,
   )
   ```
3. **ห้าม Seed รหัสผ่านตัวอย่าง (`admin123` / `staff123`) บน Production:**
   - ใน `seed.py` หาก `APP_ENV == "production"` ห้ามสร้างบัญชีรหัสผ่านคงที่ ให้สร้างบัญชีผู้ดูแลระบบเริ่มต้นเฉพาะเมื่อมีการกำหนด `INITIAL_ADMIN_USERNAME` และ `INITIAL_ADMIN_PASSWORD` (ความยาว >= 12 ตัวอักษร) ผ่าน Environment Variable เท่านั้น
   - ใน `frontend/src/pages/LoginPage.tsx`: ค่าเริ่มต้นของช่อง `username` และ `password` บน Production ต้องเป็นค่าว่าง (`""`) และต้องซ่อนแถบปุ่ม *"บัญชีทดสอบเริ่มต้น (admin / admin123)"* เมื่อ `import.meta.env.PROD` เป็น `true`

---

## 2. การป้องกันการสุ่มรหัสผ่าน (Brute-Force & Credential Stuffing)

1. **Rate Limiting ที่ Endpoint เข้าสู่ระบบ:**
   - จำกัดความถี่ที่ `POST /api/auth/login` และ `POST /api/auth/token` ไม่เกิน **5 ครั้ง ต่อ 1 นาที ต่อ IP** และล็อกชั่วคราว **15 นาที** หากล็อกอินผิดติดต่อกันเกิน **5 ครั้ง** ในชื่อผู้ใช้เดียวกัน
   - เมื่อรันหลัง Nginx / Cloudflare ต้องอ่าน Client IP จริงอย่างปลอดภัยผ่าน `ProxyHeadersMiddleware` ที่เชื่อถือเฉพาะ Trusted Proxy IP เท่านั้น (ห้ามเชื่อ `X-Forwarded-For` จากภายนอกโดยไม่กรอง เพราะปลอมแปลงได้)
2. **มาตรฐานรหัสผ่าน (Password Policy):**
   - บัญชีผู้ใช้บน Production ต้องมีความยาวรหัสผ่านอย่างน้อย **10–12 ตัวอักษร** (Pydantic validation `min_length=10`)
   - ใช้ `bcrypt` ด้วย Work Factor มาตรฐาน (`rounds=12`)
3. **ป้องกัน Username Enumeration:**
   - ไม่ว่าชื่อผู้ใช้จะไม่มีในระบบหรือรหัสผ่านผิด ต้องคืน `HTTP 401` พร้อมข้อความเดียวกันเสมอ (`"ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง"`) และใช้เวลาประมวลผลใกล้เคียงกัน (ทำ dummy bcrypt check เมื่อไม่พบ username เพื่อป้องกัน Timing Attack)

---

## 3. ความปลอดภัยของ JWT และอายุเซสชัน (Session Lifecycle)

1. **กำหนดอายุเซสชันตามกะการทำงานคลังสินค้า (Shift-Bounded Session):**
   - บนอินเทอร์เน็ตสาธารณะ ไม่ควรตั้งอายุ Access Token ยาว 24 ชั่วโมง ให้ลดเหลือ **480–540 นาที (8–9 ชั่วโมง)** ตามเวลากะทำงานจริง (แนวทางเดียวกับนโยบาย 9 ชั่วโมงของ `whstocklocal`)
   - ระบุ Claim มาตรฐานครบถ้วนใน JWT: `sub` (username), `uid` (user id), `role`, `iat` (เวลาออกบัตร), `exp` (เวลาหมดอายุ), และ `iss` (`"whrmk.co.th"`)
2. **การเพิกถอนเซสชันทันทีเมื่อระงับพนักงานหรือเปลี่ยนรหัสผ่าน (`token_version`):**
   - เมื่อพนักงานลาออก ถูกระงับบัญชี (`is_active = False`) หรือถูกเปลี่ยนรหัสผ่าน ระบบต้องตัดสิทธิ์ Token เดิมทันที
   - แนวทางแนะนำ: เพิ่มฟิลด์ `token_version: int = Field(default=1)` ในตาราง `User` แนบ `ver` ลงใน JWT และบวก `token_version += 1` ทุกครั้งที่มีการเปลี่ยนรหัสผ่านหรือเปลี่ยน `role`
3. **แนวทางจัดเก็บ Token บนเบราว์เซอร์ (XSS Mitigation):**
   - **ระดับมาตรฐาน (ปัจจุบัน):** เก็บใน `localStorage` คู่กับการบังคับ `Content-Security-Policy (CSP)` ที่ไม่อนุญาต `unsafe-inline` / external script ใน `script-src` และไม่ใช้ `dangerouslySetInnerHTML` ใน React เลย
   - **ระดับสูงสุด (แนะนำเมื่ออัปเกรดระบบ Auth):** ย้าย JWT ไปเก็บในคุกกี้ **`HttpOnly; Secure; SameSite=Lax; Path=/api`** เพื่อป้องกัน JavaScript อ่าน Token ได้แม้เกิดช่องโหว่ XSS พร้อมเพิ่ม Header `X-CSRF-Token` สำหรับทุกคำสั่ง `POST / PATCH / DELETE`

---

## 4. การบังคับสิทธิ์ฝั่งเซิร์ฟเวอร์ (Strict Server-Side RBAC)

- **ห้ามเชื่อการซ่อนปุ่มบน React UI:** ทุก Endpoint ใน `backend/app/routers/` ต้องตรวจสิทธิ์ซ้ำฝั่งเซิร์ฟเวอร์เสมอ
- **ตารางตรวจสอบสิทธิ์ขั้นต่ำ:**
  - ไม่ต้องใช้ Token: `GET /api/health`, `POST /api/auth/login`, `POST /api/auth/token`
  - ต้องผ่าน `Depends(get_current_user)`: ดู Dashboard, ดูรายการสินค้า/คลัง/คู่ค้า, สแกนบาร์โค้ด, ดูยอดสต็อก/ประวัติ, และสร้างเอกสาร `INBOUND` / `OUTBOUND` / `TRANSFER`
  - ต้องผ่าน `Depends(require_admin)`: เพิ่ม/แก้ไข/ลบ `Warehouses`, `Locations`, `Suppliers`, `Categories`, `Products`, `Users` และการทำเอกสาร `ADJUSTMENT`
- **การจำกัดข้อมูลต้นทุน (Cost Confidentiality — ทางเลือกเสริม):**
  หากองค์กรไม่ต้องการให้พนักงาน `staff` เห็นราคาต้นทุนและมูลค่าคลังรวมบนเว็บสาธารณะ ต้องตัดหรือซ่อนค่า `cost_price` และ `total_inventory_value` **ตั้งแต่ชั้น FastAPI Response Serializer** ไม่ใช่ซ่อนแค่ในตาราง React
