import { useEffect, useRef, useState } from 'react';
import type { InsetMedia } from '../types';
import {
  DEFAULT_INSET_SCALE,
  clampInsetScale,
  computeInsetBoxSize,
} from '../types';

interface InsetMediaFrameProps {
  inset: InsetMedia;
  color: string;
  isSelected?: boolean;
  isPlaying?: boolean;
  /** Whether touch pinch-zoom / drag / wheel resize gestures are enabled */
  interactive?: boolean;
  /** Scale multiplier of the parent readout container so drag deltas map 1:1 to cursor/finger */
  parentScale?: number;
  /** Default logical vertical offset from readout center (e.g. below circle or card) */
  baseOffsetY: number;
  /** Optional base logical width at scale = 1 (default 112) */
  baseWidth?: number;
  /** When true, center frame directly on anchor (used when measurement circle is hidden) */
  centered?: boolean;
  /** Optional sequence number badge shown at top-right corner when measurement circle is hidden */
  seqBadge?: number;
  /** Show subtle resize badge when active */
  onSelect?: () => void;
  onUpdate?: (patch: Partial<InsetMedia>) => void;
  /** Optional double-click/tap callback (e.g. open marker editor popup) */
  onOpenEditor?: () => void;
}

export function InsetMediaFrame({
  inset,
  color,
  isSelected = false,
  isPlaying = false,
  interactive = false,
  parentScale = 1,
  baseOffsetY,
  baseWidth = 112,
  centered = false,
  seqBadge,
  onSelect,
  onUpdate,
  onOpenEditor,
}: InsetMediaFrameProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [gestureLabel, setGestureLabel] = useState<string | null>(null);
  const [isInteracting, setIsInteracting] = useState(false);

  const scale = clampInsetScale(inset.scale ?? DEFAULT_INSET_SCALE);
  const offsetX = Number.isFinite(inset.offsetX) ? (inset.offsetX as number) : 0;
  const offsetY = Number.isFinite(inset.offsetY) ? (inset.offsetY as number) : 0;
  const { width, height } = computeInsetBoxSize(inset.aspect, scale, baseWidth);

  const insetRef = useRef(inset);
  const parentScaleRef = useRef(parentScale);
  const onUpdateRef = useRef(onUpdate);
  const onSelectRef = useRef(onSelect);
  const onOpenEditorRef = useRef(onOpenEditor);

  insetRef.current = inset;
  parentScaleRef.current = Math.max(0.25, parentScale);
  onUpdateRef.current = onUpdate;
  onSelectRef.current = onSelect;
  onOpenEditorRef.current = onOpenEditor;

  // Keep inset video synced softly with play/pause state
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || inset.kind !== 'video') return;
    if (isPlaying) {
      if (vid.paused) {
        vid.play().catch(() => {});
      }
    } else if (!vid.paused) {
      vid.pause();
    }
  }, [isPlaying, inset.kind, inset.src]);

  // Multi-touch pinch-to-zoom, 1-finger drag reposition, and mouse wheel resize
  useEffect(() => {
    if (!interactive) return;
    const el = frameRef.current;
    if (!el) return;

    let pinchStart: {
      dist: number;
      scale: number;
    } | null = null;

    let dragStart: {
      clientX: number;
      clientY: number;
      ox: number;
      oy: number;
      moved: boolean;
    } | null = null;

    const showTempLabel = (txt: string | null) => {
      setGestureLabel(txt);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        e.stopPropagation();
        onSelectRef.current?.();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        pinchStart = {
          dist: Math.max(10, dist),
          scale: clampInsetScale(insetRef.current.scale),
        };
        dragStart = null;
        setIsInteracting(true);
        showTempLabel(`${pinchStart.scale.toFixed(1)}×`);
        return;
      }
      if (e.touches.length === 1) {
        e.stopPropagation();
        onSelectRef.current?.();
        const t = e.touches[0];
        dragStart = {
          clientX: t.clientX,
          clientY: t.clientY,
          ox: Number.isFinite(insetRef.current.offsetX) ? (insetRef.current.offsetX as number) : 0,
          oy: Number.isFinite(insetRef.current.offsetY) ? (insetRef.current.offsetY as number) : 0,
          moved: false,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStart) {
        e.preventDefault();
        e.stopPropagation();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        const ratio = Math.max(0.15, dist / pinchStart.dist);
        const nextScale = clampInsetScale(pinchStart.scale * ratio);
        onUpdateRef.current?.({ scale: nextScale });
        showTempLabel(`${nextScale.toFixed(1)}×`);
        return;
      }
      if (e.touches.length === 1 && dragStart) {
        const t = e.touches[0];
        const dxRaw = t.clientX - dragStart.clientX;
        const dyRaw = t.clientY - dragStart.clientY;
        if (!dragStart.moved && Math.hypot(dxRaw, dyRaw) < 4) return;
        dragStart.moved = true;
        e.preventDefault();
        e.stopPropagation();
        setIsInteracting(true);
        const ps = parentScaleRef.current;
        const nextOx = Number(Math.max(-600, Math.min(600, dragStart.ox + dxRaw / ps)).toFixed(1));
        const nextOy = Number(Math.max(-500, Math.min(500, dragStart.oy + dyRaw / ps)).toFixed(1));
        onUpdateRef.current?.({ offsetX: nextOx, offsetY: nextOy });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStart = null;
      }
      if (e.touches.length === 0) {
        if (dragStart && !dragStart.moved) {
          onOpenEditorRef.current?.();
        }
        dragStart = null;
        setIsInteracting(false);
        showTempLabel(null);
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const cur = clampInsetScale(insetRef.current.scale);
      const factor = e.deltaY > 0 ? 0.9 : 1.12;
      const nextScale = clampInsetScale(cur * factor);
      onUpdateRef.current?.({ scale: nextScale });
      showTempLabel(`${nextScale.toFixed(1)}×`);
      window.setTimeout(() => {
        setGestureLabel((prev) => (prev === `${nextScale.toFixed(1)}×` ? null : prev));
      }, 650);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
    };
  }, [interactive]);

  // Mouse drag to reposition the inset media freely
  const beginMouseDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || e.pointerType !== 'mouse' || e.button !== 0) return;
    e.stopPropagation();
    onSelectRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    const ox = Number.isFinite(insetRef.current.offsetX) ? (insetRef.current.offsetX as number) : 0;
    const oy = Number.isFinite(insetRef.current.offsetY) ? (insetRef.current.offsetY as number) : 0;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (ev.buttons === 0) {
        cleanup();
        return;
      }
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      setIsInteracting(true);
      const ps = parentScaleRef.current;
      onUpdateRef.current?.({
        offsetX: Number(Math.max(-600, Math.min(600, ox + dx / ps)).toFixed(1)),
        offsetY: Number(Math.max(-500, Math.min(500, oy + dy / ps)).toFixed(1)),
      });
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', cleanup, true);
      window.removeEventListener('blur', cleanup);
      setIsInteracting(false);
      if (!moved) {
        onOpenEditorRef.current?.();
      }
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', cleanup, true);
    window.addEventListener('blur', cleanup);
  };

  // Bottom-right corner drag handle to resize freely with mouse/stylus too
  const beginCornerResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!interactive) return;
    e.preventDefault();
    e.stopPropagation();
    onSelectRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    const startScale = clampInsetScale(insetRef.current.scale);
    const startW = width;
    setIsInteracting(true);
    setGestureLabel(`${startScale.toFixed(1)}×`);

    const onMove = (ev: PointerEvent) => {
      const ps = parentScaleRef.current;
      const delta = ((ev.clientX - startX) + (ev.clientY - startY)) / (2 * ps);
      const ratio = Math.max(0.25, (startW + delta * 2) / Math.max(24, startW));
      const nextScale = clampInsetScale(startScale * ratio);
      onUpdateRef.current?.({ scale: nextScale });
      setGestureLabel(`${nextScale.toFixed(1)}×`);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', cleanup, true);
      window.removeEventListener('blur', cleanup);
      setIsInteracting(false);
      setGestureLabel(null);
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', cleanup, true);
    window.addEventListener('blur', cleanup);
  };

  const centerY = (centered ? 0 : baseOffsetY + height / 2) + offsetY;

  return (
    <div
      ref={frameRef}
      data-marker-interactive="true"
      data-inset-media="true"
      onPointerDown={beginMouseDrag}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (interactive) onOpenEditorRef.current?.();
      }}
      style={{
        width: `${width}px`,
        height: `${height}px`,
        left: '50%',
        top: '50%',
        transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${centerY}px))`,
        borderColor: isInteracting || isSelected ? '#FFFFFF' : color,
      }}
      title={interactive ? 'ถ่าง/หุบ 2 นิ้วเพื่อย่อ-ขยาย · ลากย้ายตำแหน่ง · แตะเพื่อแก้ไข' : inset.name}
      className={`absolute rounded-lg overflow-hidden bg-[#090D14]/95 border-2 shadow-2xl select-none touch-none ${
        interactive ? 'cursor-grab active:cursor-grabbing pointer-events-auto' : 'pointer-events-none'
      } ${isInteracting ? 'ring-2 ring-amber-400/80' : ''}`}
    >
      {inset.kind === 'video' ? (
        <video
          ref={videoRef}
          src={inset.src}
          muted
          loop
          playsInline
          autoPlay={isPlaying}
          preload="auto"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth > 0 && v.videoHeight > 0 && !inset.aspect) {
              onUpdateRef.current?.({
                aspect: Number((v.videoWidth / v.videoHeight).toFixed(3)),
              });
            }
          }}
          className="w-full h-full object-cover pointer-events-none select-none"
        />
      ) : (
        <img
          src={inset.src}
          alt={inset.name}
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0 && !inset.aspect) {
              onUpdateRef.current?.({
                aspect: Number((img.naturalWidth / img.naturalHeight).toFixed(3)),
              });
            }
          }}
          className="w-full h-full object-cover pointer-events-none select-none"
          draggable={false}
        />
      )}

      {/* Optional sequence badge when measurement circle is hidden */}
      {typeof seqBadge === 'number' && seqBadge > 0 && (
        <span
          className="absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center font-mono text-[10px] font-bold text-slate-950 border-2 border-[#0B0F17] shadow pointer-events-none"
          style={{ backgroundColor: color }}
        >
          {seqBadge}
        </span>
      )}

      {/* Subtle scale feedback pill while pinching/resizing */}
      {gestureLabel && (
        <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-amber-300 font-mono text-[10px] font-bold pointer-events-none leading-none border border-amber-400/50">
          {gestureLabel}
        </span>
      )}

      {/* Corner resize handle (touch pinch & mouse drag both work!) */}
      {interactive && isSelected && (
        <button
          type="button"
          data-marker-interactive="true"
          data-inset-media="true"
          onPointerDown={beginCornerResize}
          onClick={(e) => e.stopPropagation()}
          title="ลากมุมเพื่อปรับขนาด หรือถ่าง 2 นิ้วบนภาพ"
          aria-label="ปรับขนาดรูปหรือวิดีโอที่ผลการวัด"
          className="absolute bottom-0.5 right-0.5 w-5 h-5 rounded bg-slate-950/85 border border-amber-400/90 flex items-center justify-center cursor-nwse-resize touch-none"
        >
          <span className="w-2.5 h-2.5 border-r-2 border-b-2 border-amber-300 -translate-x-0.5 -translate-y-0.5" />
        </button>
      )}
    </div>
  );
}
