# SignalMark Studio (rev.003 · v1.0.3)

โปรแกรมตัดต่อสื่อการสอน ปักจุดมาร์กวัดค่าไฟและสัญญาณ พร้อมโหมดจอคู่ (ภาพต้นแบบ + ภาพซูม), เสียงติ๊ก, ระบบ Admin / ลิงก์ผู้ใช้ และ PWA

## การติดตั้งและรันโปรเจกต์
```bash
npm install --legacy-peer-deps
npm run dev
```

## การ Build สำหรับ Production / Vercel
```bash
npm run build
```

- Output Directory: `dist`
- Install Command: `npm install --legacy-peer-deps`
- ตั้งค่า Environment Variables ตามไฟล์ `.env.example` (ไม่ควรอัปโหลดไฟล์ `.env` ที่มีรหัสลับขึ้น GitHub)
