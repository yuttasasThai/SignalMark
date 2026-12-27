import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Clock,
  Crosshair,
  Film,
  Filter,
  ImagePlus,
  Lock,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Timer,
  Trash2,
  Unlock,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  InsetMedia,
  MarkerPointerStyle,
  MarkerPoint,
  MarkerZoomFocus,
  MediaTransform,
  StudioProject,
} from '../types';
import {
  DEFAULT_CALLOUT_SCALE,
  DEFAULT_INSET_SCALE,
  DEFAULT_MARKER_SIZE,
  DEFAULT_MARKER_STYLE,
  DEFAULT_MAX_MARKERS,
  DEFAULT_MEDIA_TRANSFORM,
  DEFAULT_ZOOM_BOX_WIDTH,
  MAX_INSET_SCALE,
  MAX_MARKERS_LIMIT,
  MIN_INSET_SCALE,
  MIN_MARKERS,
  clampInsetScale,
  clampMaxMarkers,
  createDefaultZoomFocus,
  formatTimecode,
  getMarkerEndTime,
  getMarkerLeadInSec,
  isMarkerTopVisibleAt,
  isMarkerVisibleAt,
  sortMarkersByTime,
} from '../types';
import { getEffectiveMarkerCoords, stagePctToMediaAnchor } from '../utils/mediaCoords';
import {
  SVG_H,
  SVG_W,
  computeArrowPolygonPoints,
  getEndPad,
  getShaftSegment,
} from '../utils/pointerGeometry';
import {
  buildLockedZoomCamera,
  clampReadoutToViewport,
  clampRightBoxWidth,
  clampSplitPct,
  computeZoomCameraState,
  getEffectiveZoomBox,
  normalizeDegrees,
  projectPointToCamera,
  rotateViewportPoint,
  unprojectPointFromCamera,
  unrotateViewportPoint,
} from '../utils/zoomCamera';
import { WaveformMini } from './WaveformMini';
import { InsetMediaFrame } from './InsetMediaFrame';

interface SplitStageProps {
  project: StudioProject;
  currentTime: number;
  isPlaying: boolean;
  isPlacementMode: boolean;
  selectedMarkerId: string | null;
  editingMarkerId: string | null;
  isMenuOpen: boolean;
  isTimelineOpen: boolean;
  defaultNewMarkerDuration: number;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onToggleMenu: () => void;
  onOpenMenu: () => void;
  onToggleTimeline: () => void;
  onChangeDefaultMarkerDuration: (sec: number) => void;
  onChangeMaxMarkers: (maxMarkers: number) => void;
  onChangeDuration: (newDuration: number) => void;
  onChangeOverviewSplitPct: (pct: number) => void;
  onAddMarkerImmediate: () => void;
  onMediaAspectChange: (aspect: number) => void;
  onTogglePlay: () => void;
  onRestart: () => void;
  onTogglePlacementMode: () => void;
  onAddMarkerAt: (x: number, y: number) => void;
  onSelectMarker: (id: string) => void;
  onStartEditMarker: (id: string) => void;
  onEndEditMarker: () => void;
  onUpdateMarkerValue: (id: string, value: string) => void;
  onUpdateMarkerUnit: (id: string, unit: string) => void;
  onUpdateMarkerAppearTime: (id: string, appearTime: number) => void;
  onUpdateMarkerDisplayDuration: (id: string, displayDuration: number) => void;
  onUpdateMarkerZoom: (id: string, patch: Partial<MarkerZoomFocus>) => void;
  onMoveMarkerPart: (id: string, part: 'tip' | 'label', x: number, y: number) => void;
  onToggleMarkerLock: (id: string) => void;
  onDeleteMarker: (id: string) => void;
  onUpdateMediaTransform: (patch: Partial<MediaTransform>) => void;
  onResetMediaTransform: () => void;
  onUploadMedia: (file: File) => void;
  onVideoMetadataLoaded: (duration: number) => void;
  onOpenPreview: () => void;
  onTriggerUpload: () => void;
  onTestMarkerZoom: (id: string) => void;
  onUpdateRightView: (patch: {
    rightViewRotation?: number;
    splitViewBox?: { x: number; y: number; boxWidthPct: number };
  }) => void;
  onUploadInsetMedia: (markerId: string, file: File) => void;
  onUpdateInsetMedia: (markerId: string, patch: Partial<InsetMedia>) => void;
  onRemoveInsetMedia: (markerId: string) => void;
}

function normalizeRot(deg: number): number {
  let r = deg;
  while (r > 180) r -= 360;
  while (r < -180) r += 360;
  return Math.round(r);
}

/** Exact scale factor so a rotated image/video fits 100% visible inside a 16:9 frame. */
function computeFitAllScale(rotDeg: number, imgAspect: number, stageAspect = 16 / 9): number {
  const a = Number.isFinite(imgAspect) && imgAspect > 0.05 ? imgAspect : stageAspect;
  const fw = a >= stageAspect ? stageAspect : a;
  const fh = a >= stageAspect ? stageAspect / a : 1;
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const bw = fw * c + fh * s;
  const bh = fw * s + fh * c;
  if (bw <= 0 || bh <= 0) return 1;
  return Number(Math.max(0.25, Math.min(2.5, Math.min(stageAspect / bw, 1 / bh))).toFixed(2));
}

export function SplitStage({
  project,
  currentTime,
  isPlaying,
  isPlacementMode,
  selectedMarkerId,
  editingMarkerId,
  isMenuOpen,
  isTimelineOpen,
  defaultNewMarkerDuration,
  videoRef,
  onToggleMenu,
  onOpenMenu,
  onToggleTimeline,
  onChangeDefaultMarkerDuration,
  onChangeMaxMarkers,
  onChangeDuration,
  onChangeOverviewSplitPct,
  onAddMarkerImmediate,
  onMediaAspectChange,
  onTogglePlay,
  onRestart,
  onTogglePlacementMode,
  onAddMarkerAt,
  onSelectMarker,
  onStartEditMarker,
  onEndEditMarker,
  onUpdateMarkerValue,
  onUpdateMarkerUnit,
  onUpdateMarkerAppearTime,
  onUpdateMarkerDisplayDuration,
  onUpdateMarkerZoom,
  onMoveMarkerPart,
  onToggleMarkerLock,
  onDeleteMarker,
  onUpdateMediaTransform,
  onUploadMedia,
  onVideoMetadataLoaded,
  onOpenPreview,
  onTriggerUpload,
  onTestMarkerZoom,
  onUpdateRightView,
  onUploadInsetMedia,
  onUpdateInsetMedia,
  onRemoveInsetMedia,
}: SplitStageProps) {
  const overviewStageRef = useRef<HTMLDivElement>(null);
  const zoomStageRef = useRef<HTMLDivElement>(null);
  const canonicalZoomRef = useRef<HTMLDivElement>(null);
  const zoomVideoRef = useRef<HTMLVideoElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const insetUploadInputRef = useRef<HTMLInputElement>(null);
  const insetUploadTargetIdRef = useRef<string | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const overviewDragCleanupRef = useRef<(() => void) | null>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);

  const [mediaAspect, setMediaAspect] = useState<number>(16 / 9);
  const [zoomContainerSize, setZoomContainerSize] = useState<{ w: number; h: number }>({
    w: 16,
    h: 9,
  });
  const [imgError, setImgError] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [draggingTarget, setDraggingTarget] = useState<{
    id: string;
    part: 'tip' | 'label';
  } | null>(null);
  const [isDraggingBox, setIsDraggingBox] = useState(false);
  const [isPanningRight, setIsPanningRight] = useState(false);
  const [timingPopupMarkerId, setTimingPopupMarkerId] = useState<string | null>(null);
  const [filteredMarkerId, setFilteredMarkerId] = useState<string | null>(null);
  const [popupEditPart, setPopupEditPart] = useState<'tip' | 'label'>('tip');
  const [popupNudgeStep, setPopupNudgeStep] = useState<number>(1.0);

  const onMoveMarkerPartRef = useRef(onMoveMarkerPart);
  const onSelectMarkerRef = useRef(onSelectMarker);
  const onEndEditMarkerRef = useRef(onEndEditMarker);
  const onUpdateMarkerZoomRef = useRef(onUpdateMarkerZoom);
  const onUpdateRightViewRef = useRef(onUpdateRightView);
  const mtRef = useRef<MediaTransform>(project.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM);

  onMoveMarkerPartRef.current = onMoveMarkerPart;
  onSelectMarkerRef.current = onSelectMarker;
  onEndEditMarkerRef.current = onEndEditMarker;
  onUpdateMarkerZoomRef.current = onUpdateMarkerZoom;
  onUpdateRightViewRef.current = onUpdateRightView;
  mtRef.current = project.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;

  useEffect(() => {
    setImgError(false);
    setMediaAspect(16 / 9);
  }, [project.media.src]);

  useEffect(() => {
    onMediaAspectChange(mediaAspect);
  }, [mediaAspect, onMediaAspectChange]);

  useEffect(() => {
    const el = zoomStageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setZoomContainerSize({ w: r.width, h: r.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!timingPopupMarkerId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTimingPopupMarkerId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [timingPopupMarkerId]);

  useEffect(() => {
    if (editingMarkerId && inlineInputRef.current) {
      inlineInputRef.current.focus();
      inlineInputRef.current.select();
    }
  }, [editingMarkerId]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.volume = project.videoMuted ? 0 : Math.max(0, Math.min(1, project.videoVolume ?? 1));
  }, [project.videoMuted, project.videoVolume, project.media.src, videoRef]);

  // Keep muted video inside RIGHT zoom panel synchronized with play/pause and seek time
  useEffect(() => {
    const zVid = zoomVideoRef.current;
    if (!zVid || project.media.kind !== 'video') return;
    const target = project.trimStart + currentTime;
    if (!isPlaying) {
      if (!zVid.paused) zVid.pause();
      if (Math.abs(zVid.currentTime - target) > 0.12) {
        try {
          zVid.currentTime = target;
        } catch {
          // Ignore seek before ready
        }
      }
    } else {
      if (Math.abs(zVid.currentTime - target) > 0.25) {
        try {
          zVid.currentTime = target;
        } catch {
          // Ignore seek before ready
        }
      }
      if (zVid.paused) {
        zVid.play().catch(() => {});
      }
    }
  }, [isPlaying, currentTime, project.trimStart, project.media.kind, project.media.src]);

  useEffect(() => {
    if (!isAddMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (isAddMenuOpen && addMenuRef.current && target && !addMenuRef.current.contains(target)) {
        setIsAddMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [isAddMenuOpen]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      overviewDragCleanupRef.current?.();
    };
  }, []);

  const orderedMarkers = sortMarkersByTime(project.markers);
  const visibleMarkers = orderedMarkers.filter((m) =>
    isMarkerVisibleAt(m, currentTime, project.duration)
  );
  const latestVisibleId =
    visibleMarkers.length > 0 ? visibleMarkers[visibleMarkers.length - 1].id : null;

  const selectedMarker =
    orderedMarkers.find((m) => m.id === selectedMarkerId) ??
    orderedMarkers.find((m) => m.id === latestVisibleId) ??
    orderedMarkers[0] ??
    null;
  const selectedSeq = selectedMarker
    ? orderedMarkers.findIndex((m) => m.id === selectedMarker.id) + 1
    : 0;

  const mt = project.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
  const splitPct = clampSplitPct(project.overviewSplitPct);
  const rightViewRot = project.rightViewRotation ?? 0;
  const rightViewBox = project.splitViewBox ?? {
    x: 50,
    y: 50,
    boxWidthPct: DEFAULT_ZOOM_BOX_WIDTH,
  };

  // During playback with markers, lock directly onto each marker's zoom area WITHOUT zoom-in animation.
  // While paused/editing (or with 0 markers), follow the interactive Right view box (pinch-zoom, pan & rotate!).
  const animZoomCam =
    isPlaying && orderedMarkers.length > 0
      ? computeZoomCameraState(
          project.markers,
          currentTime,
          project.duration,
          mt,
          mediaAspect,
          true,
          true
        )
      : null;

  const zoomCam =
    animZoomCam && animZoomCam.active
      ? animZoomCam
      : buildLockedZoomCamera(
          selectedMarker,
          selectedSeq,
          mt,
          mediaAspect,
          project.duration,
          rightViewBox
        );

  const zoomCamRef = useRef(zoomCam);
  zoomCamRef.current = zoomCam;
  const rightViewRotRef = useRef(rightViewRot);
  rightViewRotRef.current = rightViewRot;
  const rightViewBoxRef = useRef(rightViewBox);
  rightViewBoxRef.current = rightViewBox;
  const isPlacementModeRef = useRef(isPlacementMode);
  isPlacementModeRef.current = isPlacementMode;

  const activeBoxMarker = isPlaying
    ? (zoomCam.activeMarkerId
        ? orderedMarkers.find((m) => m.id === zoomCam.activeMarkerId) ?? null
        : selectedMarker)
    : selectedMarker;

  const activeZoomBox = activeBoxMarker
    ? getEffectiveZoomBox(activeBoxMarker, mt, mediaAspect, project.duration)
    : null;

  // Map pointer inside the TOP zoom panel directly back to unzoomed full-image coordinates (0..100%)
  const clientToStagePct = useCallback((clientX: number, clientY: number) => {
    const el = canonicalZoomRef.current ?? zoomStageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const vx = ((clientX - rect.left) / rect.width) * 100;
    const vy = ((clientY - rect.top) / rect.height) * 100;
    const unrot = unrotateViewportPoint(vx, vy, rightViewRotRef.current, 16 / 9);
    return unprojectPointFromCamera(unrot.x, unrot.y, zoomCamRef.current);
  }, []);

  // Multi-touch pinch-to-zoom, 2-finger twist rotation, 1-finger pan & mouse wheel zoom on RIGHT panel
  useEffect(() => {
    const el = zoomStageRef.current;
    if (!el) return;

    let pinchStart: {
      dist: number;
      angle: number;
      boxW: number;
      rot: number;
      x: number;
      y: number;
    } | null = null;
    let panStart: {
      clientX: number;
      clientY: number;
      x: number;
      y: number;
    } | null = null;

    const isOnMarker = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('[data-marker-interactive="true"]'));
    const isOnInsetMedia = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('[data-inset-media="true"]'));

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (isPlacementModeRef.current || isOnInsetMedia(e.target)) return;
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        const angle = (Math.atan2(t1.clientY - t0.clientY, t1.clientX - t0.clientX) * 180) / Math.PI;
        pinchStart = {
          dist: Math.max(10, dist),
          angle,
          boxW: rightViewBoxRef.current.boxWidthPct,
          rot: rightViewRotRef.current,
          x: rightViewBoxRef.current.x,
          y: rightViewBoxRef.current.y,
        };
        panStart = null;
        e.preventDefault();
        return;
      }
      if (e.touches.length === 1 && !isPlacementModeRef.current && !isOnMarker(e.target)) {
        const t = e.touches[0];
        panStart = {
          clientX: t.clientX,
          clientY: t.clientY,
          x: rightViewBoxRef.current.x,
          y: rightViewBoxRef.current.y,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStart) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        const angle = (Math.atan2(t1.clientY - t0.clientY, t1.clientX - t0.clientX) * 180) / Math.PI;
        const ratio = Math.max(0.15, dist / pinchStart.dist);
        const nextBoxW = clampRightBoxWidth(pinchStart.boxW / ratio);
        const half = nextBoxW / 2;
        const nextX = Number(Math.max(half, Math.min(100 - half, pinchStart.x)).toFixed(2));
        const nextY = Number(Math.max(half, Math.min(100 - half, pinchStart.y)).toFixed(2));
        const nextRot = normalizeDegrees(pinchStart.rot + (angle - pinchStart.angle));
        onUpdateRightViewRef.current({
          splitViewBox: { x: nextX, y: nextY, boxWidthPct: nextBoxW },
          rightViewRotation: nextRot,
        });
        return;
      }
      if (e.touches.length === 1 && panStart && !isPlacementModeRef.current) {
        const rect = (canonicalZoomRef.current ?? el).getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const t = e.touches[0];
        const dxPct = ((t.clientX - panStart.clientX) / rect.width) * 100;
        const dyPct = ((t.clientY - panStart.clientY) / rect.height) * 100;
        if (Math.hypot(dxPct, dyPct) < 0.4) return;
        e.preventDefault();
        setIsPanningRight(true);
        const unrotDelta = unrotateViewportPoint(50 - dxPct, 50 - dyPct, rightViewRotRef.current, 16 / 9);
        const scale = Math.max(1, zoomCamRef.current.scale);
        const curBoxW = rightViewBoxRef.current.boxWidthPct;
        const half = curBoxW / 2;
        const nextX = Number(
          Math.max(half, Math.min(100 - half, panStart.x + (unrotDelta.x - 50) / scale)).toFixed(2)
        );
        const nextY = Number(
          Math.max(half, Math.min(100 - half, panStart.y + (unrotDelta.y - 50) / scale)).toFixed(2)
        );
        onUpdateRightViewRef.current({
          splitViewBox: { x: nextX, y: nextY, boxWidthPct: curBoxW },
        });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinchStart = null;
      if (e.touches.length === 0) {
        panStart = null;
        setIsPanningRight(false);
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const cur = rightViewBoxRef.current;
      const factor = e.deltaY > 0 ? 1.12 : 0.89;
      const nextBoxW = clampRightBoxWidth(cur.boxWidthPct * factor);
      const half = nextBoxW / 2;
      onUpdateRightViewRef.current({
        splitViewBox: {
          x: Number(Math.max(half, Math.min(100 - half, cur.x)).toFixed(2)),
          y: Number(Math.max(half, Math.min(100 - half, cur.y)).toFixed(2)),
          boxWidthPct: nextBoxW,
        },
      });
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
  }, []);

  const beginRightPanMouse = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || isPlacementModeRef.current) return;
    if (e.target instanceof Element && e.target.closest('[data-marker-interactive="true"]')) return;
    const el = canonicalZoomRef.current ?? zoomStageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (rightViewBoxRef.current.boxWidthPct >= 99.5) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = rightViewBoxRef.current.x;
    const origY = rightViewBoxRef.current.y;
    const boxW = rightViewBoxRef.current.boxWidthPct;
    const half = boxW / 2;
    const scale = Math.max(1, zoomCamRef.current.scale);
    setIsPanningRight(true);

    const onMove = (ev: PointerEvent) => {
      if (ev.buttons === 0) {
        cleanup();
        return;
      }
      const dxPct = ((ev.clientX - startX) / rect.width) * 100;
      const dyPct = ((ev.clientY - startY) / rect.height) * 100;
      const unrotDelta = unrotateViewportPoint(50 - dxPct, 50 - dyPct, rightViewRotRef.current, 16 / 9);
      onUpdateRightViewRef.current({
        splitViewBox: {
          x: Number(Math.max(half, Math.min(100 - half, origX + (unrotDelta.x - 50) / scale)).toFixed(2)),
          y: Number(Math.max(half, Math.min(100 - half, origY + (unrotDelta.y - 50) / scale)).toFixed(2)),
          boxWidthPct: boxW,
        },
      });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', cleanup, true);
      window.removeEventListener('blur', cleanup);
      setIsPanningRight(false);
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', cleanup, true);
    window.addEventListener('blur', cleanup);
  }, []);

  const clampPct = (val: number, min: number, max: number) =>
    Number(Math.max(min, Math.min(max, val)).toFixed(1));

  // Marker drag inside RIGHT zoom panel (pinch/zoom/resize disabled — markers stay locked to image pixels!)
  const beginMarkerDrag = useCallback(
    (
      startX: number,
      startY: number,
      marker: MarkerPoint,
      part: 'tip' | 'label',
      fromInput = false
    ) => {
      if (isPlacementMode) return;
      dragCleanupRef.current?.();

      const raw = clientToStagePct(startX, startY);
      if (!raw) return;

      const eff = getEffectiveMarkerCoords(marker, mtRef.current, mediaAspect);
      let origX = part === 'tip' ? eff.x : eff.labelX;
      let origY = part === 'tip' ? eff.y : eff.labelY;
      // Start label drag from its actually rendered (post-clamp) position to eliminate jump/snap
      if (part === 'label') {
        const pLblBase = projectPointToCamera(eff.labelX, eff.labelY, zoomCamRef.current);
        const pLblRot = rotateViewportPoint(pLblBase.x, pLblBase.y, rightViewRotRef.current, 16 / 9);
        const pLblVis = clampReadoutToViewport(
          pLblRot.x,
          pLblRot.y,
          zoomCamRef.current,
          project.calloutStyle
        );
        const unrotVis = unrotateViewportPoint(pLblVis.x, pLblVis.y, rightViewRotRef.current, 16 / 9);
        const stageVis = unprojectPointFromCamera(unrotVis.x, unrotVis.y, zoomCamRef.current);
        origX = stageVis.x;
        origY = stageVis.y;
      }
      const offsetX = origX - raw.x;
      const offsetY = origY - raw.y;
      const prevSelect = document.body.style.userSelect;
      let moved = false;
      let finished = false;

      onSelectMarkerRef.current(marker.id);
      if (!fromInput && editingMarkerId === marker.id) {
        onEndEditMarkerRef.current();
      }

      const apply = (cx: number, cy: number) => {
        if (!moved) {
          if (Math.hypot(cx - startX, cy - startY) < (fromInput ? 4 : 3)) return;
          moved = true;
          document.body.style.userSelect = 'none';
          if (fromInput) {
            onEndEditMarkerRef.current();
            (document.activeElement as HTMLElement | null)?.blur?.();
          }
          setDraggingTarget({ id: marker.id, part });
        }
        const pos = clientToStagePct(cx, cy);
        if (!pos) return;
        const nx = clampPct(pos.x + offsetX, 1, 99);
        const ny = clampPct(pos.y + offsetY, 1, 99);
        onMoveMarkerPartRef.current(marker.id, part, nx, ny);
      };

      const onPointerMove = (ev: PointerEvent) => {
        if (moved && ev.pointerType === 'mouse' && ev.buttons === 0) {
          cleanup(true);
          return;
        }
        if (moved || !fromInput) ev.preventDefault();
        apply(ev.clientX, ev.clientY);
      };
      const onMouseMove = (ev: MouseEvent) => {
        if (moved && ev.buttons === 0) {
          cleanup(true);
          return;
        }
        if (moved || !fromInput) ev.preventDefault();
        apply(ev.clientX, ev.clientY);
      };
      const onTouchMove = (ev: TouchEvent) => {
        const t = ev.touches[0];
        if (!t) return;
        if (moved || !fromInput) ev.preventDefault();
        apply(t.clientX, t.clientY);
      };
      const cleanup = (fromRelease = false) => {
        if (finished) return;
        finished = true;
        document.body.style.userSelect = prevSelect;
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('mousemove', onMouseMove, true);
        document.removeEventListener('touchmove', onTouchMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('mouseup', onUp, true);
        window.removeEventListener('touchend', onUp, true);
        window.removeEventListener('blur', onBlur);
        dragCleanupRef.current = null;
        setDraggingTarget(null);
        // Open easy zoom timing settings popover on quick tap (not drag)
        if (fromRelease && !moved && !fromInput) {
          setTimingPopupMarkerId(marker.id);
        }
      };
      const onUp = () => cleanup(true);
      const onBlur = () => cleanup(false);

      dragCleanupRef.current = () => cleanup(false);
      document.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
      document.addEventListener('mousemove', onMouseMove, { capture: true, passive: false });
      document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('mouseup', onUp, true);
      window.addEventListener('touchend', onUp, true);
      window.addEventListener('blur', onBlur);
    },
    [clientToStagePct, editingMarkerId, isPlacementMode, mediaAspect, project.calloutStyle]
  );

  // Move zoom box on LEFT overview image (tap or drag — works with 0 markers or selected marker!)
  const beginOverviewBoxDrag = useCallback(
    (startX: number, startY: number, marker: MarkerPoint | null) => {
      const el = overviewStageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      overviewDragCleanupRef.current?.();
      const boxW = clampRightBoxWidth(rightViewBoxRef.current.boxWidthPct);
      const half = boxW / 2;
      const prevSelect = document.body.style.userSelect;
      document.body.style.userSelect = 'none';
      setIsDraggingBox(true);

      const applyAtClient = (cx: number, cy: number) => {
        const rx = ((cx - rect.left) / rect.width) * 100;
        const ry = ((cy - rect.top) / rect.height) * 100;
        const nx = Number(Math.max(half, Math.min(100 - half, rx)).toFixed(1));
        const ny = Number(Math.max(half, Math.min(100 - half, ry)).toFixed(1));
        onUpdateRightViewRef.current({
          splitViewBox: { x: nx, y: ny, boxWidthPct: boxW },
        });
        if (marker) {
          const anchor = stagePctToMediaAnchor(nx, ny, mtRef.current, mediaAspect);
          onUpdateMarkerZoomRef.current(marker.id, {
            enabled: true,
            x: nx,
            y: ny,
            anchor,
            boxWidthPct: Math.max(20, Math.min(85, boxW)),
          });
        }
      };

      // Jump immediately on tap so tapping any spot on the left overview shows it zoomed on the right!
      applyAtClient(startX, startY);

      const onPointerMove = (ev: PointerEvent) => {
        if (ev.pointerType === 'mouse' && ev.buttons === 0) {
          cleanup();
          return;
        }
        ev.preventDefault();
        applyAtClient(ev.clientX, ev.clientY);
      };
      const onTouchMove = (ev: TouchEvent) => {
        const t = ev.touches[0];
        if (!t) return;
        ev.preventDefault();
        applyAtClient(t.clientX, t.clientY);
      };
      const cleanup = () => {
        document.body.style.userSelect = prevSelect;
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('touchmove', onTouchMove, true);
        window.removeEventListener('pointerup', cleanup, true);
        window.removeEventListener('mouseup', cleanup, true);
        window.removeEventListener('touchend', cleanup, true);
        window.removeEventListener('blur', cleanup);
        overviewDragCleanupRef.current = null;
        setIsDraggingBox(false);
      };

      overviewDragCleanupRef.current = cleanup;
      document.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
      document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
      window.addEventListener('pointerup', cleanup, true);
      window.addEventListener('mouseup', cleanup, true);
      window.addEventListener('touchend', cleanup, true);
      window.addEventListener('blur', cleanup);
    },
    [mediaAspect]
  );

  const handleZoomStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPlacementMode) {
      if (timingPopupMarkerId) setTimingPopupMarkerId(null);
      return;
    }
    const raw = clientToStagePct(e.clientX, e.clientY);
    if (raw) {
      onAddMarkerAt(clampPct(raw.x, 3, 97), clampPct(raw.y, 4, 96));
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type.startsWith('image/') || file.type.startsWith('video/'))) {
      onUploadMedia(file);
    }
  };

  const maxMarkers = clampMaxMarkers(project.maxMarkers ?? DEFAULT_MAX_MARKERS);
  const canAddMore = project.markers.length < maxMarkers;
  const activeFilteredId =
    filteredMarkerId && orderedMarkers.some((m) => m.id === filteredMarkerId)
      ? filteredMarkerId
      : null;
  const mediaFitClass = mt.fit === 'cover' ? 'object-cover' : 'object-contain';
  const mediaTransformStyle: React.CSSProperties = {
    transform: `translate(${mt.offsetX}%, ${mt.offsetY}%) rotate(${mt.rotation}deg) scale(${mt.scale})`,
    transformOrigin: 'center center',
  };

  const curZoomMag = Number(zoomCam.scale.toFixed(1));

  const stepRightZoomMag = (delta: number) => {
    const nextM = Math.max(1.0, Math.min(6.25, Number((curZoomMag + delta).toFixed(1))));
    const nextW = clampRightBoxWidth(100 / nextM);
    const half = nextW / 2;
    const nextX = Number(Math.max(half, Math.min(100 - half, rightViewBox.x)).toFixed(2));
    const nextY = Number(Math.max(half, Math.min(100 - half, rightViewBox.y)).toFixed(2));
    onUpdateRightView({ splitViewBox: { x: nextX, y: nextY, boxWidthPct: nextW } });
    if (selectedMarker) {
      const base =
        selectedMarker.zoomFocus ??
        createDefaultZoomFocus(
          selectedMarker.x,
          selectedMarker.y,
          selectedMarker.displayDuration ?? 3.5,
          selectedMarker.tipAnchor
        );
      onUpdateMarkerZoom(selectedMarker.id, {
        ...base,
        enabled: true,
        boxWidthPct: Math.max(20, Math.min(85, nextW)),
        x: Number(Math.max(half, Math.min(100 - half, base.x)).toFixed(1)),
        y: Number(Math.max(half, Math.min(100 - half, base.y)).toFixed(1)),
      });
    }
  };

  const stepRightRotate = (delta: number) => {
    onUpdateRightView({ rightViewRotation: normalizeDegrees(rightViewRot + delta) });
  };

  const resetRightView = () => {
    onUpdateRightView({
      rightViewRotation: 0,
      splitViewBox: { x: 50, y: 50, boxWidthPct: 60 },
    });
  };

  const stepZoomDuration = (delta: number) => {
    if (!selectedMarker) return;
    const endTime = getMarkerEndTime(selectedMarker, project.duration);
    const maxVis = Math.max(0.5, Number((endTime - selectedMarker.appearTime).toFixed(1)));
    const base =
      selectedMarker.zoomFocus ??
      createDefaultZoomFocus(selectedMarker.x, selectedMarker.y, maxVis, selectedMarker.tipAnchor);
    const nextDur = Number(Math.max(0.5, Math.min(maxVis, (base.duration ?? maxVis) + delta)).toFixed(1));
    onUpdateMarkerZoom(selectedMarker.id, { ...base, enabled: true, duration: nextDur });
  };

  const renderBaseMedia = (isPrimaryVideoHost: boolean) => {
    if (project.media.kind === 'video') {
      return (
        <video
          ref={isPrimaryVideoHost ? videoRef : zoomVideoRef}
          src={project.media.src}
          muted={isPrimaryVideoHost ? project.videoMuted : true}
          playsInline
          preload="auto"
          onLoadedMetadata={
            isPrimaryVideoHost
              ? (e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth > 0 && v.videoHeight > 0) {
                    setMediaAspect(v.videoWidth / v.videoHeight);
                  }
                  if (Number.isFinite(v.duration) && v.duration > 0) {
                    onVideoMetadataLoaded(v.duration);
                  }
                }
              : undefined
          }
          style={mediaTransformStyle}
          className={`w-full h-full ${mediaFitClass} pointer-events-none select-none`}
        />
      );
    }
    if (!imgError) {
      return (
        <img
          src={project.media.src}
          alt={project.title}
          referrerPolicy="no-referrer"
          onLoad={
            isPrimaryVideoHost
              ? (e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setMediaAspect(img.naturalWidth / img.naturalHeight);
                  }
                }
              : undefined
          }
          onError={isPrimaryVideoHost ? () => setImgError(true) : undefined}
          style={mediaTransformStyle}
          className={`w-full h-full ${mediaFitClass} pointer-events-none select-none`}
          draggable={false}
        />
      );
    }
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-slate-950 text-slate-400">
        <Film className="w-8 h-8 text-slate-600" />
        <span className="text-xs">ไม่สามารถโหลดสื่อได้</span>
      </div>
    );
  };

  return (
    <section className="flex flex-col flex-1 min-w-0 min-h-0 bg-[#0B0F17] p-1.5 sm:p-2 gap-1.5 justify-between">
      {/* Top Action & Rotate Bar (overview resize slider moved below the bottom image) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">

          {/* Horizontal Rotation & Fit Controls */}
          <div
            className="h-8 px-1.5 inline-flex items-center gap-1 rounded-lg border border-slate-700/90 bg-[#0D121C] text-[11px]"
            title="หมุนภาพให้อยู่แนวนอนเต็มจอ"
          >
            <button
              type="button"
              onClick={() => onUpdateMediaTransform({ rotation: normalizeRot(mt.rotation - 90) })}
              title="หมุนซ้าย 90°"
              className="w-6 h-6 rounded hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateMediaTransform({ rotation: normalizeRot(mt.rotation + 90) })}
              title="หมุนขวา 90° (แนวนอน)"
              className="px-1.5 h-6 rounded hover:bg-slate-800 inline-flex items-center gap-1 text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <RotateCw className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">หมุนแนวนอน</span>
            </button>
            <span className="w-px h-4 bg-slate-700 mx-0.5" aria-hidden="true" />
            <button
              type="button"
              onClick={() =>
                onUpdateMediaTransform({ fit: mt.fit === 'cover' ? 'contain' : 'cover' })
              }
              title="สลับแสดงภาพเต็มกรอบ / พอดีกรอบ"
              className={`px-2 h-6 rounded text-[10px] font-medium cursor-pointer whitespace-nowrap ${
                mt.fit === 'cover'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {mt.fit === 'cover' ? 'เต็มกรอบ' : 'พอดีกรอบ'}
            </button>
          </div>

          <span className="font-mono text-[11px] text-slate-400 hidden xl:inline whitespace-nowrap ml-1">
            {project.markers.length}/{maxMarkers} จุด
          </span>
        </div>

        {/* Right Primary Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onTriggerUpload}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-700 bg-slate-900/90 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white cursor-pointer whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">แทรกรูป/วิดีโอ</span>
          </button>

          <div ref={addMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                if (isPlacementMode) {
                  onTogglePlacementMode();
                  return;
                }
                setIsAddMenuOpen((v) => !v);
              }}
              aria-expanded={isAddMenuOpen}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                isPlacementMode
                  ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              }`}
            >
              {isPlacementMode ? (
                <>
                  <Crosshair className="w-3.5 h-3.5" />
                  ยกเลิกปักจุด
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  {canAddMore ? 'เพิ่มจุดมาร์ก' : `ครบ ${maxMarkers}`}
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>

            {isAddMenuOpen && !isPlacementMode && (
              <div className="absolute right-0 top-full mt-1.5 z-50 w-64 rounded-xl bg-[#0D121C] border border-slate-700 shadow-2xl p-2.5 space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold text-slate-200">เมนูเพิ่มจุดมาร์ก</span>
                  <span className="font-mono text-[10px] text-amber-300 tabular-nums">
                    {project.markers.length}/{maxMarkers} จุด
                  </span>
                </div>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={!canAddMore}
                    onClick={() => {
                      setIsAddMenuOpen(false);
                      onTogglePlacementMode();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 disabled:opacity-40 cursor-pointer text-left"
                  >
                    <Crosshair className="w-3.5 h-3.5 shrink-0" />
                    คลิกปักจุดในภาพซูม (บน)
                  </button>
                  <button
                    type="button"
                    disabled={!canAddMore}
                    onClick={() => {
                      setIsAddMenuOpen(false);
                      onAddMarkerImmediate();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 font-medium text-xs hover:bg-slate-700 disabled:opacity-40 cursor-pointer text-left"
                  >
                    <Plus className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    เพิ่มทันทีตรงกลางภาพ
                  </button>
                </div>
                <div className="pt-2 border-t border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between px-1 text-[11px]">
                    <span className="text-slate-400 inline-flex items-center gap-1">
                      <Timer className="w-3 h-3 text-amber-400" />
                      จุดใหม่แสดงนาน
                    </span>
                    <span className="font-mono text-amber-300 font-semibold tabular-nums">
                      {defaultNewMarkerDuration.toFixed(1)} วิ
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[2, 3, 4, 5].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onChangeDefaultMarkerDuration(sec)}
                        className={`py-1 rounded font-mono text-[10px] border cursor-pointer tabular-nums ${
                          Math.abs(defaultNewMarkerDuration - sec) < 0.1
                            ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                            : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {sec}วิ
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pt-2 border-t border-slate-800 flex items-center justify-between px-1">
                  <span className="text-[11px] text-slate-400">จำนวนจุดสูงสุด</span>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onChangeMaxMarkers(maxMarkers - 1)}
                      disabled={maxMarkers <= MIN_MARKERS}
                      className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 disabled:opacity-35 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-7 text-center font-mono text-xs font-semibold text-amber-300 tabular-nums">
                      {maxMarkers}
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeMaxMarkers(maxMarkers + 1)}
                      disabled={maxMarkers >= MAX_MARKERS_LIMIT}
                      className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 disabled:opacity-35 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleTimeline}
            aria-expanded={isTimelineOpen}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
              isTimelineOpen
                ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-slate-900/90 text-slate-100 hover:border-slate-500'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            ไทม์ไลน์
          </button>

          <button
            type="button"
            onClick={onOpenPreview}
            title="เปิดพรีวิวเต็มจอ"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-700 bg-slate-900/90 text-xs font-medium text-slate-100 hover:border-slate-500 cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            เต็มจอ
          </button>

          <button
            type="button"
            onClick={onToggleMenu}
            aria-expanded={isMenuOpen}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
              isMenuOpen
                ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                : 'border-slate-700 bg-slate-900/90 text-slate-100 hover:border-slate-500'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            เมนู
          </button>
        </div>
      </div>

      {/* Main Split-Screen Workspace: TOP = Zoom Measurement Stage | BOTTOM = Overview Reference Image */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`relative flex-1 flex flex-col items-stretch gap-1.5 min-h-[360px] rounded-lg bg-[#070A10] border p-1 overflow-hidden ${
          isDragOver ? 'border-amber-400 ring-2 ring-amber-400/40' : 'border-slate-800/70'
        }`}
      >
        {/* Drag shield during active marker/box dragging */}
        {(draggingTarget || isDraggingBox) && (
          <div className="fixed inset-0 z-[9999] cursor-grabbing bg-transparent" aria-hidden="true" />
        )}

        {/* Drag-and-Drop Overlay */}
        {isDragOver && (
          <div className="absolute inset-0 z-50 bg-slate-950/85 flex flex-col items-center justify-center gap-2 pointer-events-none">
            <Upload className="w-9 h-9 text-amber-400" />
            <p className="text-sm font-semibold text-white">วางไฟล์รูปภาพหรือวิดีโอที่นี่</p>
          </div>
        )}

        {/* BOTTOM PANEL: Compact Reference Overview Image (rotate, fit-all, scale & frame height in one slim bar) */}
        <div
          style={{ height: `${splitPct}%` }}
          className="order-2 w-full flex flex-col min-h-[48px] shrink-0 rounded-md border border-slate-800 bg-[#0A0E17] overflow-hidden"
        >
          <div className="flex-1 flex items-center justify-center p-0.5 min-h-0 overflow-hidden">
            <div
              ref={overviewStageRef}
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                beginOverviewBoxDrag(e.clientX, e.clientY, selectedMarker);
              }}
              className="relative h-full max-w-full aspect-video rounded overflow-hidden bg-[#090D14] border border-slate-700/80 select-none touch-none cursor-crosshair"
            >
              {renderBaseMedia(true)}

              {/* Highlighted Zoom Crop Area Box synced pixel-for-pixel with Right panel */}
              {zoomCam.active && zoomCam.scale > 1.0005 && (
                <div
                  style={{
                    left: `${zoomCam.winX - zoomCam.winW / 2}%`,
                    top: `${zoomCam.winY - zoomCam.winW / 2}%`,
                    width: `${zoomCam.winW}%`,
                    height: `${zoomCam.winW}%`,
                    borderColor: zoomCam.activeColor ?? '#22D3EE',
                    boxShadow: '0 0 0 9999px rgba(5, 8, 14, 0.42)',
                  }}
                  className="absolute border-2 border-dashed rounded-[3px] pointer-events-none z-10"
                >
                  <span
                    className="absolute -top-0.5 left-0 px-1 py-px text-[8px] font-mono font-bold text-slate-950 rounded-br leading-none"
                    style={{ backgroundColor: zoomCam.activeColor ?? '#22D3EE' }}
                  >
                    {zoomCam.scale.toFixed(1)}×
                  </span>
                </div>
              )}

              {/* Overview Marker Pins (synced with zoom view playback window & filter) */}
              {orderedMarkers.map((m, idx) => {
                const isSelected = selectedMarker?.id === m.id;
                const isVisible = isMarkerVisibleAt(m, currentTime, project.duration);
                const isEditing = editingMarkerId === m.id;
                if (activeFilteredId !== null && activeFilteredId !== m.id) return null;
                if (
                  activeFilteredId === null &&
                  !isVisible &&
                  !(!isPlaying && selectedMarkerId === m.id) &&
                  !isEditing
                ) {
                  return null;
                }
                const eff = getEffectiveMarkerCoords(m, mt, mediaAspect);
                const endTime = getMarkerEndTime(m, project.duration);
                const leadIn = getMarkerLeadInSec(m, project.duration);
                const age = currentTime - m.appearTime;
                const isLeadIn = isPlaying && isVisible && age >= 0 && age < leadIn + 0.3;
                const rem = endTime - currentTime;
                const fadeOut = isPlaying && isVisible && rem < 0.25 ? Math.max(0.2, rem / 0.25) : 1;
                return (
                  <button
                    key={`ov-pin-${m.id}`}
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectMarker(m.id);
                      setTimingPopupMarkerId(m.id);
                      const box = getEffectiveZoomBox(m, mt, mediaAspect, project.duration);
                      onUpdateRightView({
                        splitViewBox: { x: box.x, y: box.y, boxWidthPct: box.boxWidthPct },
                      });
                    }}
                    title={`จุดที่ ${idx + 1}: ${m.label} (แตะเพื่อซูมและแก้ไขจุดนี้)`}
                    style={{
                      left: `${eff.x}%`,
                      top: `${eff.y}%`,
                      backgroundColor: m.color,
                      opacity: fadeOut,
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 rounded-full flex items-center justify-center font-mono font-bold text-slate-950 border border-[#0B0F17] shadow-md transition-transform ${
                      isSelected || isLeadIn
                        ? 'w-4 h-4 text-[9px] ring-2 ring-white scale-110 cursor-pointer'
                        : 'w-3.5 h-3.5 text-[8px] cursor-pointer'
                    }`}
                  >
                    {isLeadIn && (
                      <span
                        className="absolute inset-0 rounded-full border-2 animate-marker-ring pointer-events-none"
                        style={{ borderColor: m.color }}
                      />
                    )}
                    {idx + 1}
                  </button>
                );
              })}

              {/* Empty hint */}
              {orderedMarkers.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none">
                  <span className="px-2 py-0.5 rounded bg-[#090D14]/90 border border-slate-700 text-[9px] text-slate-200 whitespace-nowrap">
                    ต้นแบบ · แตะเลือกกรอบซูม
                  </span>
                </div>
              )}

              {/* Optional Logo Badge overlaid on top of reference image at bottom-right corner */}
              {project.showLogo !== false && project.logo?.src && (
                <div className="absolute bottom-1 right-1 z-20 h-[30%] max-h-[54px] min-h-[16px] aspect-square rounded-full overflow-hidden border-[1.5px] border-amber-400/85 bg-[#090D14]/90 shadow-lg pointer-events-none">
                  <img
                    src={project.logo.src}
                    alt={project.logo.name || 'โลโก้'}
                    className="w-full h-full object-cover"
                    draggable={false}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Single Ultra-Slim Combined Control Strip beneath the reference image */}
          <div className="h-6 px-1 border-t border-slate-800/90 bg-[#0D121C] flex items-center gap-1 shrink-0 overflow-x-auto">
            <span className="text-[10px] font-semibold text-slate-300 whitespace-nowrap shrink-0">
              ต้นแบบ
            </span>

            {/* Rotate Controls */}
            <div
              className="inline-flex items-center gap-0.5 rounded bg-slate-900 border border-slate-700 px-0.5 py-0.5 text-[9px] shrink-0"
              title="หมุนภาพต้นแบบตามต้องการ"
            >
              <button
                type="button"
                onClick={() => {
                  const nextRot = normalizeRot(mt.rotation - 90);
                  onUpdateMediaTransform(
                    mt.fit === 'contain'
                      ? {
                          rotation: nextRot,
                          scale: computeFitAllScale(nextRot, mediaAspect),
                          offsetX: 0,
                          offsetY: 0,
                        }
                      : { rotation: nextRot }
                  );
                }}
                title="หมุนซ้าย 90°"
                aria-label="หมุนภาพต้นแบบซ้าย 90 องศา"
                className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-2.5 h-2.5" />
              </button>
              <button
                type="button"
                onClick={() => onUpdateMediaTransform({ rotation: normalizeRot(mt.rotation - 15) })}
                title="หมุนซ้าย 15°"
                className="px-0.5 h-4 rounded hover:bg-slate-700 font-mono text-slate-300 cursor-pointer"
              >
                -15°
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateMediaTransform({
                    rotation: 0,
                    scale: mt.fit === 'contain' ? computeFitAllScale(0, mediaAspect) : mt.scale,
                    offsetX: 0,
                    offsetY: 0,
                  })
                }
                title="แตะเพื่อรีเซ็ตมุมภาพต้นแบบเป็น 0°"
                className="px-0.5 h-4 rounded hover:bg-slate-700 font-mono font-semibold text-amber-300 tabular-nums cursor-pointer min-w-[24px] text-center"
              >
                {Math.round(mt.rotation)}°
              </button>
              <button
                type="button"
                onClick={() => onUpdateMediaTransform({ rotation: normalizeRot(mt.rotation + 15) })}
                title="หมุนขวา 15°"
                className="px-0.5 h-4 rounded hover:bg-slate-700 font-mono text-slate-300 cursor-pointer"
              >
                +15°
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextRot = normalizeRot(mt.rotation + 90);
                  onUpdateMediaTransform(
                    mt.fit === 'contain'
                      ? {
                          rotation: nextRot,
                          scale: computeFitAllScale(nextRot, mediaAspect),
                          offsetX: 0,
                          offsetY: 0,
                        }
                      : { rotation: nextRot }
                  );
                }}
                title="หมุนขวา 90°"
                aria-label="หมุนภาพต้นแบบขวา 90 องศา"
                className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-200 cursor-pointer"
              >
                <RotateCw className="w-2.5 h-2.5 text-cyan-400" />
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                onUpdateMediaTransform({
                  fit: 'contain',
                  scale: computeFitAllScale(mt.rotation, mediaAspect),
                  offsetX: 0,
                  offsetY: 0,
                })
              }
              title="ปรับให้เห็นภาพต้นแบบทั้งหมดในกรอบ"
              className="px-1.5 h-5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-[9px] font-medium text-cyan-200 whitespace-nowrap cursor-pointer shrink-0"
            >
              เห็นทั้งภาพ
            </button>

            <span className="w-px h-3.5 bg-slate-700 shrink-0" aria-hidden="true" />

            {/* Image Scale Slider */}
            <button
              type="button"
              onClick={() =>
                onUpdateMediaTransform({
                  fit: 'contain',
                  scale: Number(Math.max(0.25, mt.scale - 0.1).toFixed(2)),
                })
              }
              disabled={mt.scale <= 0.25}
              aria-label="ย่อภาพต้นแบบ"
              className="w-4 h-4 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer shrink-0"
            >
              <Minus className="w-2.5 h-2.5" />
            </button>
            <input
              type="range"
              min={0.25}
              max={2.5}
              step={0.01}
              value={Math.max(0.25, Math.min(2.5, mt.scale))}
              onChange={(e) =>
                onUpdateMediaTransform({
                  fit: 'contain',
                  scale: Number(Number(e.target.value).toFixed(2)),
                })
              }
              aria-label="แถบปรับขนาดภาพต้นแบบให้เห็นทั้งหมด"
              className="studio-slider flex-1 min-w-[60px]"
            />
            <button
              type="button"
              onClick={() =>
                onUpdateMediaTransform({
                  fit: 'contain',
                  scale: Number(Math.min(2.5, mt.scale + 0.1).toFixed(2)),
                })
              }
              disabled={mt.scale >= 2.5}
              aria-label="ขยายภาพต้นแบบ"
              className="w-4 h-4 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer shrink-0"
            >
              <Plus className="w-2.5 h-2.5" />
            </button>
            <span className="font-mono text-[9px] font-semibold text-amber-300 w-7 text-right tabular-nums shrink-0">
              {Math.round(mt.scale * 100)}%
            </span>

            <span className="w-px h-3.5 bg-slate-700 shrink-0" aria-hidden="true" />

            {/* Frame Height Stepper (10%..65%) */}
            <span className="text-[9px] text-slate-400 whitespace-nowrap shrink-0">
              กรอบ
            </span>
            <button
              type="button"
              onClick={() => onChangeOverviewSplitPct(splitPct - 3)}
              disabled={splitPct <= 10}
              aria-label="ลดความสูงกรอบภาพต้นแบบ"
              className="w-4 h-4 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer shrink-0"
            >
              <Minus className="w-2.5 h-2.5" />
            </button>
            <span className="font-mono text-[9px] font-semibold text-cyan-300 w-7 text-center tabular-nums shrink-0">
              {splitPct}%
            </span>
            <button
              type="button"
              onClick={() => onChangeOverviewSplitPct(splitPct + 3)}
              disabled={splitPct >= 65}
              aria-label="เพิ่มความสูงกรอบภาพต้นแบบ"
              className="w-4 h-4 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer shrink-0"
            >
              <Plus className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        {/* TOP PANEL: Magnified Zoom Measurement Stage (expanded full-height frame!) */}
        <div className="order-1 flex-1 w-full flex flex-col min-w-0 min-h-0 rounded-md border border-cyan-500/40 bg-[#0A0E17] overflow-hidden">
          <div className="h-7 px-2 border-b border-slate-800/90 bg-[#0D121C] flex items-center justify-between gap-1.5 shrink-0 overflow-x-auto">
            <div className="flex items-center gap-1.5 shrink-0">
              <ZoomIn className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="text-[11px] font-semibold text-cyan-100 whitespace-nowrap">
                ภาพซูมการวัด (บน)
              </span>
              {selectedMarker && (
                <button
                  type="button"
                  onClick={() =>
                    setTimingPopupMarkerId((cur) =>
                      cur === selectedMarker.id ? null : selectedMarker.id
                    )
                  }
                  title="แตะเพื่อเปิดหน้าต่างตั้งค่าช่วงเวลาการซูม"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] font-bold text-slate-950 leading-none cursor-pointer hover:brightness-110"
                  style={{ backgroundColor: selectedMarker.color }}
                >
                  <Timer className="w-2.5 h-2.5" />
                  จุด {selectedSeq}
                </button>
              )}
            </div>

            {/* Pinch-Zoom, Rotate & Selected Marker Controls (always available even with 0 markers) */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div
                className="inline-flex items-center gap-0.5 rounded bg-slate-900 border border-slate-700 px-1 py-0.5 text-[10px]"
                title="ปรับกำลังขยาย (หรือถ่าง 2 นิ้ว / ลูกกลิ้งเมาส์บนภาพบน)"
              >
                <button
                  type="button"
                  onClick={() => stepRightZoomMag(-0.3)}
                  disabled={curZoomMag <= 1.05}
                  aria-label="ลดกำลังซูม"
                  className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer"
                >
                  <Minus className="w-2.5 h-2.5" />
                </button>
                <span className="px-1 font-mono font-semibold text-cyan-300 tabular-nums">
                  {zoomCam.scale.toFixed(1)}×
                </span>
                <button
                  type="button"
                  onClick={() => stepRightZoomMag(0.3)}
                  disabled={curZoomMag >= 6.2}
                  aria-label="เพิ่มกำลังซูม"
                  className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer"
                >
                  <Plus className="w-2.5 h-2.5" />
                </button>
              </div>

              <div
                className="inline-flex items-center gap-0.5 rounded bg-slate-900 border border-slate-700 px-1 py-0.5 text-[10px]"
                title="หมุนภาพขวา (หรือใช้ 2 นิ้วบิดหมุนบนหน้าจอ)"
              >
                <button
                  type="button"
                  onClick={() => stepRightRotate(-15)}
                  aria-label="หมุนภาพซ้าย 15 องศา"
                  className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateRightView({ rightViewRotation: 0 })}
                  title="แตะเพื่อรีเซ็ตมุมเป็น 0°"
                  className="px-1 font-mono font-semibold text-amber-300 tabular-nums cursor-pointer min-w-[28px] text-center"
                >
                  {Math.round(rightViewRot)}°
                </button>
                <button
                  type="button"
                  onClick={() => stepRightRotate(15)}
                  aria-label="หมุนภาพขวา 15 องศา"
                  className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-200 cursor-pointer"
                >
                  <RotateCw className="w-2.5 h-2.5" />
                </button>
              </div>

              {(Math.abs(rightViewRot) > 0.5 || rightViewBox.boxWidthPct < 99.5) && (
                <button
                  type="button"
                  onClick={resetRightView}
                  title="รีเซ็ตมุมหมุนและตำแหน่งซูม"
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  รีเซ็ต
                </button>
              )}

              {selectedMarker && (
                <>
                  {activeZoomBox && (
                    <div
                      className="hidden sm:inline-flex items-center gap-0.5 rounded bg-slate-900 border border-slate-700 px-1 py-0.5 text-[10px]"
                      title="กำหนดระยะเวลาแสดงการซูม (วินาที)"
                    >
                      <Timer className="w-2.5 h-2.5 text-amber-400 mr-0.5" />
                      <button
                        type="button"
                        onClick={() => stepZoomDuration(-0.5)}
                        disabled={activeZoomBox.duration <= 0.5}
                        className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer"
                      >
                        <Minus className="w-2.5 h-2.5" />
                      </button>
                      <span className="px-1 font-mono font-semibold text-amber-300 tabular-nums">
                        {activeZoomBox.duration.toFixed(1)}วิ
                      </span>
                      <button
                        type="button"
                        onClick={() => stepZoomDuration(0.5)}
                        className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-200 cursor-pointer"
                      >
                        <Plus className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onToggleMarkerLock(selectedMarker.id)}
                    title={
                      selectedMarker.lockedToMedia !== false
                        ? 'จุดวัดถูกล็อกติดภาพไว้'
                        : 'คลิกเพื่อล็อกจุดวัดติดภาพ'
                    }
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                      selectedMarker.lockedToMedia !== false
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {selectedMarker.lockedToMedia !== false ? (
                      <Lock className="w-2.5 h-2.5" />
                    ) : (
                      <Unlock className="w-2.5 h-2.5" />
                    )}
                    <span className="hidden md:inline">
                      {selectedMarker.lockedToMedia !== false ? 'ล็อกแล้ว' : 'ปลดล็อก'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onTestMarkerZoom(selectedMarker.id)}
                    title="เล่นทดสอบจุดนี้"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-semibold text-[10px] hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-2.5 h-2.5 fill-current" />
                    <span className="hidden md:inline">ทดสอบ</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteMarker(selectedMarker.id)}
                    title="ลบจุดวัดนี้"
                    className="p-0.5 rounded text-slate-400 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Single-Marker Filter Bar (locks editing to ONLY the selected marker!) */}
          {orderedMarkers.length > 0 && (
            <div className="h-7 px-2 border-b border-slate-800/80 bg-[#0B101A] flex items-center gap-1.5 shrink-0 overflow-x-auto">
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 whitespace-nowrap shrink-0">
                <Filter className="w-3 h-3 text-amber-400" />
                กรองจุด:
              </span>
              <button
                type="button"
                onClick={() => setFilteredMarkerId(null)}
                className={`h-5 px-2 rounded-full text-[10px] font-medium whitespace-nowrap cursor-pointer border shrink-0 transition-colors ${
                  activeFilteredId === null
                    ? 'bg-slate-100 text-slate-950 border-white font-semibold'
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                ทั้งหมด ({orderedMarkers.length})
              </button>
              {orderedMarkers.map((m, idx) => {
                const isFiltered = activeFilteredId === m.id;
                return (
                  <button
                    key={`flt-${m.id}`}
                    type="button"
                    onClick={() => {
                      if (isFiltered) {
                        setFilteredMarkerId(null);
                        return;
                      }
                      setFilteredMarkerId(m.id);
                      onSelectMarker(m.id);
                      setTimingPopupMarkerId(m.id);
                      const box = getEffectiveZoomBox(m, mt, mediaAspect, project.duration);
                      onUpdateRightView({
                        splitViewBox: { x: box.x, y: box.y, boxWidthPct: box.boxWidthPct },
                      });
                    }}
                    title={`กรองแสดงและแก้ไขเฉพาะจุดที่ ${idx + 1} (${m.label})`}
                    className={`h-5 px-2 rounded-full inline-flex items-center gap-1 text-[10px] font-medium whitespace-nowrap cursor-pointer border shrink-0 transition-all ${
                      isFiltered
                        ? 'text-slate-950 font-bold border-white ring-1 ring-white/80'
                        : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:border-slate-500'
                    }`}
                    style={isFiltered ? { backgroundColor: m.color } : undefined}
                  >
                    {!isFiltered && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: m.color }}
                      />
                    )}
                    <span className="font-mono">จุด {idx + 1}</span>
                    {m.value && (
                      <span
                        className={`hidden sm:inline font-mono text-[9px] tabular-nums ${
                          isFiltered ? 'text-slate-900/80' : 'text-slate-400'
                        }`}
                      >
                        {m.value}
                      </span>
                    )}
                  </button>
                );
              })}
              {activeFilteredId && (
                <span className="ml-auto inline-flex items-center gap-1 text-[9px] text-amber-300/90 whitespace-nowrap shrink-0 pl-1">
                  <Lock className="w-2.5 h-2.5" />
                  ล็อกแก้เฉพาะจุดนี้
                </span>
              )}
            </div>
          )}

          <div className="flex-1 flex items-center justify-center p-0.5 min-h-0 overflow-hidden">
            <div
              ref={zoomStageRef}
              onClick={handleZoomStageClick}
              onPointerDown={beginRightPanMouse}
              className={`relative w-full h-full flex items-center justify-center rounded overflow-hidden bg-[#090D14] border select-none touch-none ${
                isPlacementMode
                  ? 'border-cyan-400 cursor-crosshair ring-1 ring-cyan-400/50'
                  : isPanningRight
                    ? 'border-cyan-400 cursor-grabbing'
                    : rightViewBox.boxWidthPct < 99.5
                      ? 'border-cyan-500/40 cursor-grab'
                      : 'border-cyan-500/40'
              }`}
            >
              {/* Lesson / Project Title Overlay on TOP of the zoom image */}
              {project.showTitleOverlay !== false && (project.title || project.subtitle) && (
                <div className="absolute top-2 left-2.5 z-20 max-w-[78%] pointer-events-none">
                  <h2 className="text-sm sm:text-base font-bold text-white leading-tight truncate drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                    {project.title}
                  </h2>
                  {project.subtitle && (
                    <p className="text-[10px] sm:text-xs text-slate-200/95 leading-tight truncate mt-0.5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                      {project.subtitle}
                    </p>
                  )}
                </div>
              )}

              {/* Placement hint banner inside zoom view */}
              {isPlacementMode && (
                <div
                  className={`absolute left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full bg-cyan-500 text-slate-950 text-[11px] font-bold shadow-lg pointer-events-none whitespace-nowrap ${
                    project.showTitleOverlay !== false && (project.title || project.subtitle)
                      ? 'top-11'
                      : 'top-2'
                  }`}
                >
                  แตะตำแหน่งบนภาพซูมเพื่อปักจุดวัด
                </div>
              )}

              {/* Friendly blank-start action button when 0 markers exist */}
              {orderedMarkers.length === 0 && !isPlacementMode && (
                <button
                  type="button"
                  data-marker-interactive="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    onTogglePlacementMode();
                  }}
                  className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500 text-slate-950 font-semibold text-xs shadow-lg hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  แตะเพื่อปักจุดมาร์กแรก
                </button>
              )}

              {/* Subtle top/bottom vignette */}
              <div className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/70 via-black/30 to-transparent pointer-events-none z-10" />
              <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/70 to-transparent pointer-events-none z-10" />

              {/* Canonical 16:9 stage centered inside the full-height zoom frame (overflow-visible so zoomed pixels fill top-to-bottom!) */}
              <div
                ref={canonicalZoomRef}
                className="relative aspect-video shrink-0 overflow-visible"
                style={{
                  width: zoomContainerSize.w / Math.max(1, zoomContainerSize.h) <= 16 / 9 ? '100%' : 'auto',
                  height: zoomContainerSize.w / Math.max(1, zoomContainerSize.h) > 16 / 9 ? '100%' : 'auto',
                }}
              >
                {/* Multi-touch Zoomable & Rotatable media layer (markers stay LOCKED to exact image pixels!) */}
                <div
                  className="w-full h-full will-change-transform pointer-events-none"
                  style={{
                    transform: `rotate(${rightViewRot}deg)`,
                    transformOrigin: 'center center',
                  }}
                >
                  <div
                    className="w-full h-full will-change-transform pointer-events-none"
                    style={{
                      transform: zoomCam.cssTransform,
                      transformOrigin: '0 0',
                    }}
                  >
                    {renderBaseMedia(false)}
                  </div>
                </div>

              {/* Vector Arrow Shafts & Arrowheads */}
              <svg
                viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none z-10"
                aria-hidden="true"
              >
                {orderedMarkers.map((m) => {
                  const isVisibleNow = isPlaying
                    ? isMarkerTopVisibleAt(m, currentTime, project.duration)
                    : isMarkerVisibleAt(m, currentTime, project.duration);
                  const isSelected = selectedMarkerId === m.id;
                  const isEditing = editingMarkerId === m.id;
                  if (activeFilteredId !== null && m.id !== activeFilteredId) return null;
                  if (activeFilteredId === null && !isVisibleNow && !(!isPlaying && isSelected) && !isEditing) {
                    return null;
                  }

                  const eff = getEffectiveMarkerCoords(m, mt, mediaAspect);
                  const pTipBase = projectPointToCamera(eff.x, eff.y, zoomCam);
                  const pTip = rotateViewportPoint(pTipBase.x, pTipBase.y, rightViewRot, 16 / 9);
                  const pLblBase = projectPointToCamera(eff.labelX, eff.labelY, zoomCam);
                  const pLblRot = rotateViewportPoint(pLblBase.x, pLblBase.y, rightViewRot, 16 / 9);
                  const isDraggingThisLabel =
                    draggingTarget?.id === m.id && draggingTarget.part === 'label';
                  const pLbl = isDraggingThisLabel
                    ? pLblRot
                    : clampReadoutToViewport(
                        pLblRot.x,
                        pLblRot.y,
                        zoomCam,
                        project.calloutStyle
                      );
                  const style: MarkerPointerStyle = m.markerStyle ?? DEFAULT_MARKER_STYLE;
                  const mSize = Math.max(0.35, Math.min(2.0, m.markerSize ?? DEFAULT_MARKER_SIZE));
                  const cScale = Math.max(0.45, Math.min(1.5, m.calloutScale ?? DEFAULT_CALLOUT_SCALE));
                  const startPad = project.calloutStyle === 'circle' ? 30 * cScale : 12;
                  const endPad = getEndPad(style, mSize);
                  const seg = getShaftSegment(pLbl.x, pLbl.y, pTip.x, pTip.y, startPad, endPad);
                  const strokeW = Math.max(1.2, 2.5 * Math.min(1.4, Math.max(0.5, mSize)));

                  return (
                    <g key={`zm-arr-${m.id}`} style={{ opacity: isVisibleNow ? 1 : 0.78 }}>
                      {seg && (
                        <>
                          {!isPlacementMode && (
                            <line
                              data-marker-interactive="true"
                              x1={seg.sx}
                              y1={seg.sy}
                              x2={seg.ex}
                              y2={seg.ey}
                              stroke="transparent"
                              strokeWidth={18}
                              strokeLinecap="round"
                              style={{ pointerEvents: 'stroke', cursor: 'move' }}
                              onPointerDown={(e) => {
                                if (e.pointerType === 'mouse' && e.button !== 0) return;
                                e.stopPropagation();
                                beginMarkerDrag(e.clientX, e.clientY, m, 'tip');
                              }}
                            />
                          )}
                          <line
                            x1={seg.sx}
                            y1={seg.sy}
                            x2={seg.ex}
                            y2={seg.ey}
                            stroke="rgba(9,13,20,0.82)"
                            strokeWidth={strokeW + 2.2}
                            strokeLinecap="round"
                          />
                          <line
                            x1={seg.sx}
                            y1={seg.sy}
                            x2={seg.ex}
                            y2={seg.ey}
                            stroke={m.color}
                            strokeWidth={strokeW}
                            strokeLinecap="round"
                            strokeDasharray={!isVisibleNow ? '5 4' : undefined}
                          />
                        </>
                      )}
                      {(style === 'arrow' || style === 'triangle') && (
                        <polygon
                          data-marker-interactive="true"
                          points={computeArrowPolygonPoints(
                            pTip.x,
                            pTip.y,
                            pLbl.x,
                            pLbl.y,
                            style,
                            mSize
                          )}
                          fill={m.color}
                          stroke="#0B0F17"
                          strokeWidth={Math.max(1, 1.8 * Math.min(1.2, mSize))}
                          strokeLinejoin="round"
                          style={{
                            pointerEvents: isPlacementMode ? 'none' : 'all',
                            cursor: 'move',
                          }}
                          onPointerDown={(e) => {
                            if (e.pointerType === 'mouse' && e.button !== 0) return;
                            e.stopPropagation();
                            beginMarkerDrag(e.clientX, e.clientY, m, 'tip');
                          }}
                        />
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Draggable Pointer Tips & Readout Circles/Cards inside RIGHT Zoom View */}
              {orderedMarkers.map((marker, idx) => {
                const seqNum = idx + 1;
                const isVisibleNow = isPlaying
                  ? isMarkerTopVisibleAt(marker, currentTime, project.duration)
                  : isMarkerVisibleAt(marker, currentTime, project.duration);
                const isSelected = selectedMarkerId === marker.id;
                const isEditing = editingMarkerId === marker.id;
                const isLatest = latestVisibleId === marker.id;
                if (activeFilteredId !== null && marker.id !== activeFilteredId) return null;
                if (activeFilteredId === null && !isVisibleNow && !(!isPlaying && isSelected) && !isEditing) {
                  return null;
                }

                const eff = getEffectiveMarkerCoords(marker, mt, mediaAspect);
                const pTipBase = projectPointToCamera(eff.x, eff.y, zoomCam);
                const pTip = rotateViewportPoint(pTipBase.x, pTipBase.y, rightViewRot, 16 / 9);
                const pLblBase = projectPointToCamera(eff.labelX, eff.labelY, zoomCam);
                const pLblRot = rotateViewportPoint(pLblBase.x, pLblBase.y, rightViewRot, 16 / 9);
                const isDraggingThisLabel =
                  draggingTarget?.id === marker.id && draggingTarget.part === 'label';
                const pLbl = isDraggingThisLabel
                  ? pLblRot
                  : clampReadoutToViewport(
                      pLblRot.x,
                      pLblRot.y,
                      zoomCam,
                      project.calloutStyle
                    );
                const style: MarkerPointerStyle = marker.markerStyle ?? DEFAULT_MARKER_STYLE;
                const mSize = Math.max(0.35, Math.min(2.0, marker.markerSize ?? DEFAULT_MARKER_SIZE));
                const cScale = Math.max(0.45, Math.min(1.5, marker.calloutScale ?? DEFAULT_CALLOUT_SCALE));
                const valLen = (marker.value || '').length;
                const valSizeClass =
                  valLen >= 6 ? 'text-[11px]' : valLen >= 5 ? 'text-[13px]' : 'text-[15px]';

                return (
                  <div
                    key={`zm-m-${marker.id}`}
                    style={{ opacity: isVisibleNow ? 1 : 0.8 }}
                    className={isPlacementMode ? 'pointer-events-none' : ''}
                  >
                    {/* Precision Pointer Tip (arrow tip has hollow dashed circle "วงกลมไข่ปลา", NO white dot) */}
                    <div
                      className={`absolute ${isSelected ? 'z-30' : 'z-20'}`}
                      style={{ left: `${pTip.x}%`, top: `${pTip.y}%` }}
                    >
                      <div
                        data-marker-interactive="true"
                        role="button"
                        tabIndex={0}
                        onPointerDown={(e) => {
                          if (e.pointerType === 'mouse' && e.button !== 0) return;
                          e.stopPropagation();
                          beginMarkerDrag(e.clientX, e.clientY, marker, 'tip');
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectMarker(marker.id);
                        }}
                        title={`ลากปลายจุดวัดที่ ${seqNum} บนภาพซูม`}
                        className="absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center cursor-move touch-none"
                      >
                        {(style === 'arrow' || style === 'triangle') && (
                          <span
                            className="absolute rounded-full border-2 border-dashed pointer-events-none"
                            style={{
                              width: `${Math.max(16, 26 * mSize)}px`,
                              height: `${Math.max(16, 26 * mSize)}px`,
                              borderColor: marker.color,
                              boxShadow: '0 0 0 1px rgba(11,15,23,0.75)',
                            }}
                          />
                        )}
                        {style === 'crosshair' && (
                          <svg
                            width={Math.max(10, 26 * mSize)}
                            height={Math.max(10, 26 * mSize)}
                            viewBox="-14 -14 28 28"
                            className="pointer-events-none"
                          >
                            <circle r="7.5" fill="none" stroke="#0B0F17" strokeWidth="3.6" />
                            <line x1="-12" y1="0" x2="12" y2="0" stroke="#0B0F17" strokeWidth="3.6" />
                            <line x1="0" y1="-12" x2="0" y2="12" stroke="#0B0F17" strokeWidth="3.6" />
                            <circle r="7.5" fill="none" stroke={marker.color} strokeWidth="2" />
                            <line x1="-12" y1="0" x2="12" y2="0" stroke={marker.color} strokeWidth="2" />
                            <line x1="0" y1="-12" x2="0" y2="12" stroke={marker.color} strokeWidth="2" />
                          </svg>
                        )}
                        {style === 'pin' && (
                          <svg
                            width={Math.max(10, 24 * mSize)}
                            height={Math.max(12, 28 * mSize)}
                            viewBox="-10 -26 20 28"
                            style={{ transform: 'translateY(-44%)' }}
                            className="pointer-events-none"
                          >
                            <path
                              d="M0,0 L-5.5,-13 A7,7 0 1,1 5.5,-13 Z"
                              fill={marker.color}
                              stroke="#0B0F17"
                              strokeWidth="2"
                            />
                            <circle cx="0" cy="-16.5" r="2.6" fill="#0B0F17" />
                          </svg>
                        )}
                        {style === 'dot' && (
                          <span
                            className="rounded-full border border-[#0B0F17] pointer-events-none"
                            style={{
                              width: `${Math.max(6, 13 * mSize)}px`,
                              height: `${Math.max(6, 13 * mSize)}px`,
                              backgroundColor: marker.color,
                            }}
                          />
                        )}
                      </div>
                    </div>

                    {/* Measurement Circle or Full Card */}
                    <div
                      className={`absolute ${isEditing || isSelected ? 'z-30' : 'z-20'}`}
                      style={{ left: `${pLbl.x}%`, top: `${pLbl.y}%` }}
                    >
                      <div
                        className="relative"
                        style={{
                          transform: `translate(-50%, -50%) scale(${cScale})`,
                          transformOrigin: 'center center',
                        }}
                      >
                        {project.calloutStyle === 'circle' ? (
                          <div
                            data-marker-interactive="true"
                            onPointerDown={(e) => {
                              if (e.pointerType === 'mouse' && e.button !== 0) return;
                              e.stopPropagation();
                              beginMarkerDrag(e.clientX, e.clientY, marker, 'label');
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setTimingPopupMarkerId(null);
                              onSelectMarker(marker.id);
                              onStartEditMarker(marker.id);
                            }}
                            onClick={(e) => e.stopPropagation()}
                            title="ลากย้ายวงกลมผลวัดได้อิสระ · แตะตั้งเวลาซูม · ดับเบิลคลิกพิมพ์ค่า"
                            className={`relative rounded-full flex flex-col items-center justify-center bg-[#090D14]/94 backdrop-blur-sm border-[3px] shadow-xl select-none touch-none cursor-grab active:cursor-grabbing ${
                              isLatest ? 'w-[74px] h-[74px]' : 'w-[66px] h-[66px]'
                            } ${isSelected ? 'ring-2 ring-white/80' : ''}`}
                            style={{ borderColor: marker.color }}
                          >
                            <span
                              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center font-mono text-[10px] font-bold text-slate-950 border-2 border-[#0B0F17] pointer-events-none"
                              style={{ backgroundColor: marker.color }}
                            >
                              {seqNum}
                            </span>

                            {isEditing ? (
                              <input
                                ref={inlineInputRef}
                                type="text"
                                inputMode="decimal"
                                maxLength={8}
                                value={marker.value}
                                onChange={(e) => onUpdateMarkerValue(marker.id, e.target.value)}
                                onBlur={onEndEditMarker}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === 'Escape') {
                                    e.preventDefault();
                                    onEndEditMarker();
                                  }
                                  e.stopPropagation();
                                }}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  beginMarkerDrag(e.clientX, e.clientY, marker, 'label', true);
                                }}
                                className="w-[50px] bg-transparent text-center font-mono text-sm font-bold text-white border-b border-amber-400 focus:outline-none tabular-nums"
                                placeholder="0.00"
                              />
                            ) : (
                              <span
                                className={`font-mono font-bold text-white leading-none tabular-nums pointer-events-none ${valSizeClass}`}
                              >
                                {marker.value || '0'}
                              </span>
                            )}
                            <span
                              className="font-mono text-[9px] font-semibold leading-none mt-1 truncate max-w-[54px] pointer-events-none"
                              style={{ color: marker.color }}
                            >
                              {marker.unit}
                            </span>
                          </div>
                        ) : (
                          <div
                            data-marker-interactive="true"
                            onPointerDown={(e) => {
                              if (e.pointerType === 'mouse' && e.button !== 0) return;
                              e.stopPropagation();
                              beginMarkerDrag(e.clientX, e.clientY, marker, 'label');
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              onSelectMarker(marker.id);
                              onStartEditMarker(marker.id);
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className="w-[186px] rounded-lg bg-[#0B0F17]/94 backdrop-blur-sm px-3 py-2 border shadow-xl cursor-grab active:cursor-grabbing select-none touch-none"
                            style={{ borderColor: isSelected ? '#F8FAFC' : marker.color }}
                          >
                            <div className="text-[10px] text-slate-300 font-medium truncate">
                              จุดที่ {seqNum} · {marker.label}
                            </div>
                            <div className="flex items-baseline gap-1.5 mt-1">
                              {isEditing ? (
                                <input
                                  ref={inlineInputRef}
                                  type="text"
                                  inputMode="decimal"
                                  maxLength={8}
                                  value={marker.value}
                                  onChange={(e) => onUpdateMarkerValue(marker.id, e.target.value)}
                                  onBlur={onEndEditMarker}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === 'Escape') {
                                      e.preventDefault();
                                      onEndEditMarker();
                                    }
                                    e.stopPropagation();
                                  }}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    beginMarkerDrag(e.clientX, e.clientY, marker, 'label', true);
                                  }}
                                  className="w-20 bg-transparent font-mono text-lg font-bold text-white border-b border-amber-400 focus:outline-none tabular-nums"
                                />
                              ) : (
                                <span className="font-mono text-lg font-bold text-white tabular-nums">
                                  {marker.value || '0.0'}
                                </span>
                              )}
                              <span
                                className="font-mono text-[11px] font-semibold"
                                style={{ color: marker.color }}
                              >
                                {marker.unit}
                              </span>
                            </div>
                            {marker.waveform !== 'none' && (
                              <div className="mt-1">
                                <WaveformMini
                                  waveform={marker.waveform}
                                  color={marker.color}
                                  phase={currentTime}
                                  height={20}
                                />
                              </div>
                            )}
                          </div>
                        )}
                        {marker.insetMedia && (
                          <InsetMediaFrame
                            inset={marker.insetMedia}
                            color={marker.color}
                            isSelected={isSelected}
                            isPlaying={isPlaying}
                            interactive={!isPlacementMode}
                            parentScale={cScale}
                            baseOffsetY={
                              project.calloutStyle === 'circle'
                                ? (isLatest ? 37 : 33) + 8
                                : (40 + (marker.waveform !== 'none' ? 14 : 0)) + 8
                            }
                            onSelect={() => onSelectMarker(marker.id)}
                            onUpdate={(patch) => onUpdateInsetMedia(marker.id, patch)}
                            onOpenEditor={() => {
                              onSelectMarker(marker.id);
                              setTimingPopupMarkerId(marker.id);
                            }}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              </div>

              {/* Zoom Magnification Badge */}
              <div className="absolute top-2 right-2.5 z-20 px-2 py-0.5 rounded bg-[#090D14]/85 border border-cyan-500/50 font-mono text-[10px] font-bold text-cyan-300 pointer-events-none">
                ZOOM {zoomCam.scale.toFixed(1)}×
              </div>

              {/* Embedded bottom progress bar inside zoom stage */}
              {project.showTimelineBar && (
                <div className="absolute inset-x-3 bottom-2 flex items-center gap-2 pointer-events-none z-20">
                  <div className="relative flex-1 h-1 rounded-full bg-white/25 overflow-hidden">
                    <div
                      className="absolute inset-y-0 left-0 bg-amber-400 rounded-full"
                      style={{
                        width: `${Math.max(0, Math.min(100, (currentTime / project.duration) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className="font-mono text-[10px] font-medium text-slate-100 tabular-nums">
                    {formatTimecode(currentTime)} / {formatTimecode(project.duration)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Unified Single-Marker Editor Popup (edit value/unit, move tip/circle, start time, display/zoom duration) */}
        {(() => {
          const popupMarker = timingPopupMarkerId
            ? orderedMarkers.find((m) => m.id === timingPopupMarkerId) ?? null
            : null;
          if (!popupMarker) return null;
          const popupSeq = orderedMarkers.findIndex((m) => m.id === popupMarker.id) + 1;
          const popupEff = getEffectiveMarkerCoords(popupMarker, mt, mediaAspect);
          const isPopupFiltered = activeFilteredId === popupMarker.id;
          const maxAppear = Math.max(0, Number((project.duration - 0.5).toFixed(1)));
          const maxDur = Math.max(
            0.5,
            Number((project.duration - popupMarker.appearTime).toFixed(1))
          );
          const curDur = Number(
            Math.max(0.5, Math.min(maxDur, popupMarker.displayDuration ?? 3.5)).toFixed(1)
          );
          const endSec = Math.min(project.duration, popupMarker.appearTime + curDur);
          const curTr = popupMarker.zoomFocus?.transitionSec ?? 0.45;
          const activeX = popupEditPart === 'tip' ? popupEff.x : popupEff.labelX;
          const activeY = popupEditPart === 'tip' ? popupEff.y : popupEff.labelY;

          const applyDurationBoth = (nextVal: number) => {
            const clamped = Number(Math.max(0.5, Math.min(maxDur, nextVal)).toFixed(1));
            onUpdateMarkerDisplayDuration(popupMarker.id, clamped);
            const base =
              popupMarker.zoomFocus ??
              createDefaultZoomFocus(
                popupMarker.x,
                popupMarker.y,
                clamped,
                popupMarker.tipAnchor
              );
            onUpdateMarkerZoom(popupMarker.id, { ...base, enabled: true, duration: clamped });
          };
          const applyTransition = (sec: number) => {
            const base =
              popupMarker.zoomFocus ??
              createDefaultZoomFocus(
                popupMarker.x,
                popupMarker.y,
                curDur,
                popupMarker.tipAnchor
              );
            onUpdateMarkerZoom(popupMarker.id, { ...base, enabled: true, transitionSec: sec });
          };
          const nudgeActivePart = (dx: number, dy: number) => {
            const nx = clampPct(activeX + dx, 1, 99);
            const ny = clampPct(activeY + dy, 1, 99);
            onMoveMarkerPart(popupMarker.id, popupEditPart, nx, ny);
          };
          const commonUnits = [
            'V DC',
            'mV DC',
            'V AC',
            'mV AC',
            'mA',
            'A',
            'Ω',
            'kΩ',
            'MΩ',
            'W',
            'Hz',
            'kHz',
            'MHz',
            '% Duty',
            'mVpp',
            '°C',
            'V',
          ];
          const unitOptions = commonUnits.includes(popupMarker.unit)
            ? commonUnits
            : [popupMarker.unit, ...commonUnits];

          const barLeftPct = (popupMarker.appearTime / Math.max(0.1, project.duration)) * 100;
          const barWidthPct = ((endSec - popupMarker.appearTime) / Math.max(0.1, project.duration)) * 100;

          return (
            <div
              data-marker-interactive="true"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute right-2 sm:right-3 bottom-12 sm:bottom-14 z-50 w-[min(350px,calc(100%-16px))] max-h-[68%] overflow-y-auto rounded-xl bg-[#0D121C]/96 backdrop-blur-md border border-slate-700/90 shadow-2xl p-3 space-y-2.5"
            >
              {/* Popup Header + Quick Filter Lock Toggle */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-5 h-5 rounded-full flex items-center justify-center font-mono text-[10px] font-bold text-slate-950 shrink-0"
                    style={{ backgroundColor: popupMarker.color }}
                  >
                    {popupSeq}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      แก้ไขจุดที่ {popupSeq} · {popupMarker.label}
                    </div>
                    <div className="font-mono text-[10px] text-amber-300 tabular-nums">
                      {popupMarker.appearTime.toFixed(1)}วิ → {endSec.toFixed(1)}วิ ({curDur.toFixed(1)}วิ)
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setFilteredMarkerId(isPopupFiltered ? null : popupMarker.id)
                    }
                    title={
                      isPopupFiltered
                        ? 'แสดงจุดมาร์คทั้งหมดอีกครั้ง'
                        : 'กรองซ่อนจุดอื่นชั่วคราวเพื่อแก้เฉพาะจุดนี้'
                    }
                    className={`h-6 px-1.5 rounded-lg inline-flex items-center gap-1 text-[10px] font-medium border cursor-pointer ${
                      isPopupFiltered
                        ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    <Filter className="w-3 h-3" />
                    {isPopupFiltered ? 'เฉพาะจุดนี้' : 'กรอง'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimingPopupMarkerId(null)}
                    aria-label="ปิดหน้าต่างแก้ไข"
                    className="w-6 h-6 rounded-lg bg-slate-800 hover:bg-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* 1. Measurement Value & Unit Input */}
              <div className="rounded-lg bg-[#090D14] border border-slate-800 p-2 space-y-1">
                <label className="block text-[10px] font-medium text-slate-400">
                  พิมพ์ค่าผลการวัด
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    maxLength={8}
                    value={popupMarker.value}
                    onChange={(e) => onUpdateMarkerValue(popupMarker.id, e.target.value)}
                    placeholder="0.00"
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-slate-900 border border-slate-700 focus:border-amber-400 focus:outline-none font-mono text-sm font-bold text-white tabular-nums"
                  />
                  <select
                    value={popupMarker.unit}
                    onChange={(e) => onUpdateMarkerUnit(popupMarker.id, e.target.value)}
                    aria-label="เลือกหน่วยวัด"
                    className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 focus:border-amber-400 focus:outline-none font-mono text-xs font-semibold text-amber-300 cursor-pointer"
                  >
                    {unitOptions.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 1.5 Measurement Result Image / Video Attachment (pinch-to-zoom resizable!) */}
              <div className="rounded-lg bg-[#090D14] border border-slate-800 p-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium text-slate-300 inline-flex items-center gap-1">
                    <ImagePlus className="w-3 h-3 text-cyan-400" />
                    รูป/วิดีโอที่ผลการวัด
                  </span>
                  {popupMarker.insetMedia && (
                    <button
                      type="button"
                      onClick={() => onRemoveInsetMedia(popupMarker.id)}
                      className="inline-flex items-center gap-0.5 text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      นำออก
                    </button>
                  )}
                </div>

                {popupMarker.insetMedia ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <div className="w-12 h-9 rounded overflow-hidden border border-slate-700 bg-slate-950 shrink-0">
                        {popupMarker.insetMedia.kind === 'video' ? (
                          <video
                            src={popupMarker.insetMedia.src}
                            muted
                            playsInline
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <img
                            src={popupMarker.insetMedia.src}
                            alt={popupMarker.insetMedia.name}
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <span className="flex-1 min-w-0 text-[10px] text-slate-200 truncate">
                        {popupMarker.insetMedia.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          insetUploadTargetIdRef.current = popupMarker.id;
                          insetUploadInputRef.current?.click();
                        }}
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-amber-300 font-medium cursor-pointer shrink-0"
                      >
                        เปลี่ยน
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-slate-400 whitespace-nowrap">ขนาด</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateInsetMedia(popupMarker.id, {
                            scale: clampInsetScale(
                              (popupMarker.insetMedia?.scale ?? DEFAULT_INSET_SCALE) - 0.15
                            ),
                          })
                        }
                        className="w-5 h-5 rounded bg-slate-900 border border-slate-700 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
                      >
                        <Minus className="w-2.5 h-2.5" />
                      </button>
                      <input
                        type="range"
                        min={MIN_INSET_SCALE}
                        max={MAX_INSET_SCALE}
                        step={0.05}
                        value={clampInsetScale(popupMarker.insetMedia.scale)}
                        onChange={(e) =>
                          onUpdateInsetMedia(popupMarker.id, {
                            scale: Number(e.target.value),
                          })
                        }
                        aria-label="ปรับขนาดรูปหรือวิดีโอที่ผลการวัด"
                        className="studio-slider flex-1"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateInsetMedia(popupMarker.id, {
                            scale: clampInsetScale(
                              (popupMarker.insetMedia?.scale ?? DEFAULT_INSET_SCALE) + 0.15
                            ),
                          })
                        }
                        className="w-5 h-5 rounded bg-slate-900 border border-slate-700 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
                      >
                        <Plus className="w-2.5 h-2.5" />
                      </button>
                      <span className="font-mono text-[10px] font-semibold text-amber-300 w-9 text-right tabular-nums shrink-0">
                        {clampInsetScale(popupMarker.insetMedia.scale).toFixed(1)}×
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[9px] text-slate-400">
                      <span>แตะถ่าง/หุบ 2 นิ้วบนภาพเพื่อปรับขนาดได้อิสระ</span>
                      {((popupMarker.insetMedia.offsetX ?? 0) !== 0 ||
                        (popupMarker.insetMedia.offsetY ?? 0) !== 0) && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateInsetMedia(popupMarker.id, { offsetX: 0, offsetY: 0 })
                          }
                          className="text-cyan-300 hover:text-cyan-200 whitespace-nowrap cursor-pointer"
                        >
                          รีเซ็ตตำแหน่ง
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      insetUploadTargetIdRef.current = popupMarker.id;
                      insetUploadInputRef.current?.click();
                    }}
                    className="w-full h-8 rounded-md border border-dashed border-slate-700 hover:border-cyan-400/70 bg-slate-900/70 text-[11px] font-medium text-slate-200 hover:text-cyan-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-cyan-400" />
                    แทรกรูปภาพ หรือวิดีโอที่ผลการวัด
                  </button>
                )}
              </div>

              {/* 2. Move Marker Tip / Result Circle Position (D-pad + live coords) */}
              <div className="rounded-lg bg-[#090D14] border border-slate-800 p-2 space-y-2">
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-slate-900 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setPopupEditPart('tip')}
                    className={`h-6 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                      popupEditPart === 'tip'
                        ? 'bg-cyan-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    เลื่อนจุดมาร์ค
                  </button>
                  <button
                    type="button"
                    onClick={() => setPopupEditPart('label')}
                    className={`h-6 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                      popupEditPart === 'label'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    เลื่อนวงกลมผลวัด
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  {/* Compact D-Pad */}
                  <div className="grid grid-cols-3 gap-1 w-[92px] shrink-0">
                    <span />
                    <button
                      type="button"
                      onClick={() => nudgeActivePart(0, -popupNudgeStep)}
                      aria-label="เลื่อนขึ้น"
                      className="h-7 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 inline-flex items-center justify-center text-white cursor-pointer active:scale-95"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <span />
                    <button
                      type="button"
                      onClick={() => nudgeActivePart(-popupNudgeStep, 0)}
                      aria-label="เลื่อนซ้าย"
                      className="h-7 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 inline-flex items-center justify-center text-white cursor-pointer active:scale-95"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeActivePart(0, popupNudgeStep)}
                      aria-label="เลื่อนลง"
                      className="h-7 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 inline-flex items-center justify-center text-white cursor-pointer active:scale-95"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeActivePart(popupNudgeStep, 0)}
                      aria-label="เลื่อนขวา"
                      className="h-7 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 inline-flex items-center justify-center text-white cursor-pointer active:scale-95"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Step size & Live Position */}
                  <div className="flex-1 space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-400">ระยะขยับ</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        X {activeX.toFixed(1)}% · Y {activeY.toFixed(1)}%
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {[0.5, 1.0, 3.0].map((step) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() => setPopupNudgeStep(step)}
                          className={`py-1 rounded font-mono text-[10px] border cursor-pointer tabular-nums ${
                            popupNudgeStep === step
                              ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 font-semibold'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {step}%
                        </button>
                      ))}
                    </div>
                    <p className="text-[9px] text-slate-500 leading-tight">
                      กดปุ่มลูกศรเพื่อขยับละเอียด หรือลากบนภาพได้อิสระ
                    </p>
                  </div>
                </div>
              </div>

              {/* 3. Mini visual timing window bar */}
              <div className="relative h-2 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                <div
                  className="absolute inset-y-0 rounded-full"
                  style={{
                    left: `${Math.max(0, Math.min(100, barLeftPct))}%`,
                    width: `${Math.max(2, Math.min(100 - barLeftPct, barWidthPct))}%`,
                    backgroundColor: popupMarker.color,
                  }}
                />
              </div>

              {/* Start Time (appearTime) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">เริ่มเล่นที่เวลา</span>
                  <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                    {popupMarker.appearTime.toFixed(1)} วิ
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMarkerAppearTime(popupMarker.id, popupMarker.appearTime - 0.5)
                    }
                    disabled={popupMarker.appearTime <= 0}
                    className="w-6 h-6 rounded bg-slate-900 border border-slate-700 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer shrink-0"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={maxAppear}
                    step={0.1}
                    value={Math.min(maxAppear, popupMarker.appearTime)}
                    onChange={(e) =>
                      onUpdateMarkerAppearTime(popupMarker.id, Number(e.target.value))
                    }
                    className="studio-slider flex-1"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMarkerAppearTime(popupMarker.id, popupMarker.appearTime + 0.5)
                    }
                    disabled={popupMarker.appearTime >= maxAppear}
                    className="w-6 h-6 rounded bg-slate-900 border border-slate-700 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Duration (displayDuration + zoomFocus.duration synced) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">ระยะเวลาแสดงผลการวัด / ซูม</span>
                  <span className="font-mono font-semibold text-amber-300 tabular-nums">
                    {curDur.toFixed(1)} วิ
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyDurationBoth(curDur - 0.5)}
                    disabled={curDur <= 0.5}
                    className="w-6 h-6 rounded bg-slate-900 border border-slate-700 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer shrink-0"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min={0.5}
                    max={maxDur}
                    step={0.1}
                    value={curDur}
                    onChange={(e) => applyDurationBoth(Number(e.target.value))}
                    className="studio-slider flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => applyDurationBoth(curDur + 0.5)}
                    disabled={curDur >= maxDur}
                    className="w-6 h-6 rounded bg-slate-900 border border-slate-700 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 disabled:opacity-30 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
                <div className="grid grid-cols-6 gap-1 pt-0.5">
                  {[1.5, 2, 3, 4, 5, 8].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      disabled={sec > maxDur + 0.05}
                      onClick={() => applyDurationBoth(sec)}
                      className={`py-1 rounded font-mono text-[10px] border cursor-pointer disabled:opacity-25 tabular-nums ${
                        Math.abs(curDur - sec) < 0.15
                          ? 'bg-amber-500/25 border-amber-400/70 text-amber-200 font-semibold'
                          : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {sec}วิ
                    </button>
                  ))}
                </div>
              </div>

              {/* Zoom Transition Speed */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[10px] text-slate-400 whitespace-nowrap">ความเร็วเข้าซูม</span>
                <div className="inline-flex gap-1">
                  {[
                    { sec: 0.2, label: 'เร็ว' },
                    { sec: 0.45, label: 'ปกติ' },
                    { sec: 0.8, label: 'นุ่ม' },
                  ].map((opt) => (
                    <button
                      key={opt.sec}
                      type="button"
                      onClick={() => applyTransition(opt.sec)}
                      className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer ${
                        Math.abs(curTr - opt.sec) < 0.1
                          ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 font-semibold'
                          : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-2 pt-1.5 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setTimingPopupMarkerId(null);
                    onTestMarkerZoom(popupMarker.id);
                  }}
                  className="flex-1 h-8 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  ทดสอบจุดนี้
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimingPopupMarkerId(null);
                    onOpenMenu();
                  }}
                  className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  ตั้งค่าละเอียด
                </button>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Bottom Transport & Playback Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800/80 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-slate-100 text-slate-950 font-semibold text-sm hover:bg-white cursor-pointer whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            {isPlaying ? 'หยุด' : 'เล่น'}
          </button>

          <button
            type="button"
            onClick={onRestart}
            title="กลับไปวินาทีที่ 0"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <div className="ml-1 font-mono text-sm tabular-nums text-slate-300 whitespace-nowrap">
            <span className="text-slate-50 font-semibold">{formatTimecode(currentTime)}</span>
            <span className="text-slate-600 mx-1">/</span>
            <span>{formatTimecode(project.duration)}</span>
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-400 whitespace-nowrap">
          <span>ถ่าง 2 นิ้วซูม/หมุนภาพบน · แก้เวลาคลิปได้ที่ &ldquo;เมนู &gt; ตั้งค่า/เวลา&rdquo;</span>
        </div>
      </div>
      {/* Hidden file input for attaching photo/video directly from the single-marker popup */}
      <input
        ref={insetUploadInputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = insetUploadTargetIdRef.current;
          if (file && targetId) {
            onUploadInsetMedia(targetId, file);
          }
          e.target.value = '';
        }}
      />
    </section>
  );
}
