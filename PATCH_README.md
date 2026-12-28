# SignalMark Studio Patch (rev.001)

รุ่นเริ่มต้น (Base Release): rev.001

## สรุปการเปลี่ยนแปลง
- ไฟล์เพิ่มใหม่: 49 ไฟล์
- ไฟล์ที่แก้ไข: 0 ไฟล์
- ไฟล์ที่ลบออก: 0 ไฟล์

### เพิ่มใหม่
- .env.example
- .gitignore
- .npmrc
- firebase-applet-config.json
- firebase-blueprint.json
- firestore.rules
- index.html
- metadata.json
- package.json
- public/apple-touch-icon.png
- public/icon.svg
- public/pwa-192x192.png
- public/pwa-512x512.png
- public/pwa-maskable-512x512.png
- src/App.tsx
- src/assets/images/demo_arduino_lab_1797903865732.jpg
- src/assets/images/demo_pcb_bench_1797903865582.jpg
- src/audio/bgmEngine.ts
- src/audio/tickEngine.ts
- src/components/AdminModal.tsx
- src/components/BootScreen.tsx
- src/components/ExportModal.tsx
- src/components/InsetMediaFrame.tsx
- src/components/MarkerInspector.tsx
- src/components/NewProjectModal.tsx
- src/components/OfflineIndicator.tsx
- src/components/PreviewModal.tsx
- src/components/PWAInstallButton.tsx
- src/components/SourceCodePanel.tsx
- src/components/SplitStage.tsx
- src/components/Timeline.tsx
- src/components/TopBar.tsx
- src/components/UserLinkGate.tsx
- src/components/VideoStage.tsx
- src/components/WaveformMini.tsx
- src/firebase.ts
- src/hooks/usePWAInstall.ts
- src/index.css
- src/main.tsx
- src/types.ts
- src/utils/canvasRenderer.ts
- src/utils/cryptoHash.ts
- src/utils/mediaCoords.ts
- src/utils/pointerGeometry.ts
- src/utils/zoomCamera.ts
- tsconfig.json
- VERCEL_DEPLOY.md
- vercel.json
- vite.config.ts

## วิธีอัปเดตขึ้น GitHub / โปรเจกต์เดิม
1. คัดลอกไฟล์ในโฟลเดอร์ย่อยทั้งหมดจากไฟล์ Patch `.zip` นี้ ไปวางทับในโฟลเดอร์โปรเจกต์เดิมตามโครงสร้าง path เดิม
2. หรือใช้คำสั่ง Git: `git apply changes.patch`
3. จากนั้น commit และ push ขึ้น GitHub เพื่ออัปเดต Vercel อัตโนมัติ