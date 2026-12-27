import { useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Crosshair,
  Focus,
  ImagePlus,
  Maximize,
  Minimize,
  Minus,
  Move,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Volume2,
  X,
  Zap,
  ZoomIn,
} from 'lucide-react';
import type {
  CalloutPlacement,
  InsetMedia,
  MarkerPoint,
  MeasurementType,
  MediaTransform,
  StudioProject,
  TickProfile,
  WaveformType,
} from '../types';
import {
  DEFAULT_MEDIA_TRANSFORM,
  DEFAULT_CALLOUT_SCALE,
  DEFAULT_INSET_SCALE,
  DEFAULT_MARKER_SIZE,
  DEFAULT_MARKER_STYLE,
  DEFAULT_MAX_MARKERS,
  DEFAULT_ZOOM_BOX_WIDTH,
  DEFAULT_ZOOM_TRANSITION,
  DURATION_PRESETS,
  MARKER_COLORS,
  MARKER_STYLE_OPTIONS,
  MAX_DURATION,
  MAX_INSET_SCALE,
  MAX_MARKERS_LIMIT,
  MAX_MARKERS_PRESETS,
  MEASUREMENT_TYPE_OPTIONS,
  MIN_DURATION,
  MIN_INSET_SCALE,
  MIN_MARKERS,
  TICK_PROFILE_OPTIONS,
  WAVEFORM_OPTIONS,
  clampInsetScale,
  clampMaxMarkers,
  createDefaultZoomFocus,
  getMarkerEndTime,
  sortMarkersByTime,
} from '../types';
import {
  boxWidthToMagnification,
  magnificationToBoxWidth,
} from '../utils/zoomCamera';

const NUDGE_STEPS = [0.1, 0.5, 1, 2] as const;

interface MarkerInspectorProps {
  project: StudioProject;
  selectedMarkerId: string | null;
  nudgeTarget: 'tip' | 'label';
  nudgeStep: number;
  onClose?: () => void;
  onChangeNudgeTarget: (target: 'tip' | 'label') => void;
  onChangeNudgeStep: (step: number) => void;
  onSelectMarker: (id: string) => void;
  onAddMarker: () => void;
  onUpdateMarker: (id: string, patch: Partial<MarkerPoint>) => void;
  onDeleteMarker: (id: string) => void;
  onDuplicateMarker: (id: string) => void;
  onAutoSpaceMarkers: () => void;
  onUpdateProject: (patch: Partial<StudioProject>) => void;
  onUpdateMediaTransform: (patch: Partial<MediaTransform>) => void;
  onResetMediaTransform: () => void;
  onChangeDuration: (newDuration: number) => void;
  onChangeMaxMarkers: (maxMarkers: number) => void;
  onTestTick: (profile?: TickProfile) => void;
  onUploadInsetMedia: (markerId: string, file: File) => void;
  onUpdateInsetMedia: (markerId: string, patch: Partial<InsetMedia>) => void;
  onRemoveInsetMedia: (markerId: string) => void;
  onApplyStyleToAll: (
    markerStyle: MarkerPoint['markerStyle'],
    markerSize: number,
    calloutScale: number
  ) => void;
  onStartEditZoom?: (markerId: string) => void;
  onTestMarkerZoom?: (markerId: string) => void;
}

export function MarkerInspector({
  project,
  selectedMarkerId,
  nudgeTarget,
  nudgeStep,
  onClose,
  onChangeNudgeTarget,
  onChangeNudgeStep,
  onSelectMarker,
  onAddMarker,
  onUpdateMarker,
  onDeleteMarker,
  onDuplicateMarker,
  onAutoSpaceMarkers,
  onUpdateProject,
  onUpdateMediaTransform,
  onResetMediaTransform,
  onChangeDuration,
  onChangeMaxMarkers,
  onTestTick,
  onUploadInsetMedia,
  onUpdateInsetMedia,
  onRemoveInsetMedia,
  onApplyStyleToAll,
  onStartEditZoom,
  onTestMarkerZoom,
}: MarkerInspectorProps) {
  const [activeTab, setActiveTab] = useState<'markers' | 'transform' | 'settings'>('markers');
  const insetInputRef = useRef<HTMLInputElement>(null);

  const clampCoord = (val: number) => Number(Math.max(1, Math.min(99, val)).toFixed(1));
  const normalizeRotation = (deg: number) => {
    let r = deg;
    while (r > 180) r -= 360;
    while (r < -180) r += 360;
    return Math.round(r);
  };
  const mt = project.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;

  const orderedMarkers = sortMarkersByTime(project.markers);
  const selectedMarker =
    orderedMarkers.find((m) => m.id === selectedMarkerId) ?? orderedMarkers[0] ?? null;
  const selectedSeq = selectedMarker
    ? orderedMarkers.findIndex((m) => m.id === selectedMarker.id) + 1
    : 0;

  const maxMarkers = clampMaxMarkers(project.maxMarkers ?? DEFAULT_MAX_MARKERS);
  const canAddMore = project.markers.length < maxMarkers;
  const hasLongVideo =
    project.media.kind === 'video' &&
    project.media.sourceDuration !== undefined &&
    project.media.sourceDuration > project.duration + 0.05;
  const maxTrimStart = hasLongVideo
    ? Math.max(0, Number((project.media.sourceDuration! - project.duration).toFixed(1)))
    : 0;

  const selectedTypeMeta = selectedMarker
    ? MEASUREMENT_TYPE_OPTIONS.find((opt) => opt.id === selectedMarker.measurementType) ??
      MEASUREMENT_TYPE_OPTIONS[0]
    : null;

  const handleTypeChange = (typeId: MeasurementType) => {
    if (!selectedMarker) return;
    const meta = MEASUREMENT_TYPE_OPTIONS.find((o) => o.id === typeId);
    if (!meta) return;
    onUpdateMarker(selectedMarker.id, {
      measurementType: typeId,
      category: meta.category,
      unit: meta.defaultUnit,
      waveform: meta.defaultWaveform,
    });
  };

  return (
    <aside className="w-full h-full border-l border-slate-800/90 bg-[#0D121C] flex flex-col shrink-0">
      {/* Drawer Header */}
      <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0 bg-[#0A0F18]">
        <span className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-amber-400" />
          เมนูเครื่องมือแก้ไข
        </span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดเมนู"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
            ปิด
          </button>
        )}
      </div>

      {/* Segmented Inspector Tabs */}
      <div className="p-3 border-b border-slate-800/80 shrink-0">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#090D14] border border-slate-800/90">
          <button
            type="button"
            onClick={() => setActiveTab('markers')}
            className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'markers'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            จุด ({project.markers.length}/{maxMarkers})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('transform')}
            className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'transform'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Move className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ขนาด/หมุน
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            ตั้งค่า/เวลา
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'markers' ? (
          <>
            {/* Configurable Max Markers Control */}
            <div className="rounded-lg bg-[#090D14]/85 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  กำหนดจำนวนจุดมาร์ก
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onChangeMaxMarkers(maxMarkers - 1)}
                    disabled={maxMarkers <= MIN_MARKERS}
                    aria-label="ลดจำนวนจุดมาร์กสูงสุด"
                    className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="number"
                    min={MIN_MARKERS}
                    max={MAX_MARKERS_LIMIT}
                    step={1}
                    value={maxMarkers}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) onChangeMaxMarkers(val);
                    }}
                    aria-label="จำนวนจุดมาร์กสูงสุด"
                    className="w-11 h-6 rounded bg-[#0B0F17] border border-slate-700 text-center font-mono text-xs font-semibold text-amber-300 focus:outline-none focus:border-amber-500 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => onChangeMaxMarkers(maxMarkers + 1)}
                    disabled={maxMarkers >= MAX_MARKERS_LIMIT}
                    aria-label="เพิ่มจำนวนจุดมาร์กสูงสุด"
                    className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-6 gap-1">
                {MAX_MARKERS_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChangeMaxMarkers(preset)}
                    className={`py-1 rounded font-mono text-[11px] font-medium border cursor-pointer transition-colors tabular-nums ${
                      maxMarkers === preset
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              {project.markers.length > maxMarkers && (
                <p className="text-[10px] text-amber-300/90 leading-snug">
                  มีจุดวัดอยู่แล้ว {project.markers.length} จุด (เกินค่าที่ตั้ง {maxMarkers} จุด) — ระบบจะไม่ลบจุดเดิมออกอัตโนมัติ
                </p>
              )}
            </div>

            {/* Ordered Marker List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-300">ลำดับจุดวัดค่า</h2>
                <div className="flex items-center gap-2">
                  {project.markers.length > 1 && (
                    <button
                      type="button"
                      onClick={onAutoSpaceMarkers}
                      className="text-[11px] text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer whitespace-nowrap"
                    >
                      จัดเรียงเวลาอัตโนมัติ
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onAddMarker}
                    disabled={!canAddMore}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 hover:text-amber-300 disabled:text-slate-600 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" />
                    เพิ่มจุดมาร์ก
                  </button>
                </div>
              </div>

              {orderedMarkers.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-700 bg-slate-900/50 p-5 text-center space-y-2.5">
                  <p className="text-sm text-slate-200 font-medium">ยังไม่มีจุดวัด</p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    กดปุ่มด้านล่าง แล้วคลิกตำแหน่งบนวิดีโอเพื่อกำหนดจุดวัดเองได้สูงสุด {maxMarkers} จุด
                  </p>
                  <button
                    type="button"
                    onClick={onAddMarker}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    เพิ่มจุดวัดบนวิดีโอ
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {orderedMarkers.map((m, idx) => {
                    const isSelected = selectedMarker?.id === m.id;
                    const isPastTrim = m.appearTime > project.duration;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onSelectMarker(m.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-slate-800/85 border-slate-500'
                            : 'bg-[#090D14]/70 border-slate-800/90 hover:border-slate-700'
                        }`}
                      >
                        <span
                          className="w-6 h-6 rounded-full flex items-center justify-center font-mono text-[11px] font-bold text-slate-950 shrink-0"
                          style={{ backgroundColor: isPastTrim ? '#64748B' : m.color }}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-100 truncate">
                              {m.label}
                            </span>
                            <span
                              className={`font-mono text-[10px] tabular-nums shrink-0 ${
                                isPastTrim ? 'text-rose-400' : 'text-slate-400'
                              }`}
                            >
                              {m.appearTime.toFixed(1)}–{getMarkerEndTime(m, project.duration).toFixed(1)}s
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 leading-tight mt-0.5">
                            <span className="font-mono text-slate-200 font-medium tabular-nums">
                              {m.value} {m.unit}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{m.category === 'signal' ? 'สัญญาณ' : 'ค่าไฟ'}</span>
                            {isPastTrim && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-rose-400">ถูกตัด</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Selected Marker Editor */}
            {selectedMarker && (
              <div className="pt-4 border-t border-slate-800/80 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center font-mono text-[11px] font-bold text-slate-950 shrink-0"
                      style={{ backgroundColor: selectedMarker.color }}
                    >
                      {selectedSeq}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-100 truncate">
                      แก้ไขจุดที่ {selectedSeq}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDuplicateMarker(selectedMarker.id)}
                      disabled={!canAddMore}
                      title="ทำซ้ำจุดมาร์ก"
                      className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMarker(selectedMarker.id)}
                      title="ลบจุดมาร์ก"
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-950/50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Arrow + Circle editing guidance */}
                <p className="text-[11px] text-cyan-300/90 bg-cyan-950/30 border border-cyan-500/25 rounded-md px-2.5 py-2 leading-relaxed">
                  ลากปลายลูกศรหรือวงกลมบนวิดีโอได้โดยตรง · หรือใช้ปุ่มเลื่อนละเอียดด้านล่าง · ดับเบิลคลิกวงกลมเพื่อพิมพ์ตัวเลข
                </p>

                {/* Fine-Precision Position Nudge Controls */}
                {(() => {
                  const activeX =
                    nudgeTarget === 'tip'
                      ? selectedMarker.x
                      : (selectedMarker.labelX ?? selectedMarker.x);
                  const activeY =
                    nudgeTarget === 'tip'
                      ? selectedMarker.y
                      : (selectedMarker.labelY ?? selectedMarker.y);

                  const applyCoords = (nx: number, ny: number) => {
                    const cx = clampCoord(nx);
                    const cy = clampCoord(ny);
                    if (nudgeTarget === 'tip') {
                      onUpdateMarker(selectedMarker.id, { x: cx, y: cy });
                    } else {
                      onUpdateMarker(selectedMarker.id, { labelX: cx, labelY: cy });
                    }
                  };

                  return (
                    <div className="rounded-lg bg-[#090D14]/85 border border-slate-800 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                          <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
                          เลื่อนตำแหน่งแบบละเอียด
                        </span>
                        <span className="font-mono text-[10px] text-amber-300 tabular-nums">
                          {activeX.toFixed(1)}%, {activeY.toFixed(1)}%
                        </span>
                      </div>

                      {/* Target part switch */}
                      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#0B0F17] border border-slate-800">
                        <button
                          type="button"
                          onClick={() => onChangeNudgeTarget('tip')}
                          className={`py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                            nudgeTarget === 'tip'
                              ? 'bg-cyan-500/20 text-cyan-300'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          ปลายลูกศรชี้
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeNudgeTarget('label')}
                          className={`py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                            nudgeTarget === 'label'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          วงกลม/กล่องผลวัด
                        </button>
                      </div>

                      {/* Step size pills */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">
                          ระยะต่อครั้ง
                        </span>
                        <div className="grid grid-cols-4 gap-1 flex-1 max-w-[190px]">
                          {NUDGE_STEPS.map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => onChangeNudgeStep(st)}
                              className={`py-1 rounded font-mono text-[10px] font-medium border cursor-pointer transition-colors tabular-nums ${
                                nudgeStep === st
                                  ? 'bg-slate-700 border-slate-500 text-white'
                                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {st}%
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* D-pad + Exact numeric X / Y */}
                      <div className="flex items-center gap-3 pt-0.5">
                        <div className="grid grid-cols-3 gap-1 shrink-0">
                          <span />
                          <button
                            type="button"
                            onClick={() => applyCoords(activeX, activeY - nudgeStep)}
                            title="เลื่อนขึ้น"
                            className="w-8 h-7 rounded bg-slate-800/90 border border-slate-700 flex items-center justify-center text-slate-200 hover:bg-slate-700 hover:text-white active:scale-95 cursor-pointer"
                          >
                            <ChevronUp className="w-4 h-4" />
                          </button>
                          <span />
                          <button
                            type="button"
                            onClick={() => applyCoords(activeX - nudgeStep, activeY)}
                            title="เลื่อนซ้าย"
                            className="w-8 h-7 rounded bg-slate-800/90 border border-slate-700 flex items-center justify-center text-slate-200 hover:bg-slate-700 hover:text-white active:scale-95 cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <span className="w-8 h-7 rounded bg-[#0B0F17] border border-slate-800 flex items-center justify-center text-[9px] font-mono text-slate-500">
                            {nudgeStep}
                          </span>
                          <button
                            type="button"
                            onClick={() => applyCoords(activeX + nudgeStep, activeY)}
                            title="เลื่อนขวา"
                            className="w-8 h-7 rounded bg-slate-800/90 border border-slate-700 flex items-center justify-center text-slate-200 hover:bg-slate-700 hover:text-white active:scale-95 cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                          <span />
                          <button
                            type="button"
                            onClick={() => applyCoords(activeX, activeY + nudgeStep)}
                            title="เลื่อนลง"
                            className="w-8 h-7 rounded bg-slate-800/90 border border-slate-700 flex items-center justify-center text-slate-200 hover:bg-slate-700 hover:text-white active:scale-95 cursor-pointer"
                          >
                            <ChevronDown className="w-4 h-4" />
                          </button>
                          <span />
                        </div>

                        <div className="flex-1 space-y-2">
                          <label className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                            <span>แนวนอน X%</span>
                            <input
                              type="number"
                              min={1}
                              max={99}
                              step={0.1}
                              value={Number(activeX.toFixed(1))}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v)) applyCoords(v, activeY);
                              }}
                              className="w-20 rounded bg-[#0B0F17] border border-slate-700 px-2 py-1 text-right font-mono text-xs text-slate-100 focus:outline-none focus:border-amber-500 tabular-nums"
                            />
                          </label>
                          <label className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                            <span>แนวตั้ง Y%</span>
                            <input
                              type="number"
                              min={1}
                              max={99}
                              step={0.1}
                              value={Number(activeY.toFixed(1))}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v)) applyCoords(activeX, v);
                              }}
                              className="w-20 rounded bg-[#0B0F17] border border-slate-700 px-2 py-1 text-right font-mono text-xs text-slate-100 focus:outline-none focus:border-amber-500 tabular-nums"
                            />
                          </label>
                          <p className="text-[10px] text-slate-500 leading-tight">
                            คีย์ลัด: Alt + ลูกศร (Shift+Alt = 0.1%)
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Pointer Style & Ultra-Compact Size Controls */}
                {(() => {
                  const curStyle = selectedMarker.markerStyle ?? DEFAULT_MARKER_STYLE;
                  const curSize = selectedMarker.markerSize ?? DEFAULT_MARKER_SIZE;
                  const curCalloutScale = selectedMarker.calloutScale ?? DEFAULT_CALLOUT_SCALE;

                  return (
                    <div className="rounded-lg bg-[#090D14]/85 border border-slate-800 p-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-200">
                          รูปแบบ & ขนาดจุดชี้/กรอบผลวัด
                        </span>
                        {project.markers.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              onApplyStyleToAll(curStyle, curSize, curCalloutScale)
                            }
                            className="text-[10px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer whitespace-nowrap"
                          >
                            ใช้กับทุกจุด
                          </button>
                        )}
                      </div>

                      {/* Pointer shape selector */}
                      <div className="space-y-1.5">
                        <span className="text-[11px] text-slate-400 block">รูปแบบจุดมาร์ก</span>
                        <div className="grid grid-cols-5 gap-1">
                          {MARKER_STYLE_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                onUpdateMarker(selectedMarker.id, { markerStyle: opt.id })
                              }
                              className={`py-1.5 px-1 rounded border text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                curStyle === opt.id
                                  ? 'bg-cyan-500/20 border-cyan-500/70 text-cyan-200'
                                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {opt.label === 'หัวสามเหลี่ยม' ? 'สามเหลี่ยม' : opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Pointer arrow/tip size */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">ขนาดลูกศร / ตัวชี้</span>
                          <span className="font-mono text-cyan-300 tabular-nums">
                            {Math.round(curSize * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.35}
                          max={2}
                          step={0.05}
                          value={curSize}
                          onChange={(e) =>
                            onUpdateMarker(selectedMarker.id, {
                              markerSize: Number(e.target.value),
                            })
                          }
                          className="studio-slider w-full"
                        />
                        <div className="grid grid-cols-4 gap-1">
                          {[
                            { val: 0.4, label: 'จิ๋วสุด' },
                            { val: 0.65, label: 'เล็ก' },
                            { val: 1.0, label: 'กลาง' },
                            { val: 1.4, label: 'ใหญ่' },
                          ].map((p) => (
                            <button
                              key={p.val}
                              type="button"
                              onClick={() =>
                                onUpdateMarker(selectedMarker.id, { markerSize: p.val })
                              }
                              className={`py-1 rounded text-[10px] font-medium border cursor-pointer transition-colors ${
                                Math.abs(curSize - p.val) < 0.04
                                  ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-200'
                                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Readout circle / card frame size */}
                      <div className="space-y-1.5 pt-2 border-t border-slate-800/70">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">ขนาดวงกลม / กรอบผลวัด</span>
                          <span className="font-mono text-amber-300 tabular-nums">
                            {Math.round(curCalloutScale * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.45}
                          max={1.5}
                          step={0.05}
                          value={curCalloutScale}
                          onChange={(e) =>
                            onUpdateMarker(selectedMarker.id, {
                              calloutScale: Number(e.target.value),
                            })
                          }
                          className="studio-slider w-full"
                        />
                        <div className="grid grid-cols-4 gap-1">
                          {[
                            { val: 0.5, label: 'จิ๋วสุด' },
                            { val: 0.75, label: 'เล็ก' },
                            { val: 1.0, label: 'กลาง' },
                            { val: 1.25, label: 'ใหญ่' },
                          ].map((p) => (
                            <button
                              key={p.val}
                              type="button"
                              onClick={() =>
                                onUpdateMarker(selectedMarker.id, { calloutScale: p.val })
                              }
                              className={`py-1 rounded text-[10px] font-medium border cursor-pointer transition-colors ${
                                Math.abs(curCalloutScale - p.val) < 0.04
                                  ? 'bg-amber-500/20 border-amber-500/60 text-amber-200'
                                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Visible Time Window (Start + Duration) */}
                {(() => {
                  const endTime = getMarkerEndTime(selectedMarker, project.duration);
                  const nextMarker = orderedMarkers.find(
                    (m) => m.id !== selectedMarker.id && m.appearTime > selectedMarker.appearTime
                  );
                  const overlapsNext = Boolean(nextMarker && endTime > nextMarker.appearTime + 0.05);

                  return (
                    <div className="rounded-lg bg-[#090D14]/80 border border-slate-800 p-3 space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-200 font-semibold">ช่วงเวลาแสดงผลการวัด</span>
                        <span className="font-mono text-amber-400 font-semibold tabular-nums">
                          {selectedMarker.appearTime.toFixed(1)}s – {endTime.toFixed(1)}s
                        </span>
                      </div>

                      {/* Start time */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <label htmlFor="appear-time" className="text-slate-400">
                            เริ่มแสดงที่วินาทีที่
                          </label>
                          <span className="font-mono text-slate-200 tabular-nums">
                            {selectedMarker.appearTime.toFixed(1)}s
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="range"
                            min={0}
                            max={Math.max(project.duration - 0.5, 0.5)}
                            step={0.5}
                            value={Math.min(selectedMarker.appearTime, project.duration - 0.5)}
                            onChange={(e) =>
                              onUpdateMarker(selectedMarker.id, {
                                appearTime: Number(e.target.value),
                              })
                            }
                            className="studio-slider flex-1"
                          />
                          <input
                            id="appear-time"
                            type="number"
                            min={0}
                            max={Math.max(0, project.duration - 0.5)}
                            step={0.5}
                            value={selectedMarker.appearTime}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val)) {
                                onUpdateMarker(selectedMarker.id, {
                                  appearTime: Math.max(0, Math.min(project.duration - 0.5, val)),
                                });
                              }
                            }}
                            className="w-16 rounded-md bg-[#0B0F17] border border-slate-700 px-2 py-1 text-right font-mono text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                          />
                        </div>
                      </div>

                      {/* Visible Duration */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <label htmlFor="display-dur" className="text-slate-400">
                            แสดงนาน (แล้วซ่อนอัตโนมัติ)
                          </label>
                          <span className="font-mono text-slate-200 tabular-nums">
                            {(selectedMarker.displayDuration ?? 3.5).toFixed(1)} วิ
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="range"
                            min={0.5}
                            max={Math.max(1, project.duration - selectedMarker.appearTime)}
                            step={0.5}
                            value={Math.min(
                              selectedMarker.displayDuration ?? 3.5,
                              Math.max(0.5, project.duration - selectedMarker.appearTime)
                            )}
                            onChange={(e) =>
                              onUpdateMarker(selectedMarker.id, {
                                displayDuration: Number(e.target.value),
                              })
                            }
                            className="studio-slider flex-1"
                          />
                          <input
                            id="display-dur"
                            type="number"
                            min={0.5}
                            max={project.duration}
                            step={0.5}
                            value={selectedMarker.displayDuration ?? 3.5}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val)) {
                                onUpdateMarker(selectedMarker.id, {
                                  displayDuration: Math.max(0.5, Math.min(project.duration, val)),
                                });
                              }
                            }}
                            className="w-16 rounded-md bg-[#0B0F17] border border-slate-700 px-2 py-1 text-right font-mono text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                          />
                        </div>
                        <div className="grid grid-cols-6 gap-1 pt-1">
                          {[1, 2, 3, 5, 8].map((sec) => {
                            const cur = selectedMarker.displayDuration ?? 3.5;
                            const isMatch = Math.abs(cur - sec) < 0.05;
                            return (
                              <button
                                key={sec}
                                type="button"
                                onClick={() =>
                                  onUpdateMarker(selectedMarker.id, {
                                    displayDuration: Math.min(project.duration, sec),
                                  })
                                }
                                className={`py-1 rounded font-mono text-[10px] font-medium border cursor-pointer transition-colors tabular-nums ${
                                  isMatch
                                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                                    : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {sec}วิ
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateMarker(selectedMarker.id, {
                                displayDuration: Math.max(
                                  0.5,
                                  Number((project.duration - selectedMarker.appearTime).toFixed(1))
                                ),
                              })
                            }
                            title="แสดงค้างไว้จนจบคลิป"
                            className="py-1 rounded text-[10px] font-medium border bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer transition-colors whitespace-nowrap"
                          >
                            จบคลิป
                          </button>
                        </div>
                      </div>

                      {overlapsNext && nextMarker && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMarker(selectedMarker.id, {
                              displayDuration: Math.max(
                                0.5,
                                Number((nextMarker.appearTime - selectedMarker.appearTime).toFixed(1))
                              ),
                            })
                          }
                          className="w-full py-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                        >
                          ตัดจบก่อนจุดถัดไป ({nextMarker.appearTime.toFixed(1)}s)
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Measurement-Point Zoom Focus Card */}
                {(() => {
                  const maxVisibleDur = Math.max(
                    0.5,
                    Number(
                      (
                        getMarkerEndTime(selectedMarker, project.duration) -
                        selectedMarker.appearTime
                      ).toFixed(1)
                    )
                  );
                  const z = selectedMarker.zoomFocus;
                  const isZoomEnabled = Boolean(z?.enabled);
                  const curBoxW = z?.boxWidthPct ?? DEFAULT_ZOOM_BOX_WIDTH;
                  const curMag = boxWidthToMagnification(curBoxW);
                  const curZoomDur = Math.min(
                    maxVisibleDur,
                    Math.max(0.5, z?.duration ?? Math.min(3.0, maxVisibleDur))
                  );
                  const curTr = z?.transitionSec ?? DEFAULT_ZOOM_TRANSITION;

                  const ensureZoom = () =>
                    z ??
                    createDefaultZoomFocus(
                      selectedMarker.x,
                      selectedMarker.y,
                      maxVisibleDur,
                      selectedMarker.tipAnchor
                    );

                  const patchZoom = (patch: Partial<NonNullable<MarkerPoint['zoomFocus']>>) => {
                    const base = ensureZoom();
                    onUpdateMarker(selectedMarker.id, {
                      zoomFocus: { ...base, ...patch },
                    });
                  };

                  return (
                    <div className="rounded-lg bg-[#090D14]/85 border border-cyan-500/30 p-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-cyan-200 inline-flex items-center gap-1.5">
                          <ZoomIn className="w-3.5 h-3.5 text-cyan-400" />
                          ซูมจุดวัด (Zoom Focus)
                        </span>
                        <button
                          type="button"
                          onClick={() => patchZoom({ enabled: !isZoomEnabled })}
                          className={`px-2.5 py-0.5 rounded text-[11px] font-semibold border cursor-pointer transition-colors ${
                            isZoomEnabled
                              ? 'bg-cyan-500/20 border-cyan-500/70 text-cyan-200'
                              : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {isZoomEnabled ? 'เปิดอยู่' : 'ปิดอยู่'}
                        </button>
                      </div>

                      {!isZoomEnabled ? (
                        <button
                          type="button"
                          onClick={() => {
                            patchZoom({ enabled: true });
                            if (onStartEditZoom) {
                              onStartEditZoom(selectedMarker.id);
                              onClose?.();
                            }
                          }}
                          className="w-full py-2 rounded-lg border border-cyan-500/50 bg-cyan-500/10 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Focus className="w-3.5 h-3.5" />
                          เปิดและกำหนดกรอบซูมบนภาพ
                        </button>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onStartEditZoom?.(selectedMarker.id);
                                onClose?.();
                              }}
                              className="py-1.5 px-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-[11px] hover:bg-cyan-400 inline-flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Focus className="w-3.5 h-3.5" />
                              ปรับกรอบซูมบนภาพ
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onTestMarkerZoom?.(selectedMarker.id);
                                onClose?.();
                              }}
                              className="py-1.5 px-2 rounded-lg border border-slate-700 bg-slate-800 text-slate-100 font-medium text-[11px] hover:bg-slate-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Play className="w-3 h-3 fill-current text-amber-400" />
                              เล่นทดสอบซูม
                            </button>
                          </div>

                          {/* Zoom magnification */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">กำลังขยายกรอบซูม</span>
                              <span className="font-mono text-cyan-300 font-semibold tabular-nums">
                                {curMag.toFixed(1)}× ({Math.round(curBoxW)}%)
                              </span>
                            </div>
                            <input
                              type="range"
                              min={1.2}
                              max={5.0}
                              step={0.1}
                              value={curMag}
                              onChange={(e) => {
                                const nextW = magnificationToBoxWidth(Number(e.target.value));
                                const half = nextW / 2;
                                patchZoom({
                                  boxWidthPct: nextW,
                                  x: Number(Math.max(half, Math.min(100 - half, z?.x ?? selectedMarker.x)).toFixed(1)),
                                  y: Number(Math.max(half, Math.min(100 - half, z?.y ?? selectedMarker.y)).toFixed(1)),
                                });
                              }}
                              className="studio-slider w-full"
                            />
                            <div className="grid grid-cols-5 gap-1">
                              {[1.5, 2.0, 2.5, 3.0, 4.0].map((mag) => (
                                <button
                                  key={mag}
                                  type="button"
                                  onClick={() => {
                                    const nextW = magnificationToBoxWidth(mag);
                                    const half = nextW / 2;
                                    patchZoom({
                                      boxWidthPct: nextW,
                                      x: Number(Math.max(half, Math.min(100 - half, z?.x ?? selectedMarker.x)).toFixed(1)),
                                      y: Number(Math.max(half, Math.min(100 - half, z?.y ?? selectedMarker.y)).toFixed(1)),
                                    });
                                  }}
                                  className={`py-1 rounded font-mono text-[10px] font-medium border cursor-pointer tabular-nums ${
                                    Math.abs(curMag - mag) < 0.12
                                      ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-200'
                                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  {mag}×
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Zoom display duration */}
                          <div className="space-y-1.5 pt-1 border-t border-slate-800/70">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">ระยะเวลาแสดงการซูม</span>
                              <span className="font-mono text-amber-300 font-semibold tabular-nums">
                                {curZoomDur.toFixed(1)} วิ / {maxVisibleDur.toFixed(1)} วิ
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.5}
                              max={maxVisibleDur}
                              step={0.1}
                              value={curZoomDur}
                              onChange={(e) => patchZoom({ duration: Number(e.target.value) })}
                              className="studio-slider w-full"
                            />
                            <div className="grid grid-cols-5 gap-1">
                              {[1, 2, 3, 5].map((sec) => (
                                <button
                                  key={sec}
                                  type="button"
                                  onClick={() =>
                                    patchZoom({ duration: Math.min(maxVisibleDur, sec) })
                                  }
                                  className={`py-1 rounded font-mono text-[10px] font-medium border cursor-pointer tabular-nums ${
                                    Math.abs(curZoomDur - sec) < 0.08
                                      ? 'bg-amber-500/20 border-amber-500/60 text-amber-200'
                                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  {sec}วิ
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => patchZoom({ duration: maxVisibleDur })}
                                className={`py-1 rounded text-[10px] font-medium border cursor-pointer whitespace-nowrap ${
                                  Math.abs(curZoomDur - maxVisibleDur) < 0.08
                                    ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-200'
                                    : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                ทั้งช่วง
                              </button>
                            </div>
                          </div>

                          {/* Transition speed + Recenter button */}
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                            <div className="flex-1 space-y-1">
                              <div className="flex items-center justify-between text-[10px] text-slate-400">
                                <span>ความนุ่มนวลเข้า/ออก</span>
                                <span className="font-mono text-slate-200 tabular-nums">
                                  {curTr.toFixed(2)}s
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.15}
                                max={1.2}
                                step={0.05}
                                value={curTr}
                                onChange={(e) =>
                                  patchZoom({ transitionSec: Number(e.target.value) })
                                }
                                className="studio-slider w-full"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const half = curBoxW / 2;
                                patchZoom({
                                  x: Number(Math.max(half, Math.min(100 - half, selectedMarker.x)).toFixed(1)),
                                  y: Number(Math.max(half, Math.min(100 - half, selectedMarker.y)).toFixed(1)),
                                  anchor: selectedMarker.tipAnchor,
                                });
                              }}
                              title="ย้ายกรอบซูมมากึ่งกลางปลายลูกศร"
                              className="px-2 py-1.5 rounded-md border border-slate-700 bg-slate-900 text-[10px] text-slate-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                            >
                              กลางลูกศร
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}

                {/* Category toggle: Electrical vs Signal */}
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#090D14] border border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMarker(selectedMarker.id, {
                        category: 'electrical',
                        measurementType: 'voltage_dc',
                        unit: 'V DC',
                      })
                    }
                    className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      selectedMarker.category === 'electrical'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    ค่าไฟฟ้า
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMarker(selectedMarker.id, {
                        category: 'signal',
                        measurementType: 'frequency',
                        unit: 'kHz',
                        waveform:
                          selectedMarker.waveform === 'none' ? 'square' : selectedMarker.waveform,
                      })
                    }
                    className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      selectedMarker.category === 'signal'
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    สัญญาณ
                  </button>
                </div>

                {/* Label */}
                <div className="space-y-1">
                  <label htmlFor="marker-label" className="text-xs text-slate-300 font-medium">
                    ชื่อจุดวัด
                  </label>
                  <input
                    id="marker-label"
                    type="text"
                    maxLength={40}
                    value={selectedMarker.label}
                    onChange={(e) =>
                      onUpdateMarker(selectedMarker.id, { label: e.target.value })
                    }
                    className="w-full rounded-lg bg-[#090D14] border border-slate-700 px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                    placeholder="เช่น แรงดันขาเข้า DC"
                  />
                </div>

                {/* Measurement Type */}
                <div className="space-y-1">
                  <label htmlFor="marker-type" className="text-xs text-slate-300 font-medium">
                    ชนิดการวัด
                  </label>
                  <select
                    id="marker-type"
                    value={selectedMarker.measurementType}
                    onChange={(e) => handleTypeChange(e.target.value as MeasurementType)}
                    className="w-full rounded-lg bg-[#090D14] border border-slate-700 px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                  >
                    {MEASUREMENT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Value + Unit */}
                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-3 space-y-1">
                    <label htmlFor="marker-value" className="text-xs text-slate-300 font-medium">
                      ค่าที่วัดได้
                    </label>
                    <input
                      id="marker-value"
                      type="text"
                      maxLength={12}
                      value={selectedMarker.value}
                      onChange={(e) =>
                        onUpdateMarker(selectedMarker.id, { value: e.target.value })
                      }
                      className="w-full rounded-lg bg-[#090D14] border border-slate-700 px-3 py-1.5 font-mono text-sm font-semibold text-white tabular-nums focus:outline-none focus:border-amber-500"
                      placeholder="12.04"
                    />
                  </div>
                  <div className="col-span-2 space-y-1">
                    <label htmlFor="marker-unit" className="text-xs text-slate-300 font-medium">
                      หน่วย
                    </label>
                    <select
                      id="marker-unit"
                      value={selectedMarker.unit}
                      onChange={(e) =>
                        onUpdateMarker(selectedMarker.id, { unit: e.target.value })
                      }
                      className="w-full rounded-lg bg-[#090D14] border border-slate-700 px-2 py-1.5 font-mono text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    >
                      {(selectedTypeMeta?.units ?? ['V', 'mA', 'kHz']).map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                      {!selectedTypeMeta?.units.includes(selectedMarker.unit) && (
                        <option value={selectedMarker.unit}>{selectedMarker.unit}</option>
                      )}
                    </select>
                  </div>
                </div>

                {/* Note */}
                <div className="space-y-1">
                  <label htmlFor="marker-note" className="text-xs text-slate-300 font-medium">
                    คำอธิบายสั้นๆ
                  </label>
                  <input
                    id="marker-note"
                    type="text"
                    maxLength={60}
                    value={selectedMarker.note}
                    onChange={(e) => onUpdateMarker(selectedMarker.id, { note: e.target.value })}
                    className="w-full rounded-lg bg-[#090D14] border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                    placeholder="เช่น วัดเทียบกับ GND"
                  />
                </div>

                {/* Waveform preview selector */}
                <div className="space-y-1">
                  <label htmlFor="marker-wave" className="text-xs text-slate-300 font-medium">
                    กราฟคลื่นสัญญาณประกอบ
                  </label>
                  <select
                    id="marker-wave"
                    value={selectedMarker.waveform}
                    onChange={(e) =>
                      onUpdateMarker(selectedMarker.id, {
                        waveform: e.target.value as WaveformType,
                      })
                    }
                    className="w-full rounded-lg bg-[#090D14] border border-slate-700 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  >
                    {WAVEFORM_OPTIONS.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Callout side + Color */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="marker-pos" className="text-xs text-slate-300 font-medium">
                      ตำแหน่งกล่องค่า
                    </label>
                    <select
                      id="marker-pos"
                      value={selectedMarker.placement}
                      onChange={(e) =>
                        onUpdateMarker(selectedMarker.id, {
                          placement: e.target.value as CalloutPlacement,
                        })
                      }
                      className="w-full rounded-lg bg-[#090D14] border border-slate-700 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    >
                      <option value="auto">อัตโนมัติ</option>
                      <option value="top">ด้านบน</option>
                      <option value="bottom">ด้านล่าง</option>
                      <option value="left">ด้านซ้าย</option>
                      <option value="right">ด้านขวา</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <span className="text-xs text-slate-300 font-medium block">สีจุดวัด</span>
                    <div className="flex items-center gap-1.5 pt-1">
                      {MARKER_COLORS.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => onUpdateMarker(selectedMarker.id, { color: c.hex })}
                          title={c.name}
                          className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                            selectedMarker.color === c.hex
                              ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#0D121C]'
                              : 'hover:scale-105'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Optional inset photo/video inside marker card */}
                <div className="pt-2 border-t border-slate-800/70 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-300 font-medium">
                      รูป/วิดีโอแทรกในจุดนี้ (ถ้ามี)
                    </span>
                    {selectedMarker.insetMedia && (
                      <button
                        type="button"
                        onClick={() => onRemoveInsetMedia(selectedMarker.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        นำออก
                      </button>
                    )}
                  </div>
                  <input
                    ref={insetInputRef}
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        onUploadInsetMedia(selectedMarker.id, file);
                      }
                      e.target.value = '';
                    }}
                  />
                  {selectedMarker.insetMedia ? (
                    <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-950 p-2.5">
                      <div className="flex items-center gap-2 text-xs">
                        <div className="w-12 h-9 rounded overflow-hidden border border-slate-700 bg-slate-900 shrink-0">
                          {selectedMarker.insetMedia.kind === 'video' ? (
                            <video
                              src={selectedMarker.insetMedia.src}
                              muted
                              playsInline
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <img
                              src={selectedMarker.insetMedia.src}
                              alt={selectedMarker.insetMedia.name}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <span className="flex-1 min-w-0 text-slate-200 truncate">
                          {selectedMarker.insetMedia.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => insetInputRef.current?.click()}
                          className="text-amber-400 hover:text-amber-300 ml-1 shrink-0 cursor-pointer"
                        >
                          เปลี่ยน
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">ขนาด</span>
                        <input
                          type="range"
                          min={MIN_INSET_SCALE}
                          max={MAX_INSET_SCALE}
                          step={0.05}
                          value={clampInsetScale(selectedMarker.insetMedia.scale)}
                          onChange={(e) =>
                            onUpdateInsetMedia(selectedMarker.id, {
                              scale: Number(e.target.value),
                            })
                          }
                          aria-label="ปรับขนาดรูปหรือวิดีโอที่ผลการวัด"
                          className="studio-slider flex-1"
                        />
                        <span className="font-mono text-[11px] font-semibold text-amber-300 w-9 text-right tabular-nums">
                          {clampInsetScale(selectedMarker.insetMedia.scale).toFixed(1)}×
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>ถ่าง/หุบ 2 นิ้วบนภาพในจอเพื่อย่อ-ขยายได้</span>
                        {((selectedMarker.insetMedia.offsetX ?? 0) !== 0 ||
                          (selectedMarker.insetMedia.offsetY ?? 0) !== 0) && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateInsetMedia(selectedMarker.id, {
                                offsetX: 0,
                                offsetY: 0,
                                scale: DEFAULT_INSET_SCALE,
                              })
                            }
                            className="text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
                          >
                            รีเซ็ต
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => insetInputRef.current?.click()}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 bg-[#090D14]/60 px-3 py-2 text-xs text-slate-300 hover:border-amber-500/60 hover:text-amber-300 transition-colors cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      แทรกรูปมิเตอร์ / คลิปขยาย
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        ) : activeTab === 'transform' ? (
          /* Media Transform Tab: Fit (contain/cover), Scale, Rotation, Pan */
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200">ปรับขนาด & หมุนภาพ/วิดีโอ</h2>
              <button
                type="button"
                onClick={onResetMediaTransform}
                className="text-[11px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer whitespace-nowrap"
              >
                รีเซ็ตทั้งหมด
              </button>
            </div>

            <p className="text-[11px] text-slate-400 bg-[#090D14]/80 border border-slate-800 rounded-md px-3 py-2 leading-relaxed">
              เลือกโหมด <span className="text-cyan-300 font-medium">พอดีกรอบ</span> เพื่อป้องกันภาพหรือวิดีโอแนวตั้ง/แนวนอนล้นขอบ ทั้งตอนพรีวิวและตอนส่งออกไฟล์วิดีโอ
            </p>

            {/* Fit mode */}
            <div className="space-y-2">
              <span className="text-xs text-slate-300 font-medium block">การจัดวางในกรอบ 16:9</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateMediaTransform({ fit: 'contain' })}
                  className={`py-2 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    mt.fit === 'contain'
                      ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-200'
                      : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Minimize className="w-3.5 h-3.5" />
                  พอดีกรอบ (ไม่ล้น)
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateMediaTransform({ fit: 'cover' })}
                  className={`py-2 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    mt.fit === 'cover'
                      ? 'bg-slate-700 border-slate-500 text-white'
                      : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Maximize className="w-3.5 h-3.5" />
                  เต็มกรอบ 16:9
                </button>
              </div>
            </div>

            {/* Scale / Zoom */}
            <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-200 font-medium">ขนาด / ซูม</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-amber-400 font-semibold tabular-nums">
                    {Math.round(mt.scale * 100)}%
                  </span>
                  {Math.abs(mt.scale - 1) > 0.01 && (
                    <button
                      type="button"
                      onClick={() => onUpdateMediaTransform({ scale: 1 })}
                      className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      100%
                    </button>
                  )}
                </div>
              </div>
              <input
                type="range"
                min={0.25}
                max={3}
                step={0.05}
                value={mt.scale}
                onChange={(e) => onUpdateMediaTransform({ scale: Number(e.target.value) })}
                className="studio-slider w-full"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {[0.5, 0.75, 1, 1.5].map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => onUpdateMediaTransform({ scale: sc })}
                    className={`py-1 rounded font-mono text-[11px] border cursor-pointer transition-colors tabular-nums ${
                      Math.abs(mt.scale - sc) < 0.02
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                        : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {Math.round(sc * 100)}%
                  </button>
                ))}
              </div>
            </div>

            {/* Rotation */}
            <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-200 font-medium">หมุนภาพ / วิดีโอ</span>
                <span className="font-mono text-cyan-300 font-semibold tabular-nums">
                  {mt.rotation}°
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateMediaTransform({ rotation: normalizeRotation(mt.rotation - 90) })
                  }
                  className="py-1.5 rounded-md bg-[#090D14] border border-slate-800 text-[11px] font-medium text-slate-200 hover:border-slate-600 inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  −90°
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateMediaTransform({ rotation: 0 })}
                  className="py-1.5 rounded-md bg-[#090D14] border border-slate-800 text-[11px] font-mono text-slate-200 hover:border-slate-600 cursor-pointer"
                >
                  0°
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateMediaTransform({ rotation: normalizeRotation(mt.rotation + 90) })
                  }
                  className="py-1.5 rounded-md bg-[#090D14] border border-slate-800 text-[11px] font-medium text-slate-200 hover:border-slate-600 inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  +90°
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateMediaTransform({ rotation: 180 })}
                  className="py-1.5 rounded-md bg-[#090D14] border border-slate-800 text-[11px] font-mono text-slate-200 hover:border-slate-600 cursor-pointer"
                >
                  180°
                </button>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={1}
                value={mt.rotation}
                onChange={(e) => onUpdateMediaTransform({ rotation: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </div>

            {/* Pan Offset X / Y */}
            <div className="pt-4 border-t border-slate-800/80 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-200 font-medium">เลื่อนตำแหน่งภาพ</span>
                {(mt.offsetX !== 0 || mt.offsetY !== 0) && (
                  <button
                    type="button"
                    onClick={() => onUpdateMediaTransform({ offsetX: 0, offsetY: 0 })}
                    className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                  >
                    จัดกึ่งกลาง
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>ซ้าย – ขวา (X)</span>
                  <span className="font-mono text-slate-200 tabular-nums">{mt.offsetX}%</span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={1}
                  value={mt.offsetX}
                  onChange={(e) => onUpdateMediaTransform({ offsetX: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>ขึ้น – ลง (Y)</span>
                  <span className="font-mono text-slate-200 tabular-nums">{mt.offsetY}%</span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={1}
                  value={mt.offsetY}
                  onChange={(e) => onUpdateMediaTransform({ offsetY: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </div>
            </div>
          </div>
        ) : (
          /* Settings Tab: Duration (3-180s), Trim Start, Tick Sound, Overlay */
          <div className="space-y-6">
            {/* Project Titles */}
            <div className="space-y-3">
              <h2 className="text-xs font-semibold text-slate-300">ชื่อสื่อการสอน</h2>
              <div className="space-y-2">
                <input
                  type="text"
                  maxLength={50}
                  value={project.title}
                  onChange={(e) => onUpdateProject({ title: e.target.value })}
                  placeholder="ชื่อบทเรียน"
                  className="w-full rounded-lg bg-[#090D14] border border-slate-700 px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                />
                <input
                  type="text"
                  maxLength={80}
                  value={project.subtitle}
                  onChange={(e) => onUpdateProject({ subtitle: e.target.value })}
                  placeholder="คำอธิบายสั้นๆ ใต้หัวข้อ"
                  className="w-full rounded-lg bg-[#090D14] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-amber-500"
                />
              </div>
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer pt-1">
                <span>แสดงหัวข้อบนวิดีโอ</span>
                <input
                  type="checkbox"
                  checked={project.showTitleOverlay}
                  onChange={(e) => onUpdateProject({ showTitleOverlay: e.target.checked })}
                  className="accent-amber-500 w-4 h-4 rounded cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>แสดงแถบเวลาด้านล่าง</span>
                <input
                  type="checkbox"
                  checked={project.showTimelineBar}
                  onChange={(e) => onUpdateProject({ showTimelineBar: e.target.checked })}
                  className="accent-amber-500 w-4 h-4 rounded cursor-pointer"
                />
              </label>
            </div>

            {/* Video Duration (3-180s customizable) */}
            <div className="pt-4 border-t border-slate-800/80 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5 text-rose-400" />
                  ความยาวคลิป (3–180 วินาที)
                </h2>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onChangeDuration(project.duration - 1)}
                    disabled={project.duration <= MIN_DURATION}
                    aria-label="ลดความยาวคลิป"
                    className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="number"
                    min={MIN_DURATION}
                    max={MAX_DURATION}
                    step={1}
                    value={project.duration}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) onChangeDuration(val);
                    }}
                    aria-label="ความยาวคลิปเป็นวินาที"
                    className="w-14 h-6 rounded bg-[#0B0F17] border border-slate-700 text-center font-mono text-xs font-bold text-amber-400 focus:outline-none focus:border-amber-500 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => onChangeDuration(project.duration + 1)}
                    disabled={project.duration >= MAX_DURATION}
                    aria-label="เพิ่มความยาวคลิป"
                    className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1">
                {DURATION_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChangeDuration(preset)}
                    className={`py-1.5 rounded-md font-mono text-[11px] font-semibold border transition-colors cursor-pointer tabular-nums ${
                      project.duration === preset
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-[#090D14] text-slate-300 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    {preset}วิ
                  </button>
                ))}
              </div>

              <input
                type="range"
                min={MIN_DURATION}
                max={MAX_DURATION}
                step={1}
                value={project.duration}
                onChange={(e) => onChangeDuration(Number(e.target.value))}
                className="studio-slider w-full"
              />
              <p className="text-[11px] text-slate-400 leading-relaxed">
                ปรับความยาวคลิปได้เองตั้งแต่ 3 ถึง 180 วินาที หากวิดีโอต้นฉบับหรือจุดมาร์กเกินความยาวที่ตั้งไว้ ระบบจะตัดส่วนเกินออกอัตโนมัติ
              </p>

              {/* Trim start offset when source video > selected duration */}
              {hasLongVideo && (
                <div className="rounded-lg bg-rose-950/25 border border-rose-500/30 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-rose-200 font-medium">จุดเริ่มตัดคลิปต้นฉบับ</span>
                    <span className="font-mono text-rose-300 tabular-nums">
                      {project.trimStart.toFixed(1)}s – {(project.trimStart + project.duration).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={maxTrimStart}
                    step={0.5}
                    value={Math.min(project.trimStart, maxTrimStart)}
                    onChange={(e) => onUpdateProject({ trimStart: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                  <p className="text-[11px] text-rose-300/85">
                    ต้นฉบับยาว {project.media.sourceDuration!.toFixed(1)} วินาที (ตัดทิ้ง{' '}
                    {(project.media.sourceDuration! - project.duration).toFixed(1)} วินาที)
                  </p>
                </div>
              )}
            </div>

            {/* Tick Audio SFX Settings */}
            <div className="pt-4 border-t border-slate-800/80 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                  เสียงเอฟเฟกต์ “ติ๊ก”
                </h2>
                <input
                  type="checkbox"
                  checked={project.tickEnabled}
                  onChange={(e) => onUpdateProject({ tickEnabled: e.target.checked })}
                  className="accent-amber-500 w-4 h-4 rounded cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                {TICK_PROFILE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onUpdateProject({ tickProfile: opt.id });
                      onTestTick(opt.id);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      project.tickProfile === opt.id
                        ? 'bg-amber-500/12 border-amber-500/60 text-amber-100'
                        : 'bg-[#090D14] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-medium">{opt.label}</p>
                      <p className="text-[11px] text-slate-400">{opt.desc}</p>
                    </div>
                    <span className="text-[11px] font-medium text-amber-400 shrink-0 ml-2">
                      ฟัง
                    </span>
                  </button>
                ))}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>ความดังเสียงติ๊ก</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {Math.round(project.tickVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={project.tickVolume}
                  onChange={(e) => onUpdateProject({ tickVolume: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </div>

              <div className="pt-3 border-t border-slate-800/70 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>ความดังเสียงคลิปวิดีโอ</span>
                  <span className="font-mono tabular-nums text-cyan-300">
                    {project.videoMuted ? 0 : Math.round((project.videoVolume ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={project.videoMuted ? 0 : (project.videoVolume ?? 1)}
                  onChange={(e) => {
                    const vol = Number(e.target.value);
                    onUpdateProject({ videoVolume: vol, videoMuted: vol === 0 });
                  }}
                  className="studio-slider w-full"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
