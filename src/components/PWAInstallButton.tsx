import { useState } from 'react';
import { Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="สร้างไอคอนทางลัดไว้บนหน้าจอโทรศัพท์"
        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">ทางลัดมือถือ</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#0D121C] border border-slate-700 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="ไอคอน SignalMark"
                  className="w-10 h-10 rounded-xl border border-slate-700"
                />
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    สร้างทางลัดบนหน้าจอโทรศัพท์
                  </h3>
                  <p className="text-[11px] text-slate-400">เปิดใช้งานเหมือนแอปเต็มจอได้ทันที</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="ปิดหน้าต่าง"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-slate-200 space-y-2.5 bg-[#090D14] border border-slate-800 rounded-xl p-3.5 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    แตะปุ่ม <strong className="inline-flex items-center gap-1 text-cyan-300"><Share className="w-3 h-3" /> แชร์ (Share)</strong> ที่แถบด้านล่างของ Safari
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    เลื่อนลงแล้วเลือก <strong className="text-amber-300">“เพิ่มไปยังหน้าจอโฮม” (Add to Home Screen)</strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>แตะ <strong className="text-emerald-300">“เพิ่ม” (Add)</strong> เพื่อสร้างไอคอนทางลัด</span>
                </li>
              </ol>
            ) : (
              <ol className="text-xs text-slate-200 space-y-2.5 bg-[#090D14] border border-slate-800 rounded-xl p-3.5 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>เปิดเมนูจุดสามจุด (<strong className="text-cyan-300">⋮</strong>) มุมขวาบนของ Chrome / Edge</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>เลือก <strong className="text-amber-300">“เพิ่มลงในหน้าจอหลัก”</strong> หรือ <strong className="text-amber-300">“ติดตั้งแอป”</strong></span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>กด <strong className="text-emerald-300">“ติดตั้ง”</strong> เพื่อแสดงไอคอน SignalMark บนหน้าจอ</span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 cursor-pointer"
            >
              เข้าใจแล้ว
            </button>
          </div>
        </div>
      )}
    </>
  );
}
