# กระบวนการทดสอบและการปล่อยระบบ (Testing & Release Reference)

เอกสารนี้กำหนดขั้นตอนการตรวจสอบความถูกต้องของโค้ด (Quality Gates) ก่อนส่งมอบงาน และแนวทางการนำระบบ **WHRMK** จากสภาพแวดล้อมพัฒนาในเครื่อง (`SQLite`) ขึ้นสู่ระบบจริง (`PostgreSQL` + Docker / Cloud)

---

## 1. เกณฑ์การตรวจสอบก่อนจบงาน (Pre-Delivery Verification Gates)

ทุกครั้งที่มีการแก้ไขโค้ด Backend หรือ Frontend ต้องรันตรวจสอบตามลำดับต่อไปนี้ให้ผ่านทั้งหมด:

### Gate 1: ตรวจสอบ Backend Schema, Auth & Business Logic
รันสคริปต์ตรวจสอบการโหลดโมดูลและการคำนวณสต็อก/FEFO ด้วย Python ใน `.venv`:

```powershell
Push-Location c:\code\whrmk\backend
.\.venv\Scripts\python.exe -c "from sqlmodel import Session, select; from app.main import app; from app.core.database import engine, init_db; from app.seed import seed_initial_data; from app.models.entities import User, Product; from app.routers.stock import get_dashboard_summary; from app.services.stock_service import suggest_fefo_picks; init_db(); s = Session(engine); seed_initial_data(s); admin = s.exec(select(User).where(User.username=='admin')).one(); dash = get_dashboard_summary(s, admin); print('ROUTES:', len(app.routes), 'PRODUCTS:', dash.total_products, 'VALUE:', dash.total_inventory_value); s.close()"
Pop-Location
```

### Gate 2: ทดสอบ HTTP API & สิทธิ์การใช้งาน (E2E API Smoke Check)
เมื่อมีการแก้ Router หรือระบบสิทธิ์ ให้ทดสอบยิง HTTP จริงไปยัง Uvicorn เพื่อยืนยัน:
1. `GET /api/health` คืนค่า `{"status": "ok"}`
2. `POST /api/auth/login` ล็อกอินสำเร็จและได้ JWT Token
3. ค้นหาบาร์โค้ด (`GET /api/products/lookup/{code}`) และดึงคำแนะนำ `GET /api/stock/fefo-suggest` เรียงวันหมดอายุถูกต้อง
4. บัญชี `staff` ยิง `ADJUSTMENT` แล้วต้องถูกบล็อกด้วย `HTTP 403 Forbidden`
5. ทดสอบ `/api/clients` และ `/api/orders` (รวม filters `client_id`, `item_type`, `product_status`): `staff` สร้าง/ลบใบงาน หรือแก้ `target_qty` ต้องถูกบล็อกด้วย `HTTP 403` แต่สามารถอัปเดต `stage`/`delivered_qty` และเพิ่ม Milestone ได้
6. ทดสอบ Google Auth: `GET /api/auth/google/config` คืน `dev_test_enabled=true` ในโหมด dev, `POST /api/auth/google/dev-test` บล็อกอีเมลที่ไม่อยู่ใน `users` ด้วย `HTTP 403` และเมื่อ `APP_ENV=production` ต้องคืน `HTTP 404`

### Gate 3: ตรวจสอบ TypeScript Typecheck & Production Build ฝั่ง Frontend
ห้ามส่งมอบงานหาก TypeScript หรือ Vite Build ยังมี Error:

```powershell
Set-Location c:\code\whrmk\frontend
npm.cmd run build
```
*(คำสั่งนี้จะรันทั้ง `tsc -b` ตรวจชนิดข้อมูลทุกไฟล์ และ `vite build` สร้างไฟล์ Production ลง `frontend/dist/`)*

---

## 2. การตั้งค่าตัวแปรสภาพแวดล้อมสำหรับ Production (Environment Variables)

เมื่อย้ายจากเครื่องพัฒนา (`SQLite`) ขึ้นสู่ระบบ Production (`PostgreSQL`):

### ฝั่ง Backend (`backend/.env`)
ติดตั้งไดรเวอร์ PostgreSQL เพิ่มใน `.venv` ก่อน (`psycopg[binary]` หรือ `psycopg2-binary`):
```env
PROJECT_NAME="WHRMK Warehouse Management API"
DATABASE_URL="postgresql+psycopg://whrmk_user:STRONG_PASSWORD@db-host:5432/whrmk_prod"
SECRET_KEY="<สุ่มคีย์ความยาวอย่างน้อย 64 ตัวอักษร ห้ามใช้ค่า Default เด็ดขาด>"
ACCESS_TOKEN_EXPIRE_MINUTES=480
GOOGLE_CLIENT_ID="" # (Optional) Google OAuth 2.0 Web Client ID สำหรับ Sign in with Google
CORS_ORIGINS="https://wms.yourcompany.com"
```

### ฝั่ง Frontend (`frontend/.env.production`)
```env
VITE_API_BASE_URL="https://api-wms.yourcompany.com"
```
*(หากเสิร์ฟ Frontend และ Backend ผ่าน Reverse Proxy เช่น Nginx โดเมนเดียวกันที่ `/api` สามารถเว้นว่าง `VITE_API_BASE_URL=""` ได้)*

---

## 3. แม่แบบการ Deploy ด้วย Docker (PostgreSQL + Backend + Frontend)

เมื่อต้องการแพ็กเกจขึ้น Server หรือ Cloud Container ให้ใช้โครงสร้างอ้างอิงดังนี้:

### `backend/Dockerfile`
```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt psycopg[binary]
COPY app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

### `frontend/Dockerfile` (Multi-stage Nginx)
```dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
```

---

## 4. รายการตรวจสอบความปลอดภัยก่อนเปิดใช้งานจริง (Production Release Checklist)

- [ ] **เปลี่ยนรหัสผ่านเริ่มต้น:** เข้าหน้า `ผู้ใช้งานระบบ (/users)` เพื่อเปลี่ยนรหัสผ่านของ `admin` และปิดหรือลบบัญชีทดสอบ `staff` ที่สร้างจาก `seed.py`
- [ ] **ตรวจสอบ `SECRET_KEY`:** ตั้งค่า `SECRET_KEY` ใหม่ใน Environment ของ Production (ห้ามใช้คีย์จาก `config.py`)
- [ ] **จำกัด `CORS_ORIGINS`:** ระบุเฉพาะโดเมนจริงของ Frontend เท่านั้น ห้ามเปิด `*`
- [ ] **ตั้งค่าการสำรองฐานข้อมูล (Database Backup):** ตั้งเวลา `pg_dump` รายวันสำหรับ PostgreSQL (หรือสำรองไฟล์ `whrmk.db` หากใช้งานแบบ Local On-Premise)
- [ ] **ตรวจสอบ Healthcheck:** ตั้งค่า Load Balancer / Container Monitor ให้ชี้ไปที่ `GET /api/health`
