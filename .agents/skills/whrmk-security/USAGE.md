# คู่มือการใช้งาน Skill `whrmk-security`

เอกสารนี้อธิบายวิธีใช้ Workspace Skill **`whrmk-security`** เพื่อตรวจประเมิน (Security Audit) และยกระดับความปลอดภัย (Hardening) ให้กับระบบคลังสินค้า **WHRMK** ก่อนนำขึ้นออนไลน์จริงที่ **`www.whrmk.co.th`** และ **`แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย`**

---

## 1. โครงสร้างไฟล์ใน `whrmk-security`

```text
.agents/skills/whrmk-security/
├── SKILL.md                                     # กฎเหล็กด้านความปลอดภัย 8 ข้อ & ตารางชี้เอกสาร
├── USAGE.md                                     # คู่มือและตัวอย่างคำสั่งสำหรับนักพัฒนา (ไฟล์นี้)
└── references/
    ├── domain-tls-cors-headers.md               # ตั้งค่า 2 โดเมน (ไทย IDN Punycode + .co.th), SSL, Nginx, Cloudflare, CORS, CSP, HSTS
    ├── auth-session-rbac.md                     # Hardening ระบบ Login, JWT/Cookie, Rate Limit, ปิด Swagger บน Prod & RBAC
    └── api-data-audit-hardening.md              # ป้องกัน Race Condition สต็อก, CSV Injection, Input Validation, Audit Log & PDPA
```

---

## 2. ตัวอย่างคำสั่ง (Prompt Examples) สำหรับสั่งงาน Agent

### การอัปเกรดโค้ดให้พร้อมขึ้น Production (Code Hardening)
- *"ช่วยอัปเกรดโค้ด Backend และ Frontend ของโปรเจกต์ตามมาตรฐาน `whrmk-security` เพื่อเตรียมขึ้นเว็บ `www.whrmk.co.th` และ `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย`"*
- *"เพิ่มระบบ Rate Limit ป้องกันการสุ่มรหัสผ่านหน้า Login และตั้งค่าปิด `/docs` อัตโนมัติเมื่อ `APP_ENV=production` ตาม `whrmk-security`"*
- *"อัปเดตฟังก์ชัน `exportToCsv` และระบบตัดสต็อกใน `stock_service.py` ให้ป้องกัน CSV Injection และรองรับ Row Locking ตาม `whrmk-security`"*

### การตั้งค่าเซิร์ฟเวอร์ โดเมนภาษาไทย และ Reverse Proxy (Infra & Domain Setup)
- *"สร้างไฟล์ตั้งค่า Nginx (หรือ Caddy / Cloudflare) สำหรับรองรับทั้ง `www.whrmk.co.th` และ `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย` พร้อม Security Headers ครบชุดตาม `whrmk-security`"*
- *"สร้างไฟล์ `.env.production.example` ที่ตั้งค่า `CORS_ORIGINS` และ `TRUSTED_HOSTS` รองรับ Punycode ของโดเมนภาษาไทยให้ถูกต้อง"*

### การตรวจสอบช่องโหว่ (Security Audit)
- *"ช่วยทำ Security Audit โค้ดทั้งหมดใน `backend/` และ `frontend/` เทียบกับกฎทั้ง 8 ข้อใน `whrmk-security` แล้วสรุปจุดที่ต้องแก้ไข"*
