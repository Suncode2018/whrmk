# มาตรฐานโดเมนคู่ (Thai IDN & .co.th), TLS, CORS และ Security Headers

เอกสารนี้กำหนดรายละเอียดทางเทคนิคสำหรับการเผยแพร่เว็บแอปพลิเคชัน **WHRMK** ภายใต้ 2 โดเมนหลักบนอินเทอร์เน็ตสาธารณะ

---

## 1. ตารางอ้างอิงโดเมนและรหัส Punycode (IDNA2008)

เมื่อผู้ใช้งานพิมพ์ชื่อโดเมนภาษาไทยในเบราว์เซอร์ ระบบ DNS, TLS Certificate (SNI) และ HTTP Headers (`Host`, `Origin`, `Referer`) จะใช้รหัส **ASCII Punycode** เสมอ:

| รูปแบบโดเมน | ชื่อที่แสดงผล (Display / Unicode) | ค่าที่ใช้จริงใน Config / SSL / CORS (ASCII / Punycode) |
| :--- | :--- | :--- |
| **โดเมนหลัก (.co.th)** | `www.whrmk.co.th` | `www.whrmk.co.th` |
| **โดเมนหลัก (Apex)** | `whrmk.co.th` | `whrmk.co.th` |
| **โดเมนไทย (Apex IDN)** | `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย` | `xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h` |
| **โดเมนไทย (www IDN)** | `www.แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย` | `www.xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h` |

> **วิธีตรวจสอบรหัส Punycode ด้วย Python:**
> ```python
> "แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย".encode("idna").decode("ascii")
> # ผลลัพธ์: 'xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h'
> ```

---

## 2. กลยุทธ์การจัดวางโดเมน (Canonical vs Dual-Active)

### แนวทางที่ 1: Canonical Redirect (แนะนำสูงสุดด้านความปลอดภัย)
กำหนดให้ **`https://www.whrmk.co.th`** เป็นโดเมนหลักเพียงหนึ่งเดียวสำหรับการทำงานของระบบ (Canonical Origin) และตั้งค่า **HTTP 301 Permanent Redirect** จากโดเมนอื่นๆ มายังโดเมนหลัก:
- `http://*` -> `https://www.whrmk.co.th$request_uri`
- `https://whrmk.co.th` -> `https://www.whrmk.co.th$request_uri`
- `https://xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h` -> `https://www.whrmk.co.th$request_uri`
- `https://www.xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h` -> `https://www.whrmk.co.th$request_uri`

**ข้อดีด้านความปลอดภัย:**
1. ไม่เกิดปัญหา Session / Token แยกกันคนละโดเมน
2. ลดพื้นผิวโจมตีเรื่อง Cross-Origin (`CORS`) และตั้งค่า `SameSite=Strict` หรือ `SameSite=Lax` ของ Cookie ได้รัดกุมที่สุด
3. พนักงานคลังและลูกค้ายังพิมพ์ `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย` เข้าเว็บได้สะดวกเหมือนเดิม

### แนวทางที่ 2: Dual-Active (เปิดใช้งานเต็มรูปแบบทั้ง 2 โดเมนโดยไม่เปลี่ยน URL)
หากต้องการให้แถบ URL คงชื่อ `แวร์เฮาส์รวยมั่งคั่ง.ธุรกิจ.ไทย` ไว้ตลอดการใช้งาน:
- ต้องเสิร์ฟ Frontend และ Reverse Proxy `/api/*` ไปยัง FastAPI **ภายใต้ Origin เดียวกันในแต่ละโดเมน** (เพื่อให้การเรียก `/api/...` เป็น Same-Origin ทั้งสองโดเมน)
- ต้องใส่ทั้งโดเมน `.co.th` และรหัส `xn--...` ลงใน `CORS_ORIGINS` และ `TRUSTED_HOSTS` ครบทุกชื่อ

---

## 3. การตั้งค่า `CORS` และ `TrustedHostMiddleware` ใน FastAPI

ในไฟล์ `backend/app/core/config.py` และ `backend/app/main.py` บน Production:

1. **`CORS_ORIGINS` ใน `.env` สำหรับ Production:**
   ```env
   APP_ENV=production
   CORS_ORIGINS=https://www.whrmk.co.th,https://whrmk.co.th,https://xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h,https://www.xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h
   TRUSTED_HOSTS=www.whrmk.co.th,whrmk.co.th,xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h,www.xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h,127.0.0.1
   ```
2. **จำกัด HTTP Methods และ Headers ใน `CORSMiddleware`:**
   - แทนที่จะเปิด `allow_methods=["*"]` ให้ระบุเฉพาะ `["GET", "POST", "PATCH", "DELETE", "OPTIONS"]`
   - ระบุ `allow_headers=["Authorization", "Content-Type", "X-CSRF-Token"]`
3. **เปิดใช้ `TrustedHostMiddleware` ของ Starlette/FastAPI:**
   ป้องกันการโจมตีแบบ **HTTP Host Header Injection** โดยอนุญาตเฉพาะ `Host` ที่อยู่ใน `TRUSTED_HOSTS` เท่านั้น

---

## 4. มาตรฐาน TLS / SSL และ HTTP Security Headers (Nginx / Reverse Proxy)

### การตั้งค่า TLS
- ออกใบรับรอง SSL (เช่น Let's Encrypt หรือ Cloudflare Origin CA) ให้ครอบคลุมทั้ง 4 SANs (`whrmk.co.th`, `www.whrmk.co.th`, `xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h`, `www.xn--42cfb5hefa4ac2a7b2bcf2sna4kd6de.xn--12co0c3b4eva.xn--o3cw4h`)
- อนุญาตเฉพาะ **`TLSv1.2`** และ **`TLSv1.3`** เท่านั้น (ปิด TLS 1.0/1.1)

### ชุด Security Headers บังคับ
ทุก Response ที่ส่งออกจาก Nginx หรือ FastAPI Middleware ต้องแนบ Header ต่อไปนี้:

```nginx
# บังคับใช้ HTTPS ตลอดเวลา (HSTS 2 ปี)
add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;

# ป้องกัน Clickjacking (ห้ามเว็บอื่นนำหน้าคลังสินค้าไปใส่ใน <iframe>)
add_header X-Frame-Options "DENY" always;

# ป้องกัน MIME-Sniffing
add_header X-Content-Type-Options "nosniff" always;

# จำกัดข้อมูล Referer ที่ส่งออกนอกโดเมน
add_header Referrer-Policy "strict-origin-when-cross-origin" always;

# อนุญาตกล้องเฉพาะโดเมนตัวเอง (เผื่อสแกนบาร์โค้ดผ่านกล้องมือถือ) และปิดสิทธิ์อื่นที่ไม่ใช้
add_header Permissions-Policy "camera=(self), microphone=(), geolocation=(), payment=()" always;

# Content-Security-Policy (CSP) สำหรับ React + Google Fonts + Google Identity Services (Login with Google)
add_header Content-Security-Policy "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; frame-src 'self' https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; frame-ancestors 'none'; base-uri 'self'; form-action 'self';" always;
```
*(หมายเหตุ: หากแยก API ไปไว้ที่ Subdomain เช่น `https://api.whrmk.co.th` ให้เพิ่ม `https://api.whrmk.co.th` ลงใน `connect-src` ด้วย)*

---

## 5. การป้องกันระดับเครือข่าย (WAF & DDoS Protection)

เนื่องจากเป็นระบบหลังบ้านคลังสินค้าที่เปิดออกสู่อินเทอร์เน็ต:
1. แนะนำให้วาง **Cloudflare WAF** (หรือ Reverse Proxy ที่มี `fail2ban` / Rate Limit) คั่นหน้าเซิร์ฟเวอร์จริง และล็อก Firewall ของ VPS/Cloud ให้รับทราฟฟิกพอร์ต `80/443` จาก IP ของ Cloudflare เท่านั้น (ซ่อน Origin IP จริง)
2. ห้ามเปิดพอร์ตฐานข้อมูล PostgreSQL (`5432`) หรือพอร์ต Uvicorn (`8000`) ออกสู่อินเทอร์เน็ตสาธารณะโดยตรงเด็ดขาด ต้องผูกไว้ที่ `127.0.0.1` หรือ Internal Docker Network เท่านั้น
3. ป้องกัน **IDN Homograph Phishing**: แจ้งพนักงานให้สังเกตใบรับรอง HTTPS และชื่อโดเมนที่ถูกต้องเสมอ
