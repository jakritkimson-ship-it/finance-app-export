# โปรแกรมจัดการการเงิน

เว็บแอปบันทึกรายรับรายจ่ายภาษาไทยสำหรับ GitHub Pages มีโหมดในเครื่อง ซิงก์ข้อมูลส่วนตัวผ่าน Supabase และวิเคราะห์ด้วย Gemini หรือ OpenAI

## ฟีเจอร์

- บันทึกรายรับ รายจ่าย การโอน หลายบัญชี งบประมาณ และการนับเงินสด
- สรุปรายเดือน กราฟ 6 เดือน ค้นหา และส่งออก/กู้คืน CSV หรือ JSON
- ใช้ออฟไลน์ได้และติดตั้งเป็น PWA
- เข้าสู่ระบบด้วยลิงก์อีเมล แล้วซิงก์ข้อมูลข้ามอุปกรณ์ผ่าน Supabase
- เลือก Gemini หรือ OpenAI เพื่อวิเคราะห์ยอดรวม หมวดหมู่ และแนวโน้ม

## ตั้งค่า Supabase

แอปยังใช้บันทึกในอุปกรณ์ได้โดยไม่ต้องตั้งค่าคลาวด์ ขั้นตอนต่อไปนี้เปิดการซิงก์และ AI:

1. สร้างโปรเจกต์ Supabase
2. เปิด Authentication → Users แล้วเชิญอีเมลที่ต้องการใช้ จากนั้นปิดการสมัครสมาชิกสาธารณะ แอปให้เข้าสู่ระบบได้เฉพาะผู้ใช้ที่มีอยู่แล้ว
3. ใน Authentication → URL Configuration ตั้ง Site URL เป็น https://jakritkimson-ship-it.github.io/finance-app-export/ และเพิ่ม URL เดียวกันใน Redirect URLs
4. เปิด SQL Editor แล้วรันไฟล์ supabase/schema.sql
5. ใน Project Settings → API คัดลอก Project URL และ publishable key ไปใส่ใน cloud-config.js แล้ว commit ไฟล์นี้
   - repository นี้เป็นสาธารณะ ใส่ได้เฉพาะ publishable key ที่ออกแบบมาสำหรับเว็บ
   - ห้ามใส่ secret key, service-role key หรือคีย์ AI ใน cloud-config.js, index.html หรือ GitHub
6. ติดตั้ง Supabase CLI แล้วรันจากโฟลเดอร์โปรเจกต์:
   - supabase login
   - supabase link --project-ref YOUR_PROJECT_REF
   - supabase functions deploy finance-analysis
7. ใน Supabase Dashboard → Edge Function Secrets ตั้งค่า:
   - AI_ALLOWED_EMAILS เป็นอีเมลที่ได้รับอนุญาต (หลายอีเมลคั่นด้วย comma)
   - GEMINI_API_KEY สำหรับ Gemini
   - OPENAI_API_KEY สำหรับ OpenAI
   - ตั้งเฉพาะค่ายที่ต้องการ หรือใส่ทั้งสองคีย์เพื่อเลือกได้จากหน้าเว็บ
8. เปิดเว็บและเข้าสู่ระบบ จากนั้นใช้ปุ่มวิเคราะห์ในหน้าเว็บ

อีเมลยืนยันตัวตนแบบเริ่มต้นของ Supabase มีข้อจำกัดในการส่ง หากลิงก์ไม่ถึงกล่องจดหมาย ให้ตั้งค่า SMTP ของตัวเองใน Authentication → SMTP Settings

## ความเป็นส่วนตัวและค่าใช้จ่าย

- ตาราง Supabase เปิด Row Level Security และจำกัดการอ่าน/แก้ไขไว้ที่บัญชีของเจ้าของข้อมูล
- คีย์ AI อยู่ใน Supabase Edge Function Secrets ฝั่งเซิร์ฟเวอร์ ไม่อยู่ในเว็บสาธารณะ
- AI ได้รับเฉพาะยอดรวมรายเดือน ยอดตามหมวดหมู่ งบ และแนวโน้ม 6 เดือน ไม่ได้รับหมายเหตุรายการหรือชื่อบัญชี
- ข้อมูลสรุปจะถูกส่งไปยังผู้ให้บริการ AI ที่เลือกเพื่อสร้างผลวิเคราะห์ การใช้งานอาจมีค่าใช้จ่ายตามบัญชีของ OpenAI หรือ Google
- จำกัดการวิเคราะห์ 20 ครั้งต่อผู้ใช้ต่อวันในฐานข้อมูล การเรียกที่ผิดพลาดหลังผ่านการตรวจโควตาอาจนับรวมด้วย
- ควรตั้ง usage limit ที่ผู้ให้บริการ AI เพิ่มเติมตามงบที่ต้องการ
- ข้อมูลออฟไลน์ยังอยู่ในเบราว์เซอร์เดิม ถ้าล้างข้อมูลเว็บไซต์ควรส่งออก JSON สำรองไว้ก่อน
- ผลวิเคราะห์เป็นแนวทางจัดงบทั่วไป ไม่ใช่คำแนะนำลงทุน ภาษี หรือสินเชื่อ

## ไฟล์หลัก

- index.html: หน้าจอและแอป
- cloud-config.js: Project URL และ publishable key ซึ่งเป็นข้อมูลสาธารณะ
- supabase/schema.sql: ตาราง, RLS policies และโควตา AI
- supabase/functions/finance-analysis/index.ts: API ที่ตรวจสิทธิ์และเรียก Gemini/OpenAI ด้วย secrets ฝั่งเซิร์ฟเวอร์
- supabase/config.toml: ตั้งค่า Edge Function
- manifest.webmanifest, icon.svg, sw.js: PWA

ไฟล์สำรอง JSON ยังคงใช้โครงสร้าง state เดิม (tx, budgets, accounts, ai)
