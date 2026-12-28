export type MediaKind = 'image' | 'video';

export type MeasurementCategory = 'electrical' | 'signal';

export type MeasurementType =
  | 'voltage_dc'
  | 'voltage_ac'
  | 'current'
  | 'resistance'
  | 'power'
  | 'frequency'
  | 'duty_cycle'
  | 'ripple'
  | 'custom';

export type WaveformType = 'none' | 'dc' | 'sine' | 'square' | 'pwm' | 'triangle' | 'ripple';

export type CalloutPlacement = 'auto' | 'top' | 'bottom' | 'left' | 'right';

export type DisplayMode = 'cumulative' | 'spotlight';

export type CalloutStyle = 'circle' | 'card';

export type StageLayoutMode = 'split' | 'single';

export type TickProfile = 'classic' | 'beep' | 'mechanical';

export type BgmTrackId = 'none' | 'tech' | 'calm' | 'upbeat' | 'custom';

export const BGM_TRACK_OPTIONS: Array<{
  id: Exclude<BgmTrackId, 'custom'>;
  label: string;
}> = [
  { id: 'none', label: 'ปิดเพลง' },
  { id: 'tech', label: 'เทคทันสมัย' },
  { id: 'calm', label: 'นุ่มนวล' },
  { id: 'upbeat', label: 'สดใส' },
];

export type MarkerPointerStyle = 'arrow' | 'triangle' | 'crosshair' | 'pin' | 'dot';

export const MARKER_STYLE_OPTIONS: Array<{ id: MarkerPointerStyle; label: string }> = [
  { id: 'arrow', label: 'ลูกศร' },
  { id: 'triangle', label: 'หัวสามเหลี่ยม' },
  { id: 'crosshair', label: 'เป้าเล็ง' },
  { id: 'pin', label: 'หมุดเข็ม' },
  { id: 'dot', label: 'จุดเล็ก' },
];

export const DEFAULT_MARKER_STYLE: MarkerPointerStyle = 'arrow';
export const DEFAULT_MARKER_SIZE = 0.85; // 0.4..2.0
export const DEFAULT_CALLOUT_SCALE = 0.9; // 0.45..1.5

export type MediaFitMode = 'contain' | 'cover';

export interface MediaTransform {
  fit: MediaFitMode; // 'contain' keeps entire media visible without overflow
  scale: number; // 0.25..3.0 zoom multiplier
  rotation: number; // -180..180 degrees
  offsetX: number; // -50..50 % horizontal pan
  offsetY: number; // -50..50 % vertical pan
}

export const DEFAULT_MEDIA_TRANSFORM: MediaTransform = {
  fit: 'contain',
  scale: 1,
  rotation: 0,
  offsetX: 0,
  offsetY: 0,
};

export interface MediaAsset {
  kind: MediaKind;
  src: string;
  name: string;
  sourceDuration?: number; // Seconds (for video)
  isSample?: boolean;
}

export const DEFAULT_INSET_SCALE = 1;
export const MIN_INSET_SCALE = 0.4;
export const MAX_INSET_SCALE = 3.5;

export interface InsetMedia {
  kind: MediaKind;
  src: string;
  name: string;
  /** Independent display scale multiplier (0.4..3.5, pinch-to-zoom supported) */
  scale?: number;
  /** Optional relative offset from the default position near the readout (logical px) */
  offsetX?: number;
  /** Optional relative offset from the default position near the readout (logical px) */
  offsetY?: number;
  /** Natural width/height ratio so inserted photos/videos keep their true proportions */
  aspect?: number;
}

export function clampInsetScale(scale?: number): number {
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return DEFAULT_INSET_SCALE;
  return Number(Math.max(MIN_INSET_SCALE, Math.min(MAX_INSET_SCALE, scale)).toFixed(2));
}

export function computeInsetBoxSize(
  aspect?: number,
  scale = DEFAULT_INSET_SCALE,
  baseWidth = 112
): { width: number; height: number } {
  const safeAspect =
    typeof aspect === 'number' && Number.isFinite(aspect) && aspect > 0.2
      ? Math.max(0.5, Math.min(2.4, aspect))
      : 16 / 9;
  const sc = clampInsetScale(scale);
  const w = baseWidth * sc;
  return { width: w, height: w / safeAspect };
}

export interface MarkerZoomFocus {
  enabled: boolean;
  /** Center X of the 16:9 zoom crop box in stage % (0..100) */
  x: number;
  /** Center Y of the 16:9 zoom crop box in stage % (0..100) */
  y: number;
  /** Optional media-local normalized center anchor so the zoom frame stays locked to the image */
  anchor?: { u: number; v: number };
  /** Width (and height in %) of the 16:9 zoom crop box (20..85). Lower = stronger zoom (100 / boxWidthPct) */
  boxWidthPct: number;
  /** Total duration in seconds for the zoom shot starting at marker.appearTime (0.5..displayDuration) */
  duration: number;
  /** Ease-in / ease-out transition seconds (0.15..1.5, default 0.45) */
  transitionSec?: number;
}

export const DEFAULT_ZOOM_BOX_WIDTH = 44; // ~2.27x zoom
export const MIN_ZOOM_BOX_WIDTH = 20; // 5.0x max zoom
export const MAX_ZOOM_BOX_WIDTH = 85; // ~1.18x gentle zoom
export const DEFAULT_ZOOM_TRANSITION = 0.45;

export interface MarkerPoint {
  id: string;
  label: string;
  category: MeasurementCategory;
  measurementType: MeasurementType;
  value: string;
  unit: string;
  note: string;
  appearTime: number; // Seconds start (0 to duration)
  displayDuration: number; // Seconds visible window length (0.5 to duration)
  x: number; // Arrow tip target X percentage (0..100)
  y: number; // Arrow tip target Y percentage (0..100)
  labelX: number; // Freely movable measurement readout X percentage (0..100)
  labelY: number; // Freely movable measurement readout Y percentage (0..100)
  lockedToMedia?: boolean; // Keep pinned to exact image pixel across zoom/resize/rotate
  tipAnchor?: { u: number; v: number }; // Media-local normalized tip coordinate
  labelAnchor?: { u: number; v: number }; // Media-local normalized readout coordinate
  color: string;
  markerStyle?: MarkerPointerStyle; // Pointer shape at (x, y)
  markerSize?: number; // Pointer scale (0.4..2.0)
  calloutScale?: number; // Readout circle/card scale (0.45..1.5)
  waveform: WaveformType;
  placement: CalloutPlacement;
  insetMedia?: InsetMedia | null;
  zoomFocus?: MarkerZoomFocus | null;
}

export interface TextBoxAnnotation {
  id: string;
  text: string;
  /** Center X in canonical stage % (0..100) */
  x: number;
  /** Center Y in canonical stage % (0..100) */
  y: number;
  color: string;
  bgColor?: string; // hex color or 'transparent'
  bgOpacity?: number; // 0..1
  fontSize: number; // 12..48 logical px
  bold?: boolean;
  border?: boolean;
  appearTime: number;
  displayDuration: number;
}

export interface DashedLinePoint {
  /** Canonical stage X % (0..100) */
  x: number;
  /** Canonical stage Y % (0..100) */
  y: number;
  /** Normalized media-local anchor so the point stays locked to the image when moved/zoomed/rotated */
  anchor?: { u: number; v: number };
}

export interface DashedLineAnnotation {
  id: string;
  /** Legacy start X in canonical stage % (0..100), kept synced with first point */
  x1: number;
  /** Legacy start Y in canonical stage % (0..100), kept synced with first point */
  y1: number;
  /** Legacy end X in canonical stage % (0..100), kept synced with last point */
  x2: number;
  /** Legacy end Y in canonical stage % (0..100), kept synced with last point */
  y2: number;
  /** Ordered list of 2+ points for multi-point dashed polyline */
  points?: DashedLinePoint[];
  /** When true (default), points stay anchored to the base image when image moves/zooms/rotates */
  lockedToMedia?: boolean;
  color: string;
  strokeWidth: number; // 1.5..10 logical px
  dashLength: number; // 4..28 logical px
  gapLength: number; // 2..22 logical px
  arrowEnd?: boolean;
  appearTime: number;
  displayDuration: number;
}

export function getDashedLinePoints(line: DashedLineAnnotation): DashedLinePoint[] {
  if (Array.isArray(line.points) && line.points.length >= 2) {
    return line.points.filter(
      (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)
    );
  }
  return [
    { x: Number.isFinite(line.x1) ? line.x1 : 30, y: Number.isFinite(line.y1) ? line.y1 : 50 },
    { x: Number.isFinite(line.x2) ? line.x2 : 70, y: Number.isFinite(line.y2) ? line.y2 : 50 },
  ];
}

export function buildDashedLinePatchFromPoints(
  points: DashedLinePoint[]
): Pick<DashedLineAnnotation, 'points' | 'x1' | 'y1' | 'x2' | 'y2'> {
  const first = points[0] ?? { x: 30, y: 50 };
  const last = points[points.length - 1] ?? first;
  return {
    points,
    x1: first.x,
    y1: first.y,
    x2: last.x,
    y2: last.y,
  };
}

export interface StudioProject {
  title: string;
  subtitle: string;
  duration: number; // Customizable 3..180 seconds
  trimStart: number; // Seconds offset when source video > duration
  displayMode: DisplayMode;
  calloutStyle: CalloutStyle;
  tickEnabled: boolean;
  tickProfile: TickProfile;
  tickVolume: number; // 0..1
  bgmTrack?: BgmTrackId;
  bgmCustomSrc?: string | null;
  bgmCustomName?: string | null;
  bgmVolume?: number; // 0..1
  bgmMuted?: boolean;
  videoVolume: number; // 0..1
  videoMuted: boolean;
  showTitleOverlay: boolean;
  showTimelineBar: boolean;
  maxMarkers: number; // Configurable 1..20 markers
  logo?: { src: string; name: string } | null; // Optional bottom-right logo image (data URL)
  showLogo?: boolean;
  stageLayout?: StageLayoutMode; // 'split' = Left overview + Right zoom view (default), 'single' = classic single canvas
  overviewSplitPct?: number; // Bottom overview panel height % in split mode (10..65, default 13)
  rightViewRotation?: number; // Independent rotation degrees (-180..180) for the right zoom viewport
  splitViewBox?: { x: number; y: number; boxWidthPct: number }; // Active right zoom viewport box even when 0 markers exist
  media: MediaAsset;
  mediaTransform: MediaTransform;
  markers: MarkerPoint[];
  textBoxes?: TextBoxAnnotation[];
  dashedLines?: DashedLineAnnotation[];
}

export const MIN_MARKERS = 1;
export const DEFAULT_MAX_MARKERS = 5;
export const MAX_MARKERS_LIMIT = 20;
export const MAX_MARKERS = DEFAULT_MAX_MARKERS;
export const MAX_MARKERS_PRESETS = [3, 5, 8, 10, 15, 20] as const;
export const MIN_DURATION = 3;
export const MAX_DURATION = 180;
export const DURATION_PRESETS = [10, 15, 20, 30, 60] as const;

export const MARKER_COLORS = [
  { hex: '#F59E0B', name: 'อำพัน (แรงดัน)' },
  { hex: '#06B6D4', name: 'ฟ้า (สัญญาณ)' },
  { hex: '#10B981', name: 'เขียว (ปกติ)' },
  { hex: '#F43F5E', name: 'แดง (กระแส/เตือน)' },
  { hex: '#818CF8', name: 'คราม (ความถี่)' },
  { hex: '#EC4899', name: 'ชมพู (อินพุต)' },
  { hex: '#84CC16', name: 'มะนาว (เอาต์พุต)' },
  { hex: '#F97316', name: 'ส้ม (กำลังไฟ)' },
  { hex: '#14B8A6', name: 'เขียวน้ำทะเล (กราวด์)' },
  { hex: '#A855F7', name: 'ม่วง (นาฬิกา/PWM)' },
] as const;

export const MEASUREMENT_TYPE_OPTIONS: Array<{
  id: MeasurementType;
  label: string;
  category: MeasurementCategory;
  defaultUnit: string;
  units: string[];
  defaultWaveform: WaveformType;
}> = [
  {
    id: 'voltage_dc',
    label: 'แรงดันไฟตรง (DC)',
    category: 'electrical',
    defaultUnit: 'V DC',
    units: ['V DC', 'mV DC', 'kV'],
    defaultWaveform: 'dc',
  },
  {
    id: 'voltage_ac',
    label: 'แรงดันไฟสลับ (AC)',
    category: 'electrical',
    defaultUnit: 'V AC',
    units: ['V AC', 'mV AC', 'Vrms'],
    defaultWaveform: 'sine',
  },
  {
    id: 'current',
    label: 'กระแสไฟฟ้า (I)',
    category: 'electrical',
    defaultUnit: 'mA',
    units: ['mA', 'A', 'µA'],
    defaultWaveform: 'none',
  },
  {
    id: 'resistance',
    label: 'ความต้านทาน (R)',
    category: 'electrical',
    defaultUnit: 'kΩ',
    units: ['Ω', 'kΩ', 'MΩ'],
    defaultWaveform: 'none',
  },
  {
    id: 'power',
    label: 'กำลังไฟฟ้า (P)',
    category: 'electrical',
    defaultUnit: 'W',
    units: ['mW', 'W', 'kW'],
    defaultWaveform: 'none',
  },
  {
    id: 'frequency',
    label: 'ความถี่สัญญาณ (f)',
    category: 'signal',
    defaultUnit: 'kHz',
    units: ['Hz', 'kHz', 'MHz'],
    defaultWaveform: 'square',
  },
  {
    id: 'duty_cycle',
    label: 'สัญญาณ PWM / Duty',
    category: 'signal',
    defaultUnit: '% Duty',
    units: ['% Duty', '%', 'ms'],
    defaultWaveform: 'pwm',
  },
  {
    id: 'ripple',
    label: 'สัญญาณรบกวน / Ripple',
    category: 'signal',
    defaultUnit: 'mVpp',
    units: ['mVpp', 'Vpp', 'dBm'],
    defaultWaveform: 'ripple',
  },
  {
    id: 'custom',
    label: 'กำหนดค่าเอง',
    category: 'electrical',
    defaultUnit: 'V',
    units: ['V', 'A', 'mA', 'Ω', 'Hz', 'kHz', '°C', 'dB'],
    defaultWaveform: 'none',
  },
];

export const WAVEFORM_OPTIONS: Array<{ id: WaveformType; label: string }> = [
  { id: 'none', label: 'ไม่แสดงคลื่น' },
  { id: 'dc', label: 'DC เส้นตรง' },
  { id: 'sine', label: 'Sine คลื่นไซน์' },
  { id: 'square', label: 'Square สัญญาณดิจิทัล' },
  { id: 'pwm', label: 'PWM พัลส์' },
  { id: 'triangle', label: 'Triangle สามเหลี่ยม' },
  { id: 'ripple', label: 'Ripple ริปเปิล' },
];

export const TICK_PROFILE_OPTIONS: Array<{
  id: TickProfile;
  label: string;
  desc: string;
}> = [
  { id: 'classic', label: 'ติ๊กมิเตอร์', desc: 'เสียงสั้นคมแบบนาฬิกา/มิเตอร์' },
  { id: 'beep', label: 'ติ๊ดดิจิทัล', desc: 'โทนสั้นใสคล้ายโพรบวัดค่า' },
  { id: 'mechanical', label: 'คลิกรีเลย์', desc: 'เสียงกดสวิตช์กลไกชัดเจน' },
];

export const SAMPLE_SCENES: Array<{
  id: string;
  name: string;
  subtitle: string;
  media: MediaAsset;
  markers: MarkerPoint[];
}> = [
  {
    id: 'pcb-7805',
    name: 'บอร์ดภาคจ่ายไฟ 7805',
    subtitle: 'คลิกปักจุดวัดและพิมพ์ตัวเลขผลวัดบนภาพได้เลย',
    media: {
      kind: 'image',
      src: '/src/assets/images/demo_pcb_bench_1797903865582.jpg',
      name: 'demo_pcb_7805.jpg',
      isSample: true,
    },
    markers: [],
  },
  {
    id: 'arduino-breadboard',
    name: 'วงจรไมโครคอนโทรลเลอร์',
    subtitle: 'คลิกปักจุดวัดและพิมพ์ตัวเลขผลวัดบนภาพได้เลย',
    media: {
      kind: 'image',
      src: '/src/assets/images/demo_arduino_lab_1797903865732.jpg',
      name: 'demo_arduino_breadboard.jpg',
      isSample: true,
    },
    markers: [],
  },
];

export function createStarterMarker(): MarkerPoint {
  const x = 50;
  const y = 50;
  const { labelX, labelY } = computeInitialLabelPos(x, y);
  return {
    id: `m-starter-${Date.now()}`,
    label: 'จุดวัดที่ 1',
    category: 'electrical',
    measurementType: 'voltage_dc',
    value: '5.0',
    unit: 'V DC',
    note: '',
    appearTime: 1.0,
    displayDuration: 4.0,
    x,
    y,
    labelX,
    labelY,
    lockedToMedia: true,
    tipAnchor: { u: (x - 50) / 100, v: (y - 50) / 100 },
    labelAnchor: { u: (labelX - 50) / 100, v: (labelY - 50) / 100 },
    color: MARKER_COLORS[0].hex,
    markerStyle: DEFAULT_MARKER_STYLE,
    markerSize: DEFAULT_MARKER_SIZE,
    calloutScale: DEFAULT_CALLOUT_SCALE,
    waveform: 'none',
    placement: 'auto',
  };
}

export function createDefaultProject(): StudioProject {
  const sample = SAMPLE_SCENES[0];
  return {
    title: 'โปรเจกต์ใหม่',
    subtitle: '',
    duration: 20,
    trimStart: 0,
    displayMode: 'cumulative',
    calloutStyle: 'circle',
    tickEnabled: true,
    tickProfile: 'classic',
    tickVolume: 0.85,
    bgmTrack: 'none',
    bgmCustomSrc: null,
    bgmCustomName: null,
    bgmVolume: 0.28,
    bgmMuted: false,
    videoVolume: 1,
    videoMuted: false,
    showTitleOverlay: true,
    showTimelineBar: true,
    maxMarkers: DEFAULT_MAX_MARKERS,
    logo: null,
    showLogo: true,
    stageLayout: 'split',
    overviewSplitPct: 13,
    rightViewRotation: 0,
    splitViewBox: { x: 50, y: 50, boxWidthPct: 60 },
    media: { ...sample.media },
    mediaTransform: { ...DEFAULT_MEDIA_TRANSFORM },
    markers: [],
    textBoxes: [],
    dashedLines: [],
  };
}

export function sortMarkersByTime(markers: MarkerPoint[]): MarkerPoint[] {
  return [...markers].sort((a, b) => a.appearTime - b.appearTime);
}

export function formatSeconds(sec: number): string {
  const clamped = Math.max(0, sec);
  return `${clamped.toFixed(1)}s`;
}

export function formatTimecode(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = clamped - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export function clampDuration(val: number): number {
  if (!Number.isFinite(val)) return MIN_DURATION;
  return Math.max(MIN_DURATION, Math.min(MAX_DURATION, Math.round(val)));
}

export function clampMaxMarkers(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_MAX_MARKERS;
  return Math.max(MIN_MARKERS, Math.min(MAX_MARKERS_LIMIT, Math.round(val)));
}

export function getMarkerEndTime(marker: MarkerPoint, projectDuration: number): number {
  const dur = Math.max(0.5, marker.displayDuration ?? 3.5);
  return Math.min(projectDuration, Number((marker.appearTime + dur).toFixed(1)));
}

export function isMarkerVisibleAt(
  marker: MarkerPoint,
  currentTime: number,
  projectDuration: number
): boolean {
  if (marker.appearTime > projectDuration) return false;
  const end = getMarkerEndTime(marker, projectDuration);
  return currentTime >= marker.appearTime && currentTime < end;
}

/**
 * Brief lead-in duration (seconds) where the marker pin is highlighted on the original/reference
 * image first before the marker pointer and measurement readout appear on the top view.
 */
export function getMarkerLeadInSec(marker: MarkerPoint, projectDuration: number): number {
  const visDur = Math.max(0.5, getMarkerEndTime(marker, projectDuration) - marker.appearTime);
  return Number(Math.min(0.5, visDur * 0.25).toFixed(2));
}

export function isMarkerTopVisibleAt(
  marker: MarkerPoint,
  currentTime: number,
  projectDuration: number
): boolean {
  if (!isMarkerVisibleAt(marker, currentTime, projectDuration)) return false;
  return currentTime >= marker.appearTime + getMarkerLeadInSec(marker, projectDuration);
}

export function computeInitialLabelPos(x: number, y: number): { labelX: number; labelY: number } {
  // Offset circle cleanly away from the arrow tip toward open space
  const dx = x > 55 ? -14 : 14;
  const dy = y > 35 ? -16 : 16;
  return {
    labelX: Number(Math.max(8, Math.min(92, x + dx)).toFixed(1)),
    labelY: Number(Math.max(14, Math.min(86, y + dy)).toFixed(1)),
  };
}

export function createDefaultZoomFocus(
  x: number,
  y: number,
  displayDuration: number,
  anchor?: { u: number; v: number }
): MarkerZoomFocus {
  const half = DEFAULT_ZOOM_BOX_WIDTH / 2;
  const cx = Number(Math.max(half, Math.min(100 - half, x)).toFixed(1));
  const cy = Number(Math.max(half, Math.min(100 - half, y)).toFixed(1));
  const dur = Number(Math.max(0.5, Math.min(displayDuration, Math.min(3.0, displayDuration))).toFixed(1));
  return {
    enabled: true,
    x: cx,
    y: cy,
    anchor,
    boxWidthPct: DEFAULT_ZOOM_BOX_WIDTH,
    duration: dur,
    transitionSec: DEFAULT_ZOOM_TRANSITION,
  };
}

export const ANNOTATION_COLORS = [
  '#F59E0B', // amber
  '#06B6D4', // cyan
  '#10B981', // emerald
  '#F43F5E', // rose
  '#FFFFFF', // white
  '#FDE047', // yellow
  '#A855F7', // purple
  '#F97316', // orange
] as const;

export function isAnnotationVisibleAt(
  appearTime: number,
  displayDuration: number,
  currentTime: number,
  projectDuration: number
): boolean {
  if (appearTime > projectDuration) return false;
  const dur = Math.max(0.5, displayDuration ?? 4);
  const end = Math.min(projectDuration, Number((appearTime + dur).toFixed(1)));
  return currentTime >= appearTime && currentTime < end;
}

/**
 * Compute where a ray from a box center (cx, cy) toward (tx, ty) exits the axis-aligned rectangle.
 */
export function getRectEdgePoint(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  tx: number,
  ty: number
): { x: number; y: number } {
  const dx = tx - cx;
  const dy = ty - cy;
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return { x: cx, y: cy };
  const scaleX = Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity;
  const scaleY = Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity;
  const t = Math.min(scaleX, scaleY, 1);
  return { x: cx + dx * t, y: cy + dy * t };
}

export function hexToRgba(hex: string | undefined, alpha = 1): string {
  if (!hex || hex === 'transparent') return 'transparent';
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
    }
  }
  return hex;
}

