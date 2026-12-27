import { useEffect, useState } from 'react';

interface BootScreenProps {
  onFinish: () => void;
  durationMs?: number;
}

const CREDIT_TEXT = 'สร้างสรรโดยช่างหน่อยชุมแพ';
const TITLE_TEXT = 'SignalMark Studio';

export function BootScreen({ onFinish, durationMs = 4000 }: BootScreenProps) {
  const [typedCount, setTypedCount] = useState(0);
  const [progress, setProgress] = useState(0);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const start = performance.now();
    // Finish typing at ~2.7s so the full message sits clearly before fade-out
    const typeDuration = Math.min(2700, durationMs * 0.68);
    const fadeStart = Math.max(durationMs - 450, durationMs * 0.85);
    let rafId = 0;

    const frame = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      setProgress(pct);

      const chars = Math.min(
        CREDIT_TEXT.length,
        Math.floor((elapsed / typeDuration) * CREDIT_TEXT.length)
      );
      setTypedCount(chars);

      if (elapsed >= fadeStart) {
        setFading(true);
      }

      if (elapsed >= durationMs) {
        onFinish();
        return;
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [durationMs, onFinish]);

  const visibleText = CREDIT_TEXT.slice(0, typedCount);

  return (
    <div
      role="status"
      aria-label="หน้าเริ่มต้นโปรแกรม SignalMark Studio"
      className={`fixed inset-0 z-[9999] bg-[#070B12] flex flex-col items-center justify-center px-6 transition-opacity duration-500 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle radial glow */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(245, 158, 11, 0.12), rgba(6, 182, 212, 0.05) 36%, transparent 65%)',
        }}
      />

      {/* Animated dashed target emblem */}
      <div className="relative w-28 h-28 flex items-center justify-center mb-7">
        <svg viewBox="0 0 120 120" className="w-full h-full">
          <circle
            cx="60"
            cy="60"
            r="48"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="3.5"
            strokeDasharray="10 7"
            className="origin-center animate-[spin_10s_linear_infinite]"
          />
          <circle
            cx="60"
            cy="60"
            r="34"
            fill="none"
            stroke="#22D3EE"
            strokeWidth="1.5"
            strokeDasharray="5 5"
            opacity="0.7"
          />
          <path
            d="M28 63 H44 L51 42 L61 78 L70 52 L77 63 H92"
            fill="none"
            stroke="#22D3EE"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polygon points="60,24 53,10 67,10" fill="#F59E0B" />
        </svg>
      </div>

      {/* App Title */}
      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50 mb-4 text-center">
        {TITLE_TEXT}
      </h1>

      {/* Typewriter Credit Line */}
      <div className="min-h-[2.25rem] flex items-center justify-center px-4">
        <p className="text-lg sm:text-xl font-semibold text-amber-300 tracking-wide text-center">
          <span>{visibleText}</span>
          <span
            aria-hidden="true"
            className="inline-block w-[2.5px] h-5 sm:h-6 bg-cyan-300 ml-1 align-middle animate-pulse"
          />
        </p>
      </div>

      {/* Progress Bar */}
      <div className="mt-8 w-56 sm:w-64 h-1 rounded-full bg-slate-800/90 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-amber-500 via-amber-300 to-cyan-400 transition-[width] duration-75"
          style={{ width: `${progress}%` }}
        />
      </div>

      <button
        type="button"
        onClick={onFinish}
        className="mt-6 px-3.5 py-1 rounded-lg border border-slate-800 bg-slate-900/70 text-[11px] font-medium text-slate-400 hover:text-slate-100 hover:border-slate-600 cursor-pointer transition-colors"
      >
        ข้าม
      </button>
    </div>
  );
}
