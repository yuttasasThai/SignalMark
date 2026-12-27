import { useMemo } from 'react';
import type { WaveformType } from '../types';

interface WaveformMiniProps {
  waveform: WaveformType;
  color: string;
  phase?: number;
  height?: number;
}

export function WaveformMini({ waveform, color, phase = 0, height = 24 }: WaveformMiniProps) {
  const pathD = useMemo(() => {
    const w = 180;
    const h = 24;
    const samples = 72;
    const parts: string[] = [];

    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const px = t * w;
      const arg = t * Math.PI * 6 + phase * 4.5;
      let ny = 0;

      switch (waveform) {
        case 'dc':
          ny = -0.35;
          break;
        case 'sine':
          ny = Math.sin(arg) * 0.72;
          break;
        case 'square':
          ny = Math.sin(arg) >= 0 ? -0.68 : 0.68;
          break;
        case 'pwm':
          ny = ((t * 3 + phase * 0.7) % 1) < 0.32 ? -0.7 : 0.65;
          break;
        case 'triangle':
          ny = (2 / Math.PI) * Math.asin(Math.sin(arg)) * 0.75;
          break;
        case 'ripple':
          ny = -0.25 + Math.sin(arg * 2.2) * 0.28 + Math.sin(arg * 5.7) * 0.08;
          break;
        default:
          ny = 0;
      }

      const py = h / 2 + ny * (h * 0.42);
      parts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }

    return parts.join(' ');
  }, [waveform, phase]);

  if (waveform === 'none') return null;

  return (
    <div
      className="w-full rounded bg-slate-950/90 border border-slate-800/80 px-1.5 py-0.5 overflow-hidden"
      style={{ height }}
    >
      <svg
        viewBox="0 0 180 24"
        preserveAspectRatio="none"
        className="w-full h-full block"
        aria-hidden="true"
      >
        <line x1="0" y1="12" x2="180" y2="12" stroke="rgba(148,163,184,0.22)" strokeWidth="1" />
        <path d={pathD} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}
