import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Film, Image as ImageIcon, Minus, Plus, Scissors, X } from 'lucide-react';
import type { MarkerPoint, StudioProject } from '../types';
import { MAX_DURATION, MIN_DURATION, getMarkerEndTime, sortMarkersByTime } from '../types';

interface TimelineProps {
  project: StudioProject;
  currentTime: number;
  selectedMarkerId: string | null;
  onSeek: (time: number) => void;
  onSelectMarker: (id: string) => void;
  onResizeMarkerWindow: (id: string, appearTime: number, displayDuration: number) => void;
  onChangeDuration?: (newDuration: number) => void;
  onClose?: () => void;
}

type DragMode = 'move' | 'resize-start' | 'resize-end';

interface ActiveBarDrag {
  id: string;
  mode: DragMode;
  pointerId: number;
  startClientX: number;
  origStart: number;
  origEnd: number;
  frozenLane: number;
}

export function Timeline({
  project,
  currentTime,
  selectedMarkerId,
  onSeek,
  onSelectMarker,
  onResizeMarkerWindow,
  onChangeDuration,
  onClose,
}: TimelineProps) {
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const [barDrag, setBarDrag] = useState<ActiveBarDrag | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const sourceDuration =
    project.media.kind === 'video' && project.media.sourceDuration
      ? project.media.sourceDuration
      : project.duration;

  const displayMax = Math.max(project.duration, sourceDuration);
  const hasCutRegion = sourceDuration > project.duration + 0.05;
  const trimPct = (project.duration / displayMax) * 100;

  const clientXToTime = useCallback(
    (clientX: number) => {
      const el = trackAreaRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const raw = ratio * displayMax;
      return Number(Math.max(0, Math.min(project.duration, Math.round(raw * 2) / 2)).toFixed(1));
    },
    [displayMax, project.duration]
  );

  useEffect(() => {
    if (!barDrag && !isScrubbing) return;

    const handleMove = (e: PointerEvent) => {
      if (isScrubbing) {
        onSeek(clientXToTime(e.clientX));
        return;
      }

      if (!barDrag || e.pointerId !== barDrag.pointerId) return;
      e.preventDefault();
      const el = trackAreaRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const deltaSec = ((e.clientX - barDrag.startClientX) / rect.width) * displayMax;
      const snap = (v: number) => Number((Math.round(v * 10) / 10).toFixed(1));
      const minLen = 0.5;

      if (barDrag.mode === 'move') {
        const len = Math.max(minLen, Number((barDrag.origEnd - barDrag.origStart).toFixed(1)));
        const nextStart = snap(Math.max(0, Math.min(project.duration - len, barDrag.origStart + deltaSec)));
        onResizeMarkerWindow(barDrag.id, nextStart, len);
      } else if (barDrag.mode === 'resize-start') {
        const nextStart = snap(Math.max(0, Math.min(barDrag.origEnd - minLen, barDrag.origStart + deltaSec)));
        const nextLen = Number(Math.max(minLen, barDrag.origEnd - nextStart).toFixed(1));
        onResizeMarkerWindow(barDrag.id, nextStart, nextLen);
      } else {
        const nextEnd = snap(Math.max(barDrag.origStart + minLen, Math.min(project.duration, barDrag.origEnd + deltaSec)));
        const nextLen = Number(Math.max(minLen, nextEnd - barDrag.origStart).toFixed(1));
        onResizeMarkerWindow(barDrag.id, barDrag.origStart, nextLen);
      }
    };

    const handleUp = (e: PointerEvent) => {
      if (barDrag && e.pointerId === barDrag.pointerId) {
        setBarDrag(null);
      }
      if (isScrubbing) {
        setIsScrubbing(false);
      }
    };

    window.addEventListener('pointermove', handleMove, { passive: false });
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [barDrag, clientXToTime, displayMax, isScrubbing, onResizeMarkerWindow, onSeek, project.duration]);

  const orderedMarkers = sortMarkersByTime(project.markers);

  // Assign lane rows (0 or 1) if consecutive bars overlap so both are easy to grab
  const laneEndTimes: number[] = [-1, -1];
  const barLanes: Record<string, number> = {};
  for (const m of orderedMarkers) {
    const end = getMarkerEndTime(m, project.duration);
    if (m.appearTime >= laneEndTimes[0]) {
      barLanes[m.id] = 0;
      laneEndTimes[0] = end;
    } else if (m.appearTime >= laneEndTimes[1]) {
      barLanes[m.id] = 1;
      laneEndTimes[1] = end;
    } else {
      barLanes[m.id] = laneEndTimes[0] <= laneEndTimes[1] ? 0 : 1;
      laneEndTimes[barLanes[m.id]] = Math.max(laneEndTimes[barLanes[m.id]], end);
    }
  }
  const hasOverlap = laneEndTimes[1] >= 0;

  const tickStep =
    displayMax <= 30 ? 5 : displayMax <= 60 ? 10 : displayMax <= 120 ? 15 : 30;
  const majorTicks: number[] = [];
  for (let s = 0; s <= Math.ceil(displayMax); s += tickStep) {
    if (s <= displayMax) majorTicks.push(s);
  }

  return (
    <div className="h-[192px] border-t border-slate-800/90 bg-[#0A0E16] flex flex-col shrink-0 select-none">
      {/* Timeline Header Bar */}
      <div className="h-9 px-4 border-b border-slate-800/70 flex items-center justify-between gap-3 text-[11px] text-slate-400">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-semibold text-slate-200 whitespace-nowrap">ไทม์ไลน์ช่วงเวลาแสดงผล</span>
          <span aria-hidden="true" className="hidden md:inline">·</span>
          <span className="hidden md:inline truncate">ลากแท่งเพื่อเลื่อนเวลา · ลากขอบซ้าย/ขวาเพื่อปรับระยะเวลาแสดงผล</span>
        </div>
        <div className="flex items-center gap-2.5 font-mono tabular-nums shrink-0">
          {onChangeDuration ? (
            <div className="inline-flex items-center gap-1.5 rounded-md bg-slate-900/90 border border-slate-800 px-2 py-0.5 font-sans">
              <span className="text-[11px] text-slate-400 whitespace-nowrap">ความยาวคลิป</span>
              <button
                type="button"
                onClick={() => onChangeDuration(project.duration - 1)}
                disabled={project.duration <= MIN_DURATION}
                aria-label="ลดความยาวคลิป"
                className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>
              <input
                type="range"
                min={MIN_DURATION}
                max={MAX_DURATION}
                step={1}
                value={project.duration}
                onChange={(e) => onChangeDuration(Number(e.target.value))}
                aria-label="แถบปรับความยาวคลิปในไทม์ไลน์"
                className="studio-slider w-20 sm:w-28"
              />
              <button
                type="button"
                onClick={() => onChangeDuration(project.duration + 1)}
                disabled={project.duration >= MAX_DURATION}
                aria-label="เพิ่มความยาวคลิป"
                className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>
              <span className="font-mono text-[11px] font-semibold text-amber-300 w-9 text-right tabular-nums">
                {project.duration}วิ
              </span>
            </div>
          ) : (
            <span className="text-slate-300">
              ความยาว {project.duration}วิ
            </span>
          )}
          {hasCutRegion && (
            <span className="inline-flex items-center gap-1 text-rose-400 font-sans font-medium">
              <Scissors className="w-3 h-3" />
              ตัดออก {(sourceDuration - project.duration).toFixed(1)}วิ
            </span>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="ซ่อนไทม์ไลน์"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-[11px] font-sans font-medium text-slate-200 hover:bg-slate-700 hover:text-white cursor-pointer transition-colors"
            >
              <X className="w-3 h-3" />
              ซ่อน
            </button>
          )}
        </div>
      </div>

      {/* Tracks Layout */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Track Labels */}
        <div className="w-28 sm:w-36 shrink-0 border-r border-slate-800/80 bg-[#0D121C] flex flex-col">
          <div className="h-7 border-b border-slate-800/70 px-3 flex items-center text-[10px] font-mono text-slate-500">
            วินาที
          </div>
          <div className="h-9 border-b border-slate-800/60 px-3 flex items-center gap-1.5 text-[11px] text-slate-300">
            {project.media.kind === 'video' ? (
              <Film className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            ) : (
              <ImageIcon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            )}
            <span className="truncate">{project.media.kind === 'video' ? 'วิดีโอหลัก' : 'ภาพพื้นหลัง'}</span>
          </div>
          <div className="flex-1 px-3 flex items-center gap-1.5 text-[11px] text-slate-300">
            <Bell className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">ช่วงแสดงจุดวัด</span>
          </div>
        </div>

        {/* Right Interactive Track Area */}
        <div
          ref={trackAreaRef}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.scrub === 'true') {
              setIsScrubbing(true);
              onSeek(clientXToTime(e.clientX));
            }
          }}
          className="relative flex-1 bg-[#090D14] cursor-pointer overflow-hidden mr-3"
        >
          {/* Time Ruler */}
          <div data-scrub="true" className="h-7 border-b border-slate-800/70 relative">
            {majorTicks.map((s) => (
              <div
                key={s}
                data-scrub="true"
                className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                style={{ left: `${(s / displayMax) * 100}%` }}
              >
                <span className="font-mono text-[10px] text-slate-400 pl-1 pt-0.5 tabular-nums">
                  {s}s
                </span>
                <span className="w-px h-2 bg-slate-700" />
              </div>
            ))}
          </div>

          {/* Media Clip Track */}
          <div data-scrub="true" className="h-9 border-b border-slate-800/60 relative flex items-center">
            <div
              data-scrub="true"
              className="h-6 rounded-md bg-slate-800/90 border border-slate-700/80 flex items-center justify-between px-2.5 text-[11px] text-slate-200 overflow-hidden"
              style={{ width: `${trimPct}%` }}
            >
              <span className="truncate font-medium">{project.media.name}</span>
              <span className="font-mono text-[10px] text-slate-400 ml-2 shrink-0 tabular-nums">
                {project.media.kind === 'video' && hasCutRegion
                  ? `${project.trimStart.toFixed(1)}s–${(project.trimStart + project.duration).toFixed(1)}s`
                  : `0.0s–${project.duration}.0s`}
              </span>
            </div>
          </div>

          {/* Resizable Marker Time-Range Bars Track */}
          <div data-scrub="true" className="h-[calc(100%-64px)] relative">
            {orderedMarkers.length === 0 && (
              <div
                data-scrub="true"
                className="absolute inset-0 flex items-center justify-center text-[11px] text-slate-500 pointer-events-none"
              >
                ปักจุดวัดบนวิดีโอเพื่อกำหนดช่วงเวลาแสดงผล
              </div>
            )}

            {orderedMarkers.map((m: MarkerPoint, idx: number) => {
              const seqNum = idx + 1;
              const endTime = getMarkerEndTime(m, project.duration);
              const len = Math.max(0.5, endTime - m.appearTime);
              const leftPct = Math.max(0, Math.min(100, (m.appearTime / displayMax) * 100));
              const widthPct = Math.max(2.2, Math.min(100 - leftPct, (len / displayMax) * 100));
              const isSelected = selectedMarkerId === m.id;
              const isPastTrim = m.appearTime > project.duration;
              const computedLane = barLanes[m.id] ?? 0;
              const lane = barDrag?.id === m.id ? barDrag.frozenLane : computedLane;

              const topClass = hasOverlap || barDrag
                ? lane === 0
                  ? 'top-2 h-8'
                  : 'bottom-2 h-8'
                : 'top-1/2 -translate-y-1/2 h-10';

              const startDrag = (mode: DragMode) => (e: React.PointerEvent) => {
                e.preventDefault();
                e.stopPropagation();
                onSelectMarker(m.id);
                setBarDrag({
                  id: m.id,
                  mode,
                  pointerId: e.pointerId,
                  startClientX: e.clientX,
                  origStart: m.appearTime,
                  origEnd: endTime,
                  frozenLane: computedLane,
                });
              };

              return (
                <div
                  key={m.id}
                  onPointerDown={startDrag('move')}
                  style={{
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    backgroundColor: isPastTrim ? 'rgba(100,116,139,0.28)' : `${m.color}28`,
                    borderColor: isSelected ? '#F8FAFC' : isPastTrim ? '#64748B' : m.color,
                  }}
                  title={`จุดที่ ${seqNum}: แสดงช่วง ${m.appearTime.toFixed(1)}s – ${endTime.toFixed(1)}s (${len.toFixed(1)} วิ) · ลากขอบเพื่อปรับระยะเวลา`}
                  className={`absolute ${topClass} rounded-md border flex items-center overflow-hidden cursor-grab active:cursor-grabbing touch-none ${
                    isSelected ? 'z-30 shadow-lg ring-1 ring-white/60' : 'z-20'
                  }`}
                >
                  {/* Left Resize Handle */}
                  <div
                    onPointerDown={startDrag('resize-start')}
                    className="w-2.5 h-full shrink-0 cursor-ew-resize hover:bg-white/25 flex items-center justify-center"
                    style={{ backgroundColor: `${m.color}55` }}
                  >
                    <span className="w-px h-3 bg-slate-950/70" />
                  </div>

                  {/* Bar Content */}
                  <div className="flex-1 min-w-0 px-2 flex items-center justify-between gap-1.5 pointer-events-none">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-5 h-5 rounded-full shrink-0 flex items-center justify-center font-mono text-[10px] font-bold text-slate-950"
                        style={{ backgroundColor: isPastTrim ? '#64748B' : m.color }}
                      >
                        {seqNum}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-white truncate tabular-nums">
                        {m.value || '—'} {m.unit}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-slate-200/85 shrink-0 hidden md:inline tabular-nums">
                      {m.appearTime.toFixed(1)}–{endTime.toFixed(1)}s
                    </span>
                  </div>

                  {/* Subtle zoom duration indicator bar inside timeline */}
                  {m.zoomFocus?.enabled && (
                    <div
                      title={`ช่วงซูมจุดวัด ${Math.min(len, m.zoomFocus.duration).toFixed(1)} วินาที`}
                      className="absolute bottom-0 left-0 h-1 bg-cyan-400/90 pointer-events-none"
                      style={{
                        width: `${Math.max(8, Math.min(100, (m.zoomFocus.duration / len) * 100))}%`,
                      }}
                    />
                  )}

                  {/* Right Resize Handle */}
                  <div
                    onPointerDown={startDrag('resize-end')}
                    className="w-2.5 h-full shrink-0 cursor-ew-resize hover:bg-white/25 flex items-center justify-center"
                    style={{ backgroundColor: `${m.color}55` }}
                  >
                    <span className="w-px h-3 bg-slate-950/70" />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Hatched Trimmed / Cut-Off Zone when source video > duration */}
          {hasCutRegion && (
            <div
              className="absolute inset-y-0 right-0 trim-hatch border-l-2 border-rose-500/80 pointer-events-none flex items-center justify-center z-10"
              style={{ left: `${trimPct}%` }}
            >
              <span className="px-2 py-0.5 rounded bg-rose-950/90 border border-rose-500/50 text-[10px] font-medium text-rose-200 whitespace-nowrap">
                ตัดออก
              </span>
            </div>
          )}

          {/* Cutoff line at selected duration */}
          {!hasCutRegion && (
            <div
              className="absolute inset-y-0 w-0.5 bg-amber-500/40 pointer-events-none"
              style={{ left: `${trimPct}%` }}
            />
          )}

          {/* Playhead Scrubber */}
          <div
            className="absolute inset-y-0 w-0.5 bg-amber-400 pointer-events-none z-40"
            style={{ left: `${Math.max(0, Math.min(100, (currentTime / displayMax) * 100))}%` }}
          >
            <div className="w-3 h-3 -ml-[5px] -mt-0.5 bg-amber-400 rotate-45 rounded-[2px]" />
          </div>
        </div>
      </div>
    </div>
  );
}
