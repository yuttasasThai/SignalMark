# คู่มือการอัปโหลดและ Deploy ขึ้น Vercel (SignalMark Studio)

โปรเจกต์นี้เป็น **React + Vite + TypeScript + PWA เต็มรูปแบบ** (ไม่ใช่ไฟล์ `.html` เดี่ยว) พร้อมไฟล์ตั้งค่าป้องกัน error จาก `npm` เรียบร้อยแล้ว

## ไฟล์สำคัญที่มีครบในโปรเจกต์
- `package.json` — คำสั่ง `build: "vite build"` และ dependencies ครบถ้วน
- `vite.config.ts` — ตั้งค่า React, Tailwind CSS v4, `vite-plugin-pwa` และคัดลอกไฟล์ภาพ `src/assets`
- `tsconfig.json` — ตั้งค่า TypeScript พร้อม type สำหรับ Vite และ PWA
- `vercel.json` — ตั้งค่า `buildCommand`, `outputDirectory: "dist"`, `installCommand: "npm install --legacy-peer-deps"`, SPA rewrite และ header ของ PWA
- `.npmrc` — ป้องกัน error `ERESOLVE` / peer dependency ตอน `npm install` บน Vercel
- `public/icon.svg`, `public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png`, `public/apple-touch-icon.png` — ไอคอนทางลัดหน้าจอมือถือครบขนาด
- `src/` — ซอร์สโค้ด React/TypeScript ทั้งหมด (`App.tsx`, `components/`, `hooks/`, `utils/`, `audio/`, `assets/`)
- `index.html` — ไฟล์ entry point สำหรับ Vite พร้อม meta tags สำหรับ iOS/Android PWA

## วิธี Deploy ขึ้น Vercel
1. ดาวน์โหลดโปรเจกต์ (ผ่านปุ่ม Download / GitHub ของ AI Studio)
2. ตรวจสอบว่ามีโฟลเดอร์ครบ (`src/`, `public/`, `index.html`, `package.json`, `vite.config.ts`, `tsconfig.json`, `vercel.json`, `.npmrc`)
3. อัปโหลดขึ้น GitHub Repository แล้วเชื่อมต่อกับ **Vercel** (เลือก Framework Preset: **Vite**)
4. ตั้งค่า **Environment Variables** ใน Vercel Settings:
   - `ADMIN_PASSCODE` = รหัสผ่านสำหรับเข้าหน้า Admin (ไม่ต้องใส่ในโค้ดฝั่งหน้าบ้าน)
5. การตั้งค่า Build ของ Vercel (ระบบจะอ่านจาก `vercel.json` อัตโนมัติ):
   - Install Command: `npm install --legacy-peer-deps`
   - Build Command: `npm run build`
   - Output Directory: `dist`

## วิธีแก้ปัญหา npm error ที่พบบ่อยบน Vercel
- **ERESOLVE unable to resolve dependency tree**: แก้ไขแล้วด้วย `.npmrc` (`legacy-peer-deps=true`) และ `installCommand` ใน `vercel.json`
- **404 เมื่อเปิดหน้าย่อยหรือลิงก์ผู้ใช้**: แก้ไขแล้วด้วย `rewrites` ใน `vercel.json`
- **Service Worker หรือไอคอน PWA ไม่โหลด**: ยกเว้น path ของ `sw.js`, `manifest.webmanifest`, `pwa-*`, `apple-touch-icon`, `icon.svg` ออกจาก SPA rewrite แล้ว
- **รูปภาพตัวอย่างไม่แสดงหลัง build**: ปลั๊กอิน `copy-unbundled-src-assets` ใน `vite.config.ts` คัดลอก `src/assets` เข้า `dist/src/assets` ให้อัตโนมัติแล้ว
