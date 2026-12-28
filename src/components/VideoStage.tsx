import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Clock,
  Crosshair,
  Film,
  Focus,
  Hand,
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
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DashedLineAnnotation,
  InsetMedia,
  MarkerPointerStyle,
  MarkerPoint,
  MarkerZoomFocus,
  MediaTransform,
  StudioProject,
  TextBoxAnnotation,
} from '../types';
import {
  DEFAULT_CALLOUT_SCALE,
  DEFAULT_MARKER_SIZE,
  DEFAULT_MARKER_STYLE,
  DEFAULT_MAX_MARKERS,
  DEFAULT_MEDIA_TRANSFORM,
  DEFAULT_ZOOM_BOX_WIDTH,
  MAX_DURATION,
  MAX_MARKERS_LIMIT,
  MIN_DURATION,
  MIN_MARKERS,
  clampMaxMarkers,
  computeInsetBoxSize,
  createDefaultZoomFocus,
  formatTimecode,
  getMarkerEndTime,
  getRectEdgePoint,
  hexToRgba,
  isAnnotationVisibleAt,
  isMarkerVisibleAt,
  sortMarkersByTime,
} from '../types';
import { getEffectiveDashedLinePoints, getEffectiveMarkerCoords, stagePctToMediaAnchor } from '../utils/mediaCoords';
import {
  IDENTITY_ZOOM_CAMERA,
  boxWidthToMagnification,
  clampReadoutToViewport,
  clampZoomBoxWidth,
  computeZoomCameraState,
  getEffectiveZoomBox,
  magnificationToBoxWidth,
  projectPointToCamera,
} from '../utils/zoomCamera';
import {
  SVG_H,
  SVG_W,
  computeArrowPolygonPoints,
  getEndPad,
  getShaftSegment,
} from '../utils/pointerGeometry';
import { WaveformMini } from './WaveformMini';
import { InsetMediaFrame } from './InsetMediaFrame';

interface VideoStageProps {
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
  onUpdateMarkerDisplayDuration: (id: string, displayDuration: number) => void;
  onMoveMarkerPart: (id: string, part: 'tip' | 'label', x: number, y: number) => void;
  onToggleMarkerLock: (id: string) => void;
  onDeleteMarker: (id: string) => void;
  onUpdateMediaTransform: (patch: Partial<MediaTransform>) => void;
  onResetMediaTransform: () => void;
  onUploadMedia: (file: File) => void;
  onVideoMetadataLoaded: (duration: number) => void;
  onOpenPreview: () => void;
  onTriggerUpload: () => void;
  zoomEditMarkerId: string | null;
  onToggleZoomEdit: (markerId: string | null) => void;
  onUpdateMarkerZoom: (id: string, patch: Partial<MarkerZoomFocus>) => void;
  onTestMarkerZoom: (id: string) => void;
  onUpdateInsetMedia: (markerId: string, patch: Partial<InsetMedia>) => void;
  onUpdateTextBox?: (id: string, patch: Partial<TextBoxAnnotation>) => void;
  onUpdateDashedLine?: (id: string, patch: Partial<DashedLineAnnotation>) => void;
}

export function VideoStage({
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
  onUpdateMarkerDisplayDuration,
  onMoveMarkerPart,
  onToggleMarkerLock,
  onDeleteMarker,
  onUpdateMediaTransform,
  onResetMediaTransform,
  onUploadMedia,
  onVideoMetadataLoaded,
  onOpenPreview,
  onTriggerUpload,
  zoomEditMarkerId,
  onToggleZoomEdit,
  onUpdateMarkerZoom,
  onTestMarkerZoom,
  onUpdateInsetMedia,
}: VideoStageProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const mediaBoxRef = useRef<HTMLDivElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const mediaDragCleanupRef = useRef<(() => void) | null>(null);
  const zoomDragCleanupRef = useRef<(() => void) | null>(null);
  const panCleanupRef = useRef<(() => void) | null>(null);

  const onMoveMarkerPartRef = useRef(onMoveMarkerPart);
  const onSelectMarkerRef = useRef(onSelectMarker);
  const onEndEditMarkerRef = useRef(onEndEditMarker);
  const onUpdateMediaTransformRef = useRef(onUpdateMediaTransform);
  const onUpdateMarkerZoomRef = useRef(onUpdateMarkerZoom);

  onMoveMarkerPartRef.current = onMoveMarkerPart;
  onSelectMarkerRef.current = onSelectMarker;
  onEndEditMarkerRef.current = onEndEditMarker;
  onUpdateMediaTransformRef.current = onUpdateMediaTransform;
  onUpdateMarkerZoomRef.current = onUpdateMarkerZoom;

  const dragSessionRef = useRef<{
    id: string;
    part: 'tip' | 'label';
    startClientX: number;
    startClientY: number;
    offsetX: number;
    offsetY: number;
    moved: boolean;
    active: boolean;
  } | null>(null);

  const [draggingTarget, setDraggingTarget] = useState<{
    id: string;
    part: 'tip' | 'label';
    x: number;
    y: number;
  } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [hoverCoords, setHoverCoords] = useState<{ x: number; y: number } | null>(null);
  const [imgError, setImgError] = useState(false);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [isQuickDurationOpen, setIsQuickDurationOpen] = useState(false);
  const [isClipDurationOpen, setIsClipDurationOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const quickDurRef = useRef<HTMLDivElement>(null);
  const clipDurRef = useRef<HTMLDivElement>(null);

  // Direct image selection & transform state
  const [isMediaSelected, setIsMediaSelected] = useState(false);
  const [mediaAspect, setMediaAspect] = useState<number>(16 / 9);
  const [activeMediaDrag, setActiveMediaDrag] = useState<{
    mode: 'resize' | 'rotate' | 'move';
    scale?: number;
    rotation?: number;
    offsetX?: number;
    offsetY?: number;
  } | null>(null);
  const [activeZoomDrag, setActiveZoomDrag] = useState<{
    mode: 'move' | 'resize';
    x: number;
    y: number;
    boxWidthPct: number;
  } | null>(null);

  // Editor workspace zoom & pan state (does NOT alter exported video!)
  const [stageZoom, setStageZoom] = useState<number>(1);
  const [stagePan, setStagePan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanMode, setIsPanMode] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState<boolean>(false);

  const stageZoomRef = useRef(stageZoom);
  const stagePanRef = useRef(stagePan);
  const isMediaSelectedRef = useRef(isMediaSelected);
  const mtRef = useRef<MediaTransform>(project.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM);

  stageZoomRef.current = stageZoom;
  stagePanRef.current = stagePan;
  isMediaSelectedRef.current = isMediaSelected;
  mtRef.current = project.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;

  const clampPan = useCallback((px: number, py: number, zoom: number) => {
    if (zoom <= 1.001) return { x: 0, y: 0 };
    const stageEl = stageRef.current;
    const baseW = stageEl ? stageEl.offsetWidth : 800;
    const baseH = stageEl ? stageEl.offsetHeight : 450;
    const maxX = Math.max(80, (baseW * (zoom - 1)) / 2 + 120);
    const maxY = Math.max(60, (baseH * (zoom - 1)) / 2 + 100);
    return {
      x: Math.max(-maxX, Math.min(maxX, px)),
      y: Math.max(-maxY, Math.min(maxY, py)),
    };
  }, []);

  const zoomAtPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number) => {
      const nextZoom = Number(Math.max(1, Math.min(4, nextZoomRaw)).toFixed(2));
      const prevZoom = stageZoomRef.current;
      const prevPan = stagePanRef.current;
      if (nextZoom <= 1.001) {
        setStageZoom(1);
        setStagePan({ x: 0, y: 0 });
        setIsPanMode(false);
        return;
      }

      const vEl = viewportRef.current;
      if (vEl && clientX !== undefined && clientY !== undefined) {
        const rect = vEl.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const ratio = nextZoom / prevZoom;
        const rawX = (clientX - cx) * (1 - ratio) + prevPan.x * ratio;
        const rawY = (clientY - cy) * (1 - ratio) + prevPan.y * ratio;
        setStageZoom(nextZoom);
        setStagePan(clampPan(rawX, rawY, nextZoom));
      } else {
        const ratio = nextZoom / prevZoom;
        setStageZoom(nextZoom);
        setStagePan(clampPan(prevPan.x * ratio, prevPan.y * ratio, nextZoom));
      }
    },
    [clampPan]
  );

  const resetStageZoom = useCallback(() => {
    setStageZoom(1);
    setStagePan({ x: 0, y: 0 });
    setIsPanMode(false);
  }, []);

  // Close compact popovers on outside click / Escape / selection change
  useEffect(() => {
    setIsQuickDurationOpen(false);
  }, [selectedMarkerId]);

  useEffect(() => {
    if (!isAddMenuOpen && !isQuickDurationOpen && !isClipDurationOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (isAddMenuOpen && addMenuRef.current && target && !addMenuRef.current.contains(target)) {
        setIsAddMenuOpen(false);
      }
      if (isQuickDurationOpen && quickDurRef.current && target && !quickDurRef.current.contains(target)) {
        setIsQuickDurationOpen(false);
      }
      if (isClipDurationOpen && clipDurRef.current && target && !clipDurRef.current.contains(target)) {
        setIsClipDurationOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddMenuOpen(false);
        setIsQuickDurationOpen(false);
        setIsClipDurationOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isAddMenuOpen, isQuickDurationOpen, isClipDurationOpen]);

  // Clean up any active window drag listeners on unmount or when entering placement mode
  useEffect(() => {
    if (isPlacementMode) {
      setIsMediaSelected(false);
      setIsPanMode(false);
      setIsAddMenuOpen(false);
      if (dragCleanupRef.current) {
        dragCleanupRef.current();
        dragCleanupRef.current = null;
      }
      if (mediaDragCleanupRef.current) {
        mediaDragCleanupRef.current();
        mediaDragCleanupRef.current = null;
      }
    }
    return () => {
      if (dragCleanupRef.current) {
        dragCleanupRef.current();
        dragCleanupRef.current = null;
      }
      if (mediaDragCleanupRef.current) {
        mediaDragCleanupRef.current();
        mediaDragCleanupRef.current = null;
      }
      if (panCleanupRef.current) {
        panCleanupRef.current();
        panCleanupRef.current = null;
      }
      if (zoomDragCleanupRef.current) {
        zoomDragCleanupRef.current();
        zoomDragCleanupRef.current = null;
      }
    };
  }, [isPlacementMode]);

  // Escape exits media selection or pan mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isMediaSelectedRef.current) setIsMediaSelected(false);
        setIsPanMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setImgError(false);
    setMediaAspect(16 / 9);
    setIsMediaSelected(false);
    setStageZoom(1);
    setStagePan({ x: 0, y: 0 });
    setIsPanMode(false);
  }, [project.media.src]);

  useEffect(() => {
    onMediaAspectChange(mediaAspect);
  }, [mediaAspect, onMediaAspectChange]);

  // Native non-passive wheel zoom + two-finger pinch zoom on viewport
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0022);
      const next = stageZoomRef.current * factor;
      zoomAtPoint(next, e.clientX, e.clientY);
    };

    let pinchState: {
      mode: 'media' | 'stage';
      startDist: number;
      startScale: number;
      startZoom: number;
      startPan: { x: number; y: number };
      startMidX: number;
      startMidY: number;
    } | null = null;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      if (dist < 10) return;
      pinchState = {
        mode: isMediaSelectedRef.current ? 'media' : 'stage',
        startDist: dist,
        startScale: mtRef.current.scale,
        startZoom: stageZoomRef.current,
        startPan: { ...stagePanRef.current },
        startMidX: (t1.clientX + t2.clientX) / 2,
        startMidY: (t1.clientY + t2.clientY) / 2,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pinchState || e.touches.length !== 2) return;
      e.preventDefault();
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const ratio = dist / pinchState.startDist;
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;

      if (pinchState.mode === 'media') {
        const nextScale = Number(Math.max(0.25, Math.min(3.0, pinchState.startScale * ratio)).toFixed(2));
        onUpdateMediaTransformRef.current({ scale: nextScale });
        setActiveMediaDrag({ mode: 'resize', scale: nextScale });
      } else {
        const nextZoom = Number(Math.max(1, Math.min(4, pinchState.startZoom * ratio)).toFixed(2));
        const dx = midX - pinchState.startMidX;
        const dy = midY - pinchState.startMidY;
        const vRect = el.getBoundingClientRect();
        const cx = vRect.left + vRect.width / 2;
        const cy = vRect.top + vRect.height / 2;
        const zRatio = nextZoom / pinchState.startZoom;
        const rawX = (pinchState.startMidX - cx) * (1 - zRatio) + pinchState.startPan.x * zRatio + dx;
        const rawY = (pinchState.startMidY - cy) * (1 - zRatio) + pinchState.startPan.y * zRatio + dy;
        setStageZoom(nextZoom);
        setStagePan(nextZoom <= 1.001 ? { x: 0, y: 0 } : clampPan(rawX, rawY, nextZoom));
      }
    };

    const onTouchEnd = () => {
      if (pinchState?.mode === 'media') {
        setActiveMediaDrag(null);
      }
      pinchState = null;
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);

    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [clampPan, zoomAtPoint]);

  useEffect(() => {
    if (editingMarkerId && inlineInputRef.current) {
      inlineInputRef.current.focus();
      inlineInputRef.current.select();
    }
  }, [editingMarkerId]);

  // Keep video element volume strictly in sync
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.volume = project.videoMuted ? 0 : Math.max(0, Math.min(1, project.videoVolume ?? 1));
  }, [project.videoMuted, project.videoVolume, project.media.src, videoRef]);

  const orderedMarkers = sortMarkersByTime(project.markers);
  const visibleMarkers = orderedMarkers.filter((m) =>
    isMarkerVisibleAt(m, currentTime, project.duration)
  );
  const latestVisibleId =
    visibleMarkers.length > 0 ? visibleMarkers[visibleMarkers.length - 1].id : null;

  const isEditingZoomBox = Boolean(zoomEditMarkerId && !isPlaying && !isPlacementMode);
  const zoomEditMarker = isEditingZoomBox
    ? orderedMarkers.find((m) => m.id === zoomEditMarkerId) ?? null
    : null;

  const zoomCam = zoomEditMarker
    ? IDENTITY_ZOOM_CAMERA
    : computeZoomCameraState(
        project.markers,
        currentTime,
        project.duration,
        project.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM,
        mediaAspect
      );
  const zoomCamRef = useRef(zoomCam);
  zoomCamRef.current = zoomCam;

  // Raw unclamped percentage coordinates inside the exact 16:9 stage box (unprojected through active zoom camera)
  const getRawPercentCoords = useCallback((clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const vx = ((clientX - rect.left) / rect.width) * 100;
    const vy = ((clientY - rect.top) / rect.height) * 100;
    const zc = zoomCamRef.current;
    if (zc.active && zc.scale > 1.0005) {
      return {
        x: zc.winX + (vx - 50) / zc.scale,
        y: zc.winY + (vy - 50) / zc.scale,
      };
    }
    return { x: vx, y: vy };
  }, []);

  const clampPct = (val: number, min: number, max: number) =>
    Number(Math.max(min, Math.min(max, val)).toFixed(1));

  const safeCoord = (val: unknown, fallback: number) =>
    typeof val === 'number' && Number.isFinite(val) ? val : fallback;

  const beginMarkerDrag = useCallback(
    (
      clientX: number,
      clientY: number,
      marker: MarkerPoint,
      part: 'tip' | 'label',
      fromInput = false
    ) => {
      if (isPlacementMode) return;
      // Avoid duplicate start if pointerdown + mousedown both fire
      if (dragSessionRef.current?.active) return;

      // Clear previous listeners if any
      if (dragCleanupRef.current) {
        dragCleanupRef.current();
        dragCleanupRef.current = null;
      }

      const raw = getRawPercentCoords(clientX, clientY);
      if (!raw) return;

      const eff = getEffectiveMarkerCoords(marker, mtRef.current, mediaAspect);
      const origX = part === 'tip' ? safeCoord(eff.x, 50) : safeCoord(eff.labelX, safeCoord(eff.x, 50));
      const origY = part === 'tip' ? safeCoord(eff.y, 50) : safeCoord(eff.labelY, safeCoord(eff.y, 50));

      const session = {
        id: marker.id,
        part,
        startClientX: clientX,
        startClientY: clientY,
        offsetX: origX - raw.x,
        offsetY: origY - raw.y,
        moved: false,
        active: true,
      };
      dragSessionRef.current = session;
      setIsMediaSelected(false);
      onSelectMarkerRef.current(marker.id);

      if (!fromInput && editingMarkerId === marker.id) {
        onEndEditMarkerRef.current();
      }

      const prevUserSelect = document.body.style.userSelect;

      const applyMove = (cx: number, cy: number) => {
        if (!dragSessionRef.current?.active) return;
        const distPx = Math.hypot(cx - session.startClientX, cy - session.startClientY);
        const threshold = fromInput ? 4 : 2;
        if (!session.moved) {
          // Wait for minimal drag movement so single-click selects, double-click edits,
          // and small clicks inside the inline input keep typing focus
          if (distPx < threshold) return;
          session.moved = true;
          document.body.style.userSelect = 'none';
          if (fromInput) {
            onEndEditMarkerRef.current();
            const activeEl = document.activeElement as HTMLElement | null;
            activeEl?.blur?.();
          }
        }

        const pos = getRawPercentCoords(cx, cy);
        if (!pos) return;
        const nextX = clampPct(pos.x + session.offsetX, 1, 99);
        const nextY = clampPct(pos.y + session.offsetY, 1, 99);
        onMoveMarkerPartRef.current(session.id, session.part, nextX, nextY);
        setDraggingTarget({
          id: session.id,
          part: session.part,
          x: nextX,
          y: nextY,
        });
      };

      const onPointerMove = (ev: PointerEvent) => {
        if (session.moved && ev.pointerType === 'mouse' && ev.buttons === 0) {
          cleanup();
          return;
        }
        if (session.moved || !fromInput) {
          ev.preventDefault();
        }
        applyMove(ev.clientX, ev.clientY);
      };
      const onMouseMove = (ev: MouseEvent) => {
        if (session.moved && ev.buttons === 0) {
          cleanup();
          return;
        }
        if (session.moved || !fromInput) {
          ev.preventDefault();
        }
        applyMove(ev.clientX, ev.clientY);
      };
      const onTouchMove = (ev: TouchEvent) => {
        const touch = ev.touches[0];
        if (!touch) return;
        if (session.moved || !fromInput) {
          ev.preventDefault();
        }
        applyMove(touch.clientX, touch.clientY);
      };

      const cleanup = () => {
        session.active = false;
        dragSessionRef.current = null;
        document.body.style.userSelect = prevUserSelect;
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('mousemove', onMouseMove, true);
        document.removeEventListener('touchmove', onTouchMove, true);
        window.removeEventListener('pointerup', onEnd, true);
        window.removeEventListener('mouseup', onEnd, true);
        window.removeEventListener('touchend', onEnd, true);
        window.removeEventListener('blur', onEnd);
        dragCleanupRef.current = null;
        setDraggingTarget(null);
      };

      const onEnd = () => {
        cleanup();
      };

      dragCleanupRef.current = cleanup;
      document.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
      document.addEventListener('mousemove', onMouseMove, { capture: true, passive: false });
      document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
      window.addEventListener('pointerup', onEnd, true);
      window.addEventListener('mouseup', onEnd, true);
      window.addEventListener('touchend', onEnd, true);
      window.addEventListener('blur', onEnd);
    },
    [editingMarkerId, getRawPercentCoords, isPlacementMode, mediaAspect]
  );

  const handleDragStartPointer = useCallback(
    (
      e: React.PointerEvent<Element>,
      marker: MarkerPoint,
      part: 'tip' | 'label',
      fromInput = false
    ) => {
      if (isPlacementMode || isPanMode) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      beginMarkerDrag(e.clientX, e.clientY, marker, part, fromInput);
    },
    [beginMarkerDrag, isPanMode, isPlacementMode]
  );

  const handleDragStartMouse = useCallback(
    (
      e: React.MouseEvent<Element>,
      marker: MarkerPoint,
      part: 'tip' | 'label',
      fromInput = false
    ) => {
      if (isPlacementMode || isPanMode || e.button !== 0) return;
      e.stopPropagation();
      beginMarkerDrag(e.clientX, e.clientY, marker, part, fromInput);
    },
    [beginMarkerDrag, isPanMode, isPlacementMode]
  );

  const beginViewportPan = useCallback(
    (startX: number, startY: number) => {
      if (panCleanupRef.current) {
        panCleanupRef.current();
        panCleanupRef.current = null;
      }
      const startPan = { ...stagePanRef.current };
      const prevSelect = document.body.style.userSelect;
      document.body.style.userSelect = 'none';
      setIsPanning(true);

      const move = (cx: number, cy: number) => {
        const nextPan = clampPan(startPan.x + (cx - startX), startPan.y + (cy - startY), stageZoomRef.current);
        setStagePan(nextPan);
      };
      const onPointerMove = (ev: PointerEvent) => {
        ev.preventDefault();
        move(ev.clientX, ev.clientY);
      };
      const onMouseMove = (ev: MouseEvent) => {
        ev.preventDefault();
        move(ev.clientX, ev.clientY);
      };
      const onTouchMove = (ev: TouchEvent) => {
        if (ev.touches.length !== 1) return;
        ev.preventDefault();
        move(ev.touches[0].clientX, ev.touches[0].clientY);
      };
      const cleanup = () => {
        document.body.style.userSelect = prevSelect;
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('mousemove', onMouseMove, true);
        document.removeEventListener('touchmove', onTouchMove, true);
        window.removeEventListener('pointerup', cleanup, true);
        window.removeEventListener('mouseup', cleanup, true);
        window.removeEventListener('touchend', cleanup, true);
        window.removeEventListener('blur', cleanup);
        panCleanupRef.current = null;
        setIsPanning(false);
      };
      panCleanupRef.current = cleanup;
      document.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
      document.addEventListener('mousemove', onMouseMove, { capture: true, passive: false });
      document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
      window.addEventListener('pointerup', cleanup, true);
      window.addEventListener('mouseup', cleanup, true);
      window.addEventListener('touchend', cleanup, true);
      window.addEventListener('blur', cleanup);
    },
    [clampPan]
  );

  const normalizeRotation = (deg: number) => {
    let r = deg;
    while (r > 180) r -= 360;
    while (r < -180) r += 360;
    return Math.round(r);
  };

  const beginMediaTransformDrag = useCallback(
    (startX: number, startY: number, mode: 'resize' | 'rotate' | 'move') => {
      if (isPlacementMode || isPanMode) return;
      if (mediaDragCleanupRef.current) {
        mediaDragCleanupRef.current();
        mediaDragCleanupRef.current = null;
      }

      const startMt = { ...mtRef.current };
      const boxRect = mediaBoxRef.current?.getBoundingClientRect();
      const stageRect = stageRef.current?.getBoundingClientRect();
      if (!stageRect) return;

      const centerX = boxRect ? boxRect.left + boxRect.width / 2 : stageRect.left + stageRect.width / 2;
      const centerY = boxRect ? boxRect.top + boxRect.height / 2 : stageRect.top + stageRect.height / 2;
      const startDist = Math.max(12, Math.hypot(startX - centerX, startY - centerY));
      const startAngle = Math.atan2(startY - centerY, startX - centerX);
      const prevSelect = document.body.style.userSelect;
      let moved = false;

      if (mode !== 'move') {
        document.body.style.userSelect = 'none';
        moved = true;
        setActiveMediaDrag(
          mode === 'resize'
            ? { mode: 'resize', scale: startMt.scale }
            : { mode: 'rotate', rotation: startMt.rotation }
        );
      }

      const apply = (cx: number, cy: number, shiftKey: boolean) => {
        if (!moved) {
          if (Math.hypot(cx - startX, cy - startY) < 4) return;
          moved = true;
          document.body.style.userSelect = 'none';
        }
        if (mode === 'resize') {
          const curDist = Math.hypot(cx - centerX, cy - centerY);
          const nextScale = Number(
            Math.max(0.25, Math.min(3.0, startMt.scale * (curDist / startDist))).toFixed(2)
          );
          onUpdateMediaTransformRef.current({ scale: nextScale });
          setActiveMediaDrag({ mode: 'resize', scale: nextScale });
        } else if (mode === 'rotate') {
          const curAngle = Math.atan2(cy - centerY, cx - centerX);
          let nextRot = normalizeRotation(startMt.rotation + ((curAngle - startAngle) * 180) / Math.PI);
          if (!shiftKey) {
            for (const snap of [-180, -90, 0, 90, 180]) {
              if (Math.abs(nextRot - snap) <= 3) {
                nextRot = snap;
                break;
              }
            }
          }
          onUpdateMediaTransformRef.current({ rotation: nextRot });
          setActiveMediaDrag({ mode: 'rotate', rotation: nextRot });
        } else {
          const dxPct = ((cx - startX) / stageRect.width) * 100;
          const dyPct = ((cy - startY) / stageRect.height) * 100;
          const nextX = Number(Math.max(-50, Math.min(50, startMt.offsetX + dxPct)).toFixed(1));
          const nextY = Number(Math.max(-50, Math.min(50, startMt.offsetY + dyPct)).toFixed(1));
          onUpdateMediaTransformRef.current({ offsetX: nextX, offsetY: nextY });
          setActiveMediaDrag({ mode: 'move', offsetX: nextX, offsetY: nextY });
        }
      };

      const onPointerMove = (ev: PointerEvent) => {
        if (moved && ev.pointerType === 'mouse' && ev.buttons === 0) {
          cleanup();
          return;
        }
        if (moved) ev.preventDefault();
        apply(ev.clientX, ev.clientY, ev.shiftKey);
      };
      const onMouseMove = (ev: MouseEvent) => {
        if (moved && ev.buttons === 0) {
          cleanup();
          return;
        }
        if (moved) ev.preventDefault();
        apply(ev.clientX, ev.clientY, ev.shiftKey);
      };
      const onTouchMove = (ev: TouchEvent) => {
        if (ev.touches.length !== 1) return;
        if (moved) ev.preventDefault();
        apply(ev.touches[0].clientX, ev.touches[0].clientY, false);
      };

      const cleanup = () => {
        document.body.style.userSelect = prevSelect;
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('mousemove', onMouseMove, true);
        document.removeEventListener('touchmove', onTouchMove, true);
        window.removeEventListener('pointerup', cleanup, true);
        window.removeEventListener('mouseup', cleanup, true);
        window.removeEventListener('touchend', cleanup, true);
        window.removeEventListener('blur', cleanup);
        mediaDragCleanupRef.current = null;
        setActiveMediaDrag(null);
      };

      mediaDragCleanupRef.current = cleanup;
      document.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
      document.addEventListener('mousemove', onMouseMove, { capture: true, passive: false });
      document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
      window.addEventListener('pointerup', cleanup, true);
      window.addEventListener('mouseup', cleanup, true);
      window.addEventListener('touchend', cleanup, true);
      window.addEventListener('blur', cleanup);
    },
    [isPanMode, isPlacementMode]
  );

  const beginZoomBoxDrag = useCallback(
    (startX: number, startY: number, marker: MarkerPoint, mode: 'move' | 'resize') => {
      if (zoomDragCleanupRef.current) {
        zoomDragCleanupRef.current();
        zoomDragCleanupRef.current = null;
      }
      const stageRect = stageRef.current?.getBoundingClientRect();
      if (!stageRect || !stageRect.width || !stageRect.height) return;

      const startBox = getEffectiveZoomBox(
        marker,
        mtRef.current,
        mediaAspect,
        project.duration
      );
      const startCenterXPct = startBox.x;
      const startCenterYPct = startBox.y;
      const startClientCenterX = stageRect.left + (startCenterXPct / 100) * stageRect.width;
      const startClientCenterY = stageRect.top + (startCenterYPct / 100) * stageRect.height;
      const startDxPct = Math.abs(((startX - startClientCenterX) / stageRect.width) * 100);
      const startDyPct = Math.abs(((startY - startClientCenterY) / stageRect.height) * 100);
      const startHalfPct = Math.max(8, startDxPct, startDyPct);
      const prevSelect = document.body.style.userSelect;
      document.body.style.userSelect = 'none';

      setActiveZoomDrag({
        mode,
        x: startBox.x,
        y: startBox.y,
        boxWidthPct: startBox.boxWidthPct,
      });

      const apply = (cx: number, cy: number) => {
        if (mode === 'move') {
          const half = startBox.boxWidthPct / 2;
          const dxPct = ((cx - startX) / stageRect.width) * 100;
          const dyPct = ((cy - startY) / stageRect.height) * 100;
          const nx = Number(Math.max(half, Math.min(100 - half, startCenterXPct + dxPct)).toFixed(1));
          const ny = Number(Math.max(half, Math.min(100 - half, startCenterYPct + dyPct)).toFixed(1));
          const anchor = stagePctToMediaAnchor(nx, ny, mtRef.current, mediaAspect);
          onUpdateMarkerZoomRef.current(marker.id, { enabled: true, x: nx, y: ny, anchor });
          setActiveZoomDrag({ mode: 'move', x: nx, y: ny, boxWidthPct: startBox.boxWidthPct });
        } else {
          const curDxPct = Math.abs(((cx - startClientCenterX) / stageRect.width) * 100);
          const curDyPct = Math.abs(((cy - startClientCenterY) / stageRect.height) * 100);
          const curHalfPct = Math.max(curDxPct, curDyPct);
          const ratio = curHalfPct / startHalfPct;
          const nextW = clampZoomBoxWidth(startBox.boxWidthPct * ratio);
          const half = nextW / 2;
          const nx = Number(Math.max(half, Math.min(100 - half, startCenterXPct)).toFixed(1));
          const ny = Number(Math.max(half, Math.min(100 - half, startCenterYPct)).toFixed(1));
          const anchor = stagePctToMediaAnchor(nx, ny, mtRef.current, mediaAspect);
          onUpdateMarkerZoomRef.current(marker.id, {
            enabled: true,
            x: nx,
            y: ny,
            anchor,
            boxWidthPct: nextW,
          });
          setActiveZoomDrag({ mode: 'resize', x: nx, y: ny, boxWidthPct: nextW });
        }
      };

      const onPointerMove = (ev: PointerEvent) => {
        if (ev.pointerType === 'mouse' && ev.buttons === 0) {
          cleanup();
          return;
        }
        ev.preventDefault();
        apply(ev.clientX, ev.clientY);
      };
      const onMouseMove = (ev: MouseEvent) => {
        if (ev.buttons === 0) {
          cleanup();
          return;
        }
        ev.preventDefault();
        apply(ev.clientX, ev.clientY);
      };
      const onTouchMove = (ev: TouchEvent) => {
        if (ev.touches.length !== 1) return;
        ev.preventDefault();
        apply(ev.touches[0].clientX, ev.touches[0].clientY);
      };
      const cleanup = () => {
        document.body.style.userSelect = prevSelect;
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('mousemove', onMouseMove, true);
        document.removeEventListener('touchmove', onTouchMove, true);
        window.removeEventListener('pointerup', cleanup, true);
        window.removeEventListener('mouseup', cleanup, true);
        window.removeEventListener('touchend', cleanup, true);
        window.removeEventListener('blur', cleanup);
        zoomDragCleanupRef.current = null;
        setActiveZoomDrag(null);
      };

      zoomDragCleanupRef.current = cleanup;
      document.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
      document.addEventListener('mousemove', onMouseMove, { capture: true, passive: false });
      document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
      window.addEventListener('pointerup', cleanup, true);
      window.addEventListener('mouseup', cleanup, true);
      window.addEventListener('touchend', cleanup, true);
      window.addEventListener('blur', cleanup);
    },
    [mediaAspect, project.duration]
  );

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 && stageZoom > 1) {
      e.preventDefault();
      beginViewportPan(e.clientX, e.clientY);
      return;
    }
    if (e.target === viewportRef.current) {
      setIsMediaSelected(false);
      if (stageZoom > 1 && e.button === 0) {
        beginViewportPan(e.clientX, e.clientY);
      }
    }
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Middle mouse button always pans when zoomed
    if (e.button === 1 && stageZoom > 1) {
      e.preventDefault();
      e.stopPropagation();
      beginViewportPan(e.clientX, e.clientY);
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isPlacementMode) return;

    if (isPanMode && stageZoom > 1) {
      e.stopPropagation();
      beginViewportPan(e.clientX, e.clientY);
      return;
    }

    // Tapping the image/video background selects the media for direct resize/rotate/pan!
    if (e.target === stageRef.current || (e.target as HTMLElement)?.dataset?.mediaBg === 'true') {
      e.stopPropagation();
      if (editingMarkerId) onEndEditMarkerRef.current();
      setIsMediaSelected(true);
      beginMediaTransformDrag(e.clientX, e.clientY, 'move');
    }
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPlacementMode || dragSessionRef.current) return;
    const raw = getRawPercentCoords(e.clientX, e.clientY);
    if (raw) {
      onAddMarkerAt(clampPct(raw.x, 3, 97), clampPct(raw.y, 4, 96));
    }
  };

  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPlacementMode) return;
    const raw = getRawPercentCoords(e.clientX, e.clientY);
    if (raw) {
      setHoverCoords({
        x: clampPct(raw.x, 0, 100),
        y: clampPct(raw.y, 0, 100),
      });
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
  const sourceTrimmed =
    project.media.kind === 'video' &&
    project.media.sourceDuration !== undefined &&
    project.media.sourceDuration > project.duration + 0.05;

  const mt = project.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
  const mediaFitClass = mt.fit === 'cover' ? 'object-cover' : 'object-contain';
  const mediaTransformStyle: React.CSSProperties = {
    transform: `translate(${mt.offsetX}%, ${mt.offsetY}%) rotate(${mt.rotation}deg) scale(${mt.scale})`,
    transformOrigin: 'center center',
  };
  const isTransformModified =
    mt.fit !== 'contain' ||
    Math.abs(mt.scale - 1) > 0.01 ||
    Math.abs(mt.rotation) > 0.1 ||
    Math.abs(mt.offsetX) > 0.1 ||
    Math.abs(mt.offsetY) > 0.1;

  // Exact base bounding box percentages inside the 16:9 stage for direct selection handles
  const CONTAINER_ASPECT = 16 / 9;
  const safeMediaAspect = Number.isFinite(mediaAspect) && mediaAspect > 0.05 ? mediaAspect : CONTAINER_ASPECT;
  let mediaBaseW = 100;
  let mediaBaseH = 100;
  if (mt.fit === 'cover') {
    if (safeMediaAspect > CONTAINER_ASPECT) {
      mediaBaseW = (safeMediaAspect / CONTAINER_ASPECT) * 100;
      mediaBaseH = 100;
    } else {
      mediaBaseW = 100;
      mediaBaseH = (CONTAINER_ASPECT / safeMediaAspect) * 100;
    }
  } else if (safeMediaAspect > CONTAINER_ASPECT) {
    mediaBaseW = 100;
    mediaBaseH = (CONTAINER_ASPECT / safeMediaAspect) * 100;
  } else {
    mediaBaseW = (safeMediaAspect / CONTAINER_ASPECT) * 100;
    mediaBaseH = 100;
  }
  const invHandleScale = 1 / Math.max(0.25, mt.scale * stageZoom);
  const borderScalePx = Math.max(1, 1.8 * invHandleScale);

  return (
    <section className="flex flex-col flex-1 min-w-0 bg-[#0B0F17] p-4 lg:p-5 gap-2.5 justify-between">
      {/* Compact Workspace Action Strip above stage */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
          <span className="text-slate-200 font-medium truncate max-w-[180px]">
            {project.media.name}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-slate-200 whitespace-nowrap">
            {project.markers.length}/{maxMarkers} จุด
          </span>
          {sourceTrimmed && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-rose-400 whitespace-nowrap font-medium">
                ตัดเหลือ {project.duration}วิ
              </span>
            </>
          )}
        </div>

        {/* Slim Primary Action Strip (secondary tools live cleanly inside the Menu drawer) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isTransformModified && (
            <button
              type="button"
              onClick={onResetMediaTransform}
              title="รีเซ็ตขนาดและการหมุนภาพ/วิดีโอ"
              className="h-8 px-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer whitespace-nowrap"
            >
              รีเซ็ตภาพ
            </button>
          )}

          <button
            type="button"
            onClick={onTriggerUpload}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-700 bg-slate-900/90 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isPlacementMode
                  ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300 shadow-lg shadow-cyan-500/20'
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
                  {canAddMore ? 'เพิ่มจุดมาร์ก' : `ครบ ${maxMarkers} จุด`}
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isAddMenuOpen ? 'rotate-180' : ''}`} />
                </>
              )}
            </button>

            {isAddMenuOpen && !isPlacementMode && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute right-0 top-full mt-1.5 z-50 w-64 rounded-xl bg-[#0D121C] border border-slate-700/90 shadow-2xl p-2.5 space-y-2.5"
              >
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
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer text-left"
                  >
                    <Crosshair className="w-3.5 h-3.5 shrink-0" />
                    <span className="flex-1">คลิกปักตำแหน่งบนภาพ</span>
                  </button>

                  <button
                    type="button"
                    disabled={!canAddMore}
                    onClick={() => {
                      setIsAddMenuOpen(false);
                      onAddMarkerImmediate();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg bg-slate-800/90 border border-slate-700 text-slate-100 font-medium text-xs hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer text-left"
                  >
                    <Plus className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="flex-1">เพิ่มทันทีตรงกลางภาพ</span>
                  </button>
                </div>

                {/* Preferred duration for new markers */}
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
                        className={`py-1 rounded font-mono text-[10px] font-medium border cursor-pointer transition-colors tabular-nums ${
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

                {/* Quick max marker limit adjuster */}
                <div className="pt-2 border-t border-slate-800 flex items-center justify-between px-1">
                  <span className="text-[11px] text-slate-400">กำหนดจำนวนจุดสูงสุด</span>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onChangeMaxMarkers(maxMarkers - 1)}
                      disabled={maxMarkers <= MIN_MARKERS}
                      aria-label="ลดจำนวนจุดสูงสุด"
                      className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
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
                      aria-label="เพิ่มจำนวนจุดสูงสุด"
                      className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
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
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isTimelineOpen
                ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-slate-900/90 text-slate-100 hover:border-slate-500 hover:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            ไทม์ไลน์
          </button>

          <button
            type="button"
            onClick={onOpenPreview}
            title="เปิดพรีวิวเต็มจอ"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-700 bg-slate-900/90 text-xs font-medium text-slate-100 hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            เต็มจอ
          </button>

          <button
            type="button"
            onClick={onToggleMenu}
            aria-expanded={isMenuOpen}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isMenuOpen
                ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                : 'border-slate-700 bg-slate-900/90 text-slate-100 hover:border-slate-500 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            เมนู
          </button>
        </div>
      </div>

      {/* Main 16:9 Zoomable Viewport */}
      <div
        ref={viewportRef}
        onPointerDown={handleViewportPointerDown}
        className={`relative flex-1 flex items-center justify-center min-h-[280px] overflow-hidden rounded-xl bg-[#070A10] border border-slate-800/60 touch-none ${
          isPanning ? 'cursor-grabbing' : isPanMode && stageZoom > 1 ? 'cursor-grab' : ''
        }`}
      >
        {/* Transformed non-clipping frame holding the clipped 16:9 stage + unclipped media resize handles */}
        <div
          style={{
            transform: `translate(${stagePan.x}px, ${stagePan.y}px) scale(${stageZoom})`,
            transformOrigin: 'center center',
            width: isTimelineOpen
              ? 'min(100%, calc((100vh - 390px) * 16 / 9), 980px)'
              : 'min(100%, calc((100vh - 196px) * 16 / 9), 1180px)',
          }}
          className="relative aspect-video"
        >
        <div
          ref={stageRef}
          onPointerDown={handleStagePointerDown}
          onClick={handleStageClick}
          onMouseMove={handleStageMouseMove}
          onMouseLeave={() => setHoverCoords(null)}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          className={`relative w-full h-full rounded-xl overflow-hidden bg-[#090D14] border select-none ${
            isDragOver
              ? 'border-amber-400 ring-2 ring-amber-400/40'
              : isPlacementMode
                ? 'border-cyan-400 cursor-crosshair'
                : isPanMode && stageZoom > 1
                  ? isPanning
                    ? 'border-slate-700 cursor-grabbing'
                    : 'border-cyan-500/50 cursor-grab'
                  : isMediaSelected
                    ? 'border-cyan-500/70 cursor-move'
                    : 'border-slate-800 cursor-pointer'
          }`}
        >
          {/* Base Media with fit / scale / rotation / pan + smooth measurement zoom camera */}
          <div
            data-media-bg="true"
            className="w-full h-full will-change-transform"
            style={{
              transform: zoomCam.cssTransform,
              transformOrigin: '0 0',
            }}
          >
            {project.media.kind === 'video' ? (
              <video
                ref={videoRef}
                src={project.media.src}
                muted={project.videoMuted}
                playsInline
                preload="auto"
                data-media-bg="true"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth > 0 && v.videoHeight > 0) {
                    setMediaAspect(v.videoWidth / v.videoHeight);
                  }
                  const d = v.duration;
                  if (Number.isFinite(d) && d > 0) {
                    onVideoMetadataLoaded(d);
                  }
                }}
                style={mediaTransformStyle}
                className={`w-full h-full ${mediaFitClass} pointer-events-none`}
              />
            ) : !imgError ? (
              <img
                src={project.media.src}
                alt={project.title}
                referrerPolicy="no-referrer"
                data-media-bg="true"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setMediaAspect(img.naturalWidth / img.naturalHeight);
                  }
                }}
                onError={() => setImgError(true)}
                style={mediaTransformStyle}
                className={`w-full h-full ${mediaFitClass} pointer-events-none`}
                draggable={false}
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-slate-900 to-slate-950 text-slate-400">
                <Film className="w-10 h-10 text-slate-600" />
                <p className="text-sm font-medium text-slate-300">ไม่สามารถโหลดไฟล์สื่อได้</p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onTriggerUpload();
                  }}
                  className="px-4 py-2 rounded-lg bg-slate-800 text-slate-100 text-xs font-medium hover:bg-slate-700 cursor-pointer"
                >
                  เลือกรูปภาพหรือวิดีโอใหม่
                </button>
              </div>
            )}
          </div>


          {/* Measured Top & Bottom contrast scrims */}
          <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/75 via-black/35 to-transparent pointer-events-none" />
          <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />

          {/* Optional Title Overlay */}
          {project.showTitleOverlay && (project.title || project.subtitle) && (
            <div className="absolute top-3.5 left-4 right-20 pointer-events-none z-10">
              <h1 className="text-base sm:text-lg lg:text-xl font-semibold text-white leading-tight drop-shadow">
                {project.title}
              </h1>
              {project.subtitle && (
                <p className="text-xs sm:text-sm text-slate-200/90 mt-0.5 line-clamp-1 drop-shadow">
                  {project.subtitle}
                </p>
              )}
            </div>
          )}

          {/* Empty Stage Prompt when no markers exist yet */}
          {project.markers.length === 0 && !isPlacementMode && !isMediaSelected && (
            <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePlacementMode();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B0F17]/90 border border-amber-500/60 text-xs font-medium text-amber-200 hover:bg-amber-500/15 hover:text-amber-100 backdrop-blur-sm shadow-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <Crosshair className="w-3.5 h-3.5 text-amber-400" />
                ยังไม่มีจุดวัด — กดเพื่อคลิกกำหนดจุดวัดเองบนวิดีโอ (สูงสุด {maxMarkers} จุด)
              </button>
            </div>
          )}

          {/* Drag-and-Drop Overlay */}
          {isDragOver && (
            <div className="absolute inset-0 z-40 bg-slate-950/85 flex flex-col items-center justify-center gap-2 pointer-events-none">
              <Upload className="w-10 h-10 text-amber-400" />
              <p className="text-base font-semibold text-white">วางไฟล์รูปภาพหรือวิดีโอที่นี่</p>
              <p className="text-xs text-slate-300">รองรับ JPG, PNG, WebP, MP4, WebM</p>
            </div>
          )}

          {/* Full-viewport invisible drag shield so iframe edges / video can never steal drag events */}
          {(draggingTarget || activeMediaDrag || activeZoomDrag || isPanning) && (
            <div
              className="fixed inset-0 z-[9999] cursor-grabbing bg-transparent"
              aria-hidden="true"
            />
          )}

          {/* Vector Arrow Connectors & Directly Draggable Arrowheads/Shafts Layer */}
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none z-10"
            aria-hidden="true"
          >
            {orderedMarkers.map((m) => {
              const isPastTrim = m.appearTime > project.duration;
              const isVisibleNow = isMarkerVisibleAt(m, currentTime, project.duration);
              const isSelected = selectedMarkerId === m.id;
              const isEditing = editingMarkerId === m.id;
              const shouldRender = isVisibleNow || (!isPlaying && isSelected) || isEditing;
              if (!shouldRender || isPastTrim) return null;

              const style: MarkerPointerStyle = m.markerStyle ?? DEFAULT_MARKER_STYLE;
              const mSize = Math.max(0.35, Math.min(2.0, m.markerSize ?? DEFAULT_MARKER_SIZE));
              const cScale = Math.max(0.45, Math.min(1.5, m.calloutScale ?? DEFAULT_CALLOUT_SCALE));
              const eff = getEffectiveMarkerCoords(m, mt, mediaAspect);
              const pTip = projectPointToCamera(safeCoord(eff.x, 50), safeCoord(eff.y, 50), zoomCam);
              const pLblRaw = projectPointToCamera(
                safeCoord(eff.labelX, eff.x),
                safeCoord(eff.labelY, eff.y),
                zoomCam
              );
              const pLbl = clampReadoutToViewport(pLblRaw.x, pLblRaw.y, zoomCam, project.calloutStyle);
              const mxPct = pTip.x;
              const myPct = pTip.y;
              let shaftAnchorX = pLbl.x;
              let shaftAnchorY = pLbl.y;
              let startPad = project.calloutStyle === 'circle' ? 30 * cScale : 12;
              if (m.insetMedia) {
                const { width: iw, height: ih } = computeInsetBoxSize(
                  m.insetMedia.aspect,
                  m.insetMedia.scale
                );
                const oxPx = (Number.isFinite(m.insetMedia.offsetX) ? (m.insetMedia.offsetX as number) : 0) * cScale;
                const oyPx = (Number.isFinite(m.insetMedia.offsetY) ? (m.insetMedia.offsetY as number) : 0) * cScale;
                const stageWpx = Math.max(120, stageRef.current?.clientWidth || 640);
                const stageHpx = Math.max(80, stageRef.current?.clientHeight || 360);
                const edge = getRectEdgePoint(
                  pLbl.x + (oxPx / stageWpx) * 100,
                  pLbl.y + (oyPx / stageHpx) * 100,
                  ((iw * cScale) / 2 / stageWpx) * 100,
                  ((ih * cScale) / 2 / stageHpx) * 100,
                  mxPct,
                  myPct
                );
                shaftAnchorX = edge.x;
                shaftAnchorY = edge.y;
                startPad = 0;
              }
              const lxPct = shaftAnchorX;
              const lyPct = shaftAnchorY;
              const endPad = getEndPad(style, mSize);
              const seg = getShaftSegment(lxPct, lyPct, mxPct, myPct, startPad, endPad);
              const strokeW = Math.max(1.2, 2.5 * Math.min(1.4, Math.max(0.5, mSize)));
              const opacity = isVisibleNow ? 1 : 0.65;

              return (
                <g key={`arrow-${m.id}`} style={{ opacity }}>
                  {seg && (
                    <>
                      {/* Generous invisible hit stroke so dragging anywhere on the arrow shaft moves the pointer tip */}
                      {!isPlacementMode && (
                        <line
                          x1={seg.sx}
                          y1={seg.sy}
                          x2={seg.ex}
                          y2={seg.ey}
                          stroke="transparent"
                          strokeWidth={18}
                          strokeLinecap="round"
                          style={{ pointerEvents: 'stroke', cursor: 'move' }}
                          onPointerDown={(e) => handleDragStartPointer(e, m, 'tip')}
                          onMouseDown={(e) => handleDragStartMouse(e, m, 'tip')}
                        />
                      )}
                      <line
                        x1={seg.sx}
                        y1={seg.sy}
                        x2={seg.ex}
                        y2={seg.ey}
                        stroke="rgba(9,13,20,0.8)"
                        strokeWidth={strokeW + 2.2}
                        strokeLinecap="round"
                        style={{ pointerEvents: 'none' }}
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
                        style={{ pointerEvents: 'none' }}
                      />
                    </>
                  )}
                  {(style === 'arrow' || style === 'triangle') && (
                    <polygon
                      points={computeArrowPolygonPoints(mxPct, myPct, lxPct, lyPct, style, mSize)}
                      fill={m.color}
                      stroke="#0B0F17"
                      strokeWidth={Math.max(1, 1.8 * Math.min(1.2, mSize))}
                      strokeLinejoin="round"
                      style={{
                        pointerEvents: isPlacementMode ? 'none' : 'all',
                        cursor: 'move',
                      }}
                      onPointerDown={(e) => handleDragStartPointer(e, m, 'tip')}
                      onMouseDown={(e) => handleDragStartMouse(e, m, 'tip')}
                    />
                  )}
                </g>
              );
            })}
            {(project.dashedLines ?? []).map((line) => {
              if (!isAnnotationVisibleAt(line.appearTime, line.displayDuration, currentTime, project.duration)) {
                return null;
              }
              const effPts = getEffectiveDashedLinePoints(line, mt, mediaAspect);
              if (effPts.length < 2) return null;
              const projPts = effPts.map((pt) => projectPointToCamera(pt.x, pt.y, zoomCam));
              const polyStr = projPts
                .map((p) => `${(p.x / 100) * SVG_W},${(p.y / 100) * SVG_H}`)
                .join(' ');
              const pPrev = projPts[projPts.length - 2];
              const pLast = projPts[projPts.length - 1];
              const dashArr = `${Math.max(2, line.dashLength * 1.4)} ${Math.max(2, line.gapLength * 1.4)}`;
              const sw = Math.max(1.5, line.strokeWidth * 1.2);
              return (
                <g key={`vs-dl-${line.id}`} style={{ pointerEvents: 'none' }}>
                  <polyline
                    points={polyStr}
                    fill="none"
                    stroke="rgba(9,13,20,0.65)"
                    strokeWidth={sw + 2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={dashArr}
                  />
                  <polyline
                    points={polyStr}
                    fill="none"
                    stroke={line.color}
                    strokeWidth={sw}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={dashArr}
                  />
                  {line.arrowEnd && (
                    <polygon
                      points={computeArrowPolygonPoints(
                        pLast.x,
                        pLast.y,
                        pPrev.x,
                        pPrev.y,
                        'triangle',
                        Math.max(0.7, Math.min(1.6, line.strokeWidth / 3.2))
                      )}
                      fill={line.color}
                      stroke="#0B0F17"
                      strokeWidth={1.6}
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              );
            })}
          </svg>

          {/* Draggable Arrow Tips + Freely Positioned Circle / Card Readouts */}
          {orderedMarkers.map((marker: MarkerPoint, idx: number) => {
            const seqNum = idx + 1;
            const isPastTrim = marker.appearTime > project.duration;
            const isVisibleNow = isMarkerVisibleAt(marker, currentTime, project.duration);
            const isSelected = selectedMarkerId === marker.id;
            const isEditing = editingMarkerId === marker.id;
            const isLatest = latestVisibleId === marker.id;
            const shouldShow = isVisibleNow || (!isPlaying && isSelected) || isEditing;

            if (!shouldShow) return null;

            const endTime = getMarkerEndTime(marker, project.duration);
            const age = currentTime - marker.appearTime;
            const remaining = endTime - currentTime;
            const showRing = isVisibleNow && age >= 0 && age < 0.72;
            const fadeOutOpacity =
              isVisibleNow && remaining >= 0 && remaining < 0.25
                ? Math.max(0.2, remaining / 0.25)
                : 1;
            const isGhost = !isVisibleNow && !isPlaying;
            const eff = getEffectiveMarkerCoords(marker, mt, mediaAspect);
            const pTip = projectPointToCamera(safeCoord(eff.x, 50), safeCoord(eff.y, 50), zoomCam);
            const pLblRaw = projectPointToCamera(
              safeCoord(eff.labelX, eff.x),
              safeCoord(eff.labelY, eff.y),
              zoomCam
            );
            const pLbl = clampReadoutToViewport(pLblRaw.x, pLblRaw.y, zoomCam, project.calloutStyle);
            const mx = pTip.x;
            const my = pTip.y;
            const lx = pLbl.x;
            const ly = pLbl.y;
            const valLen = (marker.value || '').length;
            const valSizeClass =
              valLen >= 6 ? 'text-[11px]' : valLen >= 5 ? 'text-[13px]' : 'text-[15px]';

            const style: MarkerPointerStyle = marker.markerStyle ?? DEFAULT_MARKER_STYLE;
            const mSize = Math.max(0.35, Math.min(2.0, marker.markerSize ?? DEFAULT_MARKER_SIZE));
            const cScale = Math.max(0.45, Math.min(1.5, marker.calloutScale ?? DEFAULT_CALLOUT_SCALE));
            const effectiveColor = isPastTrim ? '#64748B' : marker.color;

            const isDraggingThis = draggingTarget?.id === marker.id;
            const isDraggingTip = isDraggingThis && draggingTarget?.part === 'tip';
            const isDraggingLabel = isDraggingThis && draggingTarget?.part === 'label';

            const tipVisualCenterOffset =
              style === 'arrow' || style === 'triangle'
                ? {
                    // Position hit handle slightly back along shaft so clicking the arrow body grabs easily
                    transform: `translate(-50%, -50%)`,
                  }
                : { transform: `translate(-50%, -50%)` };

            return (
              <div
                key={marker.id}
                style={{ opacity: isGhost ? 0.72 : fadeOutOpacity }}
                className={`${isDraggingThis ? '' : 'transition-opacity duration-100'} ${isPlacementMode ? 'pointer-events-none' : ''}`}
              >
                {/* 1. Independently Draggable Precision Pointer Tip */}
                <div
                  className={`absolute ${isDraggingTip ? 'z-50' : isSelected ? 'z-30' : 'z-20'}`}
                  style={{ left: `${mx}%`, top: `${my}%` }}
                >
                  {showRing && !isDraggingTip && (
                    <span
                      className="absolute rounded-full border-2 pointer-events-none animate-marker-ring"
                      style={{
                        borderColor: marker.color,
                        width: `${Math.max(22, 42 * mSize)}px`,
                        height: `${Math.max(22, 42 * mSize)}px`,
                      }}
                    />
                  )}
                  <div
                    role="button"
                    tabIndex={0}
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    onPointerDown={(e) => handleDragStartPointer(e, marker, 'tip')}
                    onMouseDown={(e) => handleDragStartMouse(e, marker, 'tip')}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectMarker(marker.id);
                    }}
                    title={`ปลาย${style === 'crosshair' ? 'เป้าเล็ง' : style === 'pin' ? 'หมุด' : style === 'dot' ? 'จุด' : 'ลูกศร'}จุดวัดที่ ${seqNum} (ลากเพื่อเล็งตำแหน่งบนวิดีโอ)`}
                    style={{
                      width: '32px',
                      height: '32px',
                      ...tipVisualCenterOffset,
                    }}
                    className={`absolute top-0 left-0 rounded-full flex items-center justify-center touch-none select-none ${
                      isDraggingTip ? 'cursor-grabbing' : 'cursor-move'
                    }`}
                  >
                    {/* Hollow dashed target ring ("วงกลมไข่ปลา") so the exact measurement spot stays unobstructed */}
                    {(style === 'arrow' || style === 'triangle') && (
                      <span
                        className="absolute rounded-full border-2 border-dashed pointer-events-none"
                        style={{
                          width: `${Math.max(16, 26 * mSize)}px`,
                          height: `${Math.max(16, 26 * mSize)}px`,
                          borderColor: isDraggingTip ? '#FFFFFF' : effectiveColor,
                          boxShadow: '0 0 0 1px rgba(11,15,23,0.75)',
                        }}
                      />
                    )}
                    {style !== 'arrow' && style !== 'triangle' && (isDraggingTip || isSelected) && (
                      <span
                        className="absolute rounded-full border border-dashed pointer-events-none"
                        style={{
                          width: `${Math.max(18, 28 * Math.min(1.4, Math.max(0.7, mSize)))}px`,
                          height: `${Math.max(18, 28 * Math.min(1.4, Math.max(0.7, mSize)))}px`,
                          borderColor: isDraggingTip ? '#FFFFFF' : `${marker.color}CC`,
                        }}
                      />
                    )}

                    {/* Standalone pointer shapes (arrow/triangle are drawn in SVG layer above for razor precision!) */}
                    {style === 'crosshair' && (
                      <svg
                        width={Math.max(10, 26 * mSize)}
                        height={Math.max(10, 26 * mSize)}
                        viewBox="-14 -14 28 28"
                        className="pointer-events-none drop-shadow"
                      >
                        <circle r="7.5" fill="none" stroke="#0B0F17" strokeWidth="3.6" />
                        <line x1="-12" y1="0" x2="12" y2="0" stroke="#0B0F17" strokeWidth="3.6" />
                        <line x1="0" y1="-12" x2="0" y2="12" stroke="#0B0F17" strokeWidth="3.6" />
                        <circle r="7.5" fill="none" stroke={effectiveColor} strokeWidth="2" />
                        <line x1="-12" y1="0" x2="12" y2="0" stroke={effectiveColor} strokeWidth="2" />
                        <line x1="0" y1="-12" x2="0" y2="12" stroke={effectiveColor} strokeWidth="2" />
                      </svg>
                    )}

                    {style === 'pin' && (
                      <svg
                        width={Math.max(10, 24 * mSize)}
                        height={Math.max(12, 28 * mSize)}
                        viewBox="-10 -26 20 28"
                        style={{ transform: 'translateY(-44%)' }}
                        className="pointer-events-none drop-shadow"
                      >
                        <path
                          d="M0,0 L-5.5,-13 A7,7 0 1,1 5.5,-13 Z"
                          fill={effectiveColor}
                          stroke="#0B0F17"
                          strokeWidth="2"
                          strokeLinejoin="round"
                        />
                        <circle cx="0" cy="-16.5" r="2.6" fill="#0B0F17" />
                      </svg>
                    )}

                    {style === 'dot' && (
                      <span
                        className="rounded-full border border-[#0B0F17] shadow pointer-events-none"
                        style={{
                          width: `${Math.max(6, 13 * mSize)}px`,
                          height: `${Math.max(6, 13 * mSize)}px`,
                          backgroundColor: effectiveColor,
                          boxShadow: isDraggingTip ? '0 0 0 2px #fff' : undefined,
                        }}
                      />
                    )}
                  </div>
                </div>

                {/* 2. Freely Draggable & Scalable Measurement Circle or Expanded Card */}
                <div
                  className={`absolute ${
                    isDraggingLabel || isEditing
                      ? 'z-40'
                      : isSelected
                        ? 'z-30'
                        : isLatest
                          ? 'z-20'
                          : 'z-10'
                  }`}
                  style={{ left: `${lx}%`, top: `${ly}%` }}
                >
                  <div
                    className="relative"
                    style={{
                      transform: `translate(-50%, -50%) scale(${cScale})`,
                      transformOrigin: 'center center',
                    }}
                  >
                    {!marker.insetMedia && (project.calloutStyle === 'circle' ? (
                      <div
                        draggable={false}
                        onDragStart={(e) => e.preventDefault()}
                        onPointerDown={(e) => handleDragStartPointer(e, marker, 'label')}
                        onMouseDown={(e) => handleDragStartMouse(e, marker, 'label')}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          onSelectMarker(marker.id);
                          onStartEditMarker(marker.id);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        title={`วงกลมผลวัดจุดที่ ${seqNum} (ลากย้ายอิสระ · ดับเบิลคลิกพิมพ์ตัวเลข)`}
                        className={`relative rounded-full flex flex-col items-center justify-center bg-[#090D14]/94 backdrop-blur-sm border-[3px] shadow-xl select-none touch-none ${
                          isLatest ? 'w-[78px] h-[78px]' : 'w-[70px] h-[70px]'
                        } ${isDraggingLabel ? 'cursor-grabbing ring-2 ring-white' : 'cursor-grab'} ${
                          isSelected && !isDraggingLabel ? 'ring-2 ring-white/80' : ''
                        } ${isGhost ? 'border-dashed' : ''}`}
                        style={{ borderColor: effectiveColor }}
                      >
                        <span
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center font-mono text-[10px] font-bold text-slate-950 border-2 border-[#0B0F17] pointer-events-none"
                          style={{ backgroundColor: effectiveColor }}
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
                            onPointerDown={(e) => handleDragStartPointer(e, marker, 'label', true)}
                            onMouseDown={(e) => handleDragStartMouse(e, marker, 'label', true)}
                            aria-label={`พิมพ์ผลการวัดจุดที่ ${seqNum}`}
                            className="w-[54px] bg-transparent text-center font-mono text-sm font-bold text-white focus:outline-none border-b border-amber-400/80 pb-0.5 tabular-nums cursor-text"
                            placeholder="0.00"
                          />
                        ) : (
                          <span
                            className={`font-mono font-bold text-white leading-none tabular-nums px-1 truncate max-w-full pointer-events-none ${valSizeClass}`}
                          >
                            {marker.value || '0'}
                          </span>
                        )}

                        <span
                          className="font-mono text-[9px] font-semibold leading-none mt-1 truncate max-w-[56px] pointer-events-none"
                          style={{ color: isPastTrim ? '#94A3B8' : marker.color }}
                        >
                          {marker.unit}
                        </span>
                      </div>
                    ) : (
                      <div
                        draggable={false}
                        onDragStart={(e) => e.preventDefault()}
                        onPointerDown={(e) => handleDragStartPointer(e, marker, 'label')}
                        onMouseDown={(e) => handleDragStartMouse(e, marker, 'label')}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          onSelectMarker(marker.id);
                          onStartEditMarker(marker.id);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        title={`กล่องผลวัดจุดที่ ${seqNum} (ลากย้ายอิสระ · ดับเบิลคลิกพิมพ์ตัวเลข)`}
                        className={`w-[198px] sm:w-[216px] rounded-lg bg-[#0B0F17]/94 backdrop-blur-sm px-3 py-2.5 border text-left shadow-xl touch-none select-none ${
                          isDraggingLabel ? 'cursor-grabbing ring-2 ring-white' : 'cursor-grab'
                        } ${isGhost ? 'border-dashed' : ''}`}
                        style={{
                          borderColor: isSelected
                            ? '#F8FAFC'
                            : isPastTrim
                              ? '#64748B'
                              : `${marker.color}CC`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300 leading-none mb-1.5 pointer-events-none">
                          <span className="truncate font-medium">
                            จุดที่ {seqNum} · {marker.label}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0 tabular-nums">
                            {marker.appearTime.toFixed(1)}–{endTime.toFixed(1)}s
                          </span>
                        </div>

                        <div className="flex items-baseline gap-1.5 leading-none">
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
                              onPointerDown={(e) => handleDragStartPointer(e, marker, 'label', true)}
                              onMouseDown={(e) => handleDragStartMouse(e, marker, 'label', true)}
                              className="w-24 bg-transparent font-mono text-xl font-bold text-white border-b border-amber-400 focus:outline-none tabular-nums cursor-text"
                            />
                          ) : (
                            <span className="font-mono text-xl sm:text-2xl font-bold text-white tabular-nums pointer-events-none">
                              {marker.value || '0.0'}
                            </span>
                          )}
                        <span
                          className="font-mono text-xs font-semibold shrink-0"
                          style={{ color: isPastTrim ? '#94A3B8' : marker.color }}
                        >
                          {marker.unit}
                        </span>
                      </div>

                      {marker.note && (
                        <p className="text-[11px] text-slate-300/90 mt-1 line-clamp-1">
                          {marker.note}
                        </p>
                      )}

                      {marker.waveform !== 'none' && (
                        <div className="mt-1.5">
                          <WaveformMini
                            waveform={marker.waveform}
                            color={marker.color}
                            phase={currentTime}
                            height={22}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                  {marker.insetMedia && (
                    <InsetMediaFrame
                      inset={marker.insetMedia}
                      color={marker.color}
                      isSelected={isSelected}
                      isPlaying={isPlaying}
                      interactive={!isPlacementMode && !isEditingZoomBox}
                      parentScale={cScale}
                      centered={true}
                      seqBadge={seqNum}
                      baseOffsetY={0}
                      onSelect={() => onSelectMarker(marker.id)}
                      onUpdate={(patch) => onUpdateInsetMedia(marker.id, patch)}
                    />
                  )}
                  </div>
                </div>
              </div>
            );
          })}

          {(project.textBoxes ?? []).map((tb) => {
            if (!isAnnotationVisibleAt(tb.appearTime, tb.displayDuration, currentTime, project.duration)) {
              return null;
            }
            const p = projectPointToCamera(tb.x, tb.y, zoomCam);
            const bgFill =
              tb.bgColor && tb.bgColor !== 'transparent'
                ? hexToRgba(tb.bgColor, tb.bgOpacity ?? 0.78)
                : 'transparent';
            return (
              <div
                key={`vs-tb-${tb.id}`}
                style={{
                  left: `${p.x}%`,
                  top: `${p.y}%`,
                  color: tb.color,
                  backgroundColor: bgFill,
                  fontSize: `${Math.max(10, Math.round(tb.fontSize * 0.85))}px`,
                  fontWeight: tb.bold ? 700 : 500,
                  borderColor: tb.border ? tb.color : 'transparent',
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 px-2.5 py-1 rounded-md max-w-[75%] whitespace-pre-wrap text-center leading-snug pointer-events-none shadow-lg ${
                  tb.border ? 'border' : ''
                }`}
              >
                {tb.text || 'ข้อความ'}
              </div>
            );
          })}

          {/* Live Cinematic Zoom Focus Brackets & Badge (playback / preview) */}
          {!isEditingZoomBox && zoomCam.active && zoomCam.amount > 0.12 && (
            <div
              className="absolute inset-0 z-20 pointer-events-none"
              style={{ opacity: Math.min(0.9, zoomCam.amount) }}
            >
              <span
                className="absolute top-3 left-3 w-5 h-5 border-t-[2.5px] border-l-[2.5px] rounded-tl"
                style={{ borderColor: zoomCam.activeColor ?? '#22D3EE' }}
              />
              <span
                className="absolute top-3 right-3 w-5 h-5 border-t-[2.5px] border-r-[2.5px] rounded-tr"
                style={{ borderColor: zoomCam.activeColor ?? '#22D3EE' }}
              />
              <span
                className={`absolute left-3 w-5 h-5 border-b-[2.5px] border-l-[2.5px] rounded-bl ${
                  project.showTimelineBar ? 'bottom-8' : 'bottom-3'
                }`}
                style={{ borderColor: zoomCam.activeColor ?? '#22D3EE' }}
              />
              <span
                className={`absolute right-3 w-5 h-5 border-b-[2.5px] border-r-[2.5px] rounded-br ${
                  project.showTimelineBar ? 'bottom-8' : 'bottom-3'
                }`}
                style={{ borderColor: zoomCam.activeColor ?? '#22D3EE' }}
              />
              <span
                className="absolute top-3.5 right-5 px-2 py-0.5 rounded bg-[#090D14]/85 border font-mono text-[10px] font-bold tracking-wide"
                style={{
                  color: zoomCam.activeColor ?? '#22D3EE',
                  borderColor: zoomCam.activeColor ?? '#22D3EE',
                }}
              >
                ZOOM {zoomCam.scale.toFixed(1)}×
              </span>
            </div>
          )}

          {/* Interactive 16:9 Zoom Area Frame Editor ("กรอบพื้นที่ที่จะซูม") */}
          {zoomEditMarker && (() => {
            const zBox = getEffectiveZoomBox(zoomEditMarker, mt, mediaAspect, project.duration);
            const leftPct = zBox.x - zBox.boxWidthPct / 2;
            const topPct = zBox.y - zBox.boxWidthPct / 2;
            const invCornerScale = 1 / Math.max(0.5, stageZoom);
            return (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 z-30 pointer-events-none"
              >
                <div
                  role="region"
                  aria-label="กรอบพื้นที่ที่จะซูม"
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    e.stopPropagation();
                    beginZoomBoxDrag(e.clientX, e.clientY, zoomEditMarker, 'move');
                  }}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${zBox.boxWidthPct}%`,
                    height: `${zBox.boxWidthPct}%`,
                    boxShadow: '0 0 0 9999px rgba(5, 8, 14, 0.56)',
                    borderColor: zoomEditMarker.color,
                  }}
                  className="absolute rounded-md border-2 border-dashed cursor-move pointer-events-auto touch-none"
                >
                  {/* Floating badge showing zoom magnification & duration */}
                  <div
                    style={{
                      transform: `scale(${invCornerScale})`,
                      transformOrigin: 'top left',
                      borderColor: zoomEditMarker.color,
                    }}
                    className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded bg-[#090D14]/92 border text-[10px] font-mono font-bold text-white shadow-lg pointer-events-none whitespace-nowrap"
                  >
                    กรอบซูม {zBox.magnification.toFixed(1)}× · {zBox.duration.toFixed(1)}วิ
                  </div>

                  {/* Subtle center crosshair inside zoom box */}
                  <span
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-px pointer-events-none opacity-65"
                    style={{ backgroundColor: zoomEditMarker.color }}
                  />
                  <span
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-px h-4 pointer-events-none opacity-65"
                    style={{ backgroundColor: zoomEditMarker.color }}
                  />

                  {/* 4 Corner Resize Handles (keep exact 16:9 ratio!) */}
                  {[
                    { id: 'tl', left: '0%', top: '0%', cursor: 'nwse-resize' },
                    { id: 'tr', left: '100%', top: '0%', cursor: 'nesw-resize' },
                    { id: 'bl', left: '0%', top: '100%', cursor: 'nesw-resize' },
                    { id: 'br', left: '100%', top: '100%', cursor: 'nwse-resize' },
                  ].map((c) => (
                    <div
                      key={c.id}
                      title="ลากมุมเพื่อปรับขนาดกรอบพื้นที่ที่จะซูม"
                      onPointerDown={(e) => {
                        if (e.pointerType === 'mouse' && e.button !== 0) return;
                        e.stopPropagation();
                        beginZoomBoxDrag(e.clientX, e.clientY, zoomEditMarker, 'resize');
                      }}
                      style={{
                        left: c.left,
                        top: c.top,
                        cursor: c.cursor,
                        transform: `translate(-50%, -50%) scale(${invCornerScale})`,
                      }}
                      className="absolute w-7 h-7 flex items-center justify-center pointer-events-auto touch-none"
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-[3px] bg-white border-2 shadow-md"
                        style={{ borderColor: zoomEditMarker.color }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Optional Bottom-Right Logo Badge (same size as measurement circle) */}
          {project.showLogo !== false && project.logo?.src && (
            <div className="absolute bottom-9 right-5 z-20 w-[78px] h-[78px] rounded-full overflow-hidden border-[2.5px] border-amber-400/80 bg-[#090D14]/90 shadow-2xl pointer-events-none">
              <img
                src={project.logo.src}
                alt={project.logo.name || 'โลโก้'}
                className="w-full h-full object-cover"
                draggable={false}
              />
            </div>
          )}

          {/* Embedded bottom progress bar inside stage */}
          {project.showTimelineBar && (
            <div className="absolute inset-x-4 bottom-2.5 flex items-center gap-3 pointer-events-none z-20">
              <div className="relative flex-1 h-1 rounded-full bg-white/25 overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-400 rounded-full"
                  style={{
                    width: `${Math.max(0, Math.min(100, (currentTime / project.duration) * 100))}%`,
                  }}
                />
              </div>
              <span className="font-mono text-[11px] font-medium text-slate-100 tabular-nums drop-shadow">
                {formatTimecode(currentTime)} / {formatTimecode(project.duration)}
              </span>
            </div>
          )}
        </div>

        {/* Unclipped Direct-Manipulation Media Selection Box (border + corner resize + top rotate) */}
        {isMediaSelected && !isPlacementMode && !isPanMode && !imgError && (
          <div
            className="absolute inset-0 pointer-events-none z-30"
            style={mediaTransformStyle}
          >
            <div
              ref={mediaBoxRef}
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: `${mediaBaseW}%`,
                height: `${mediaBaseH}%`,
                transform: 'translate(-50%, -50%)',
                boxShadow: `0 0 0 ${borderScalePx}px rgba(34,211,238,0.92)`,
              }}
              className="pointer-events-none"
            >
              {/* Top Rotation Handle */}
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: 0,
                  transform: `translate(-50%, -100%) scale(${invHandleScale})`,
                  transformOrigin: 'bottom center',
                }}
                className="flex flex-col items-center pointer-events-none"
              >
                <button
                  type="button"
                  aria-label="ลากเพื่อหมุนรูปภาพหรือวิดีโอ"
                  title="ลากเพื่อหมุนรูปภาพ/วิดีโอ (กด Shift เพื่อหมุนละเอียด)"
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    e.stopPropagation();
                    beginMediaTransformDrag(e.clientX, e.clientY, 'rotate');
                  }}
                  className="w-6 h-6 rounded-full bg-cyan-400 border-2 border-[#0B0F17] shadow-lg flex items-center justify-center text-[#0B0F17] hover:bg-cyan-300 pointer-events-auto cursor-grab active:cursor-grabbing touch-none"
                >
                  <RotateCw className="w-3 h-3" />
                </button>
                <span className="w-0.5 h-4 bg-cyan-400/90" />
              </div>

              {/* 4 Corner Resize Handles */}
              {[
                { id: 'tl', left: '0%', top: '0%', cursor: 'nwse-resize' },
                { id: 'tr', left: '100%', top: '0%', cursor: 'nesw-resize' },
                { id: 'bl', left: '0%', top: '100%', cursor: 'nesw-resize' },
                { id: 'br', left: '100%', top: '100%', cursor: 'nwse-resize' },
              ].map((c) => (
                <div
                  key={c.id}
                  title="ลากมุมเพื่อย่อหรือขยายรูปภาพ/วิดีโอ"
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    e.stopPropagation();
                    beginMediaTransformDrag(e.clientX, e.clientY, 'resize');
                  }}
                  style={{
                    position: 'absolute',
                    left: c.left,
                    top: c.top,
                    cursor: c.cursor,
                    transform: `translate(-50%, -50%) scale(${invHandleScale})`,
                  }}
                  className="w-7 h-7 flex items-center justify-center pointer-events-auto touch-none"
                >
                  <span className="w-3.5 h-3.5 rounded-[3px] bg-white border-2 border-cyan-500 shadow-md" />
                </div>
              ))}
            </div>
          </div>
        )}
        </div>

        {/* Non-zooming Top-Left Context Pills */}
        <div className="absolute top-2.5 left-2.5 z-40 flex flex-wrap items-center gap-1.5 pointer-events-none">
          {stageZoom > 1 && (
            <div className="pointer-events-auto inline-flex items-center gap-2 rounded-lg bg-[#090D14]/92 border border-amber-500/60 px-2.5 py-1 text-[11px] text-amber-100 backdrop-blur-sm shadow-lg">
              <span className="font-mono font-semibold text-amber-300 tabular-nums">
                ซูม {Math.round(stageZoom * 100)}%
              </span>
              <span className="hidden sm:inline text-slate-300">
                มุมมองแก้จุดเท่านั้น
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  resetStageZoom();
                }}
                className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 hover:bg-amber-500/35 text-[10px] font-medium cursor-pointer"
              >
                100%
              </button>
            </div>
          )}

          {isMediaSelected && !isPlacementMode && !isPanMode && (
            <div className="pointer-events-auto inline-flex items-center gap-2 rounded-lg bg-[#090D14]/92 border border-cyan-500/70 px-2.5 py-1 text-[11px] text-cyan-100 backdrop-blur-sm shadow-lg">
              <span className="font-medium text-cyan-300">กำลังปรับขนาดภาพ</span>
              <span className="hidden md:inline text-slate-300">
                ลากมุมย่อ/ขยาย · ลากด้านบนหมุน · ลากในภาพเลื่อน
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMediaSelected(false);
                }}
                className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/35 text-[10px] font-medium cursor-pointer"
              >
                เสร็จสิ้น
              </button>
            </div>
          )}

          {/* Compact Selected Marker Quick Pill (Lock / Duration / Settings / Delete) */}
          {(() => {
            if (!selectedMarkerId || isPlacementMode || isPanMode || isMediaSelected || draggingTarget) {
              return null;
            }
            const sel = orderedMarkers.find((m) => m.id === selectedMarkerId);
            if (!sel) return null;
            const seq = orderedMarkers.findIndex((m) => m.id === selectedMarkerId) + 1;
            const isLocked = sel.lockedToMedia !== false;
            const curDur = sel.displayDuration ?? 3.5;
            const endTime = getMarkerEndTime(sel, project.duration);
            const remainingToEnd = Math.max(0.5, Number((project.duration - sel.appearTime).toFixed(1)));
            return (
              <div
                ref={quickDurRef}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="relative pointer-events-auto inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-[#090D14]/92 border border-slate-700/90 px-2 py-1 text-[11px] text-slate-100 backdrop-blur-sm shadow-lg"
              >
                <span
                  className="w-4 h-4 rounded-full inline-flex items-center justify-center font-mono text-[10px] font-bold text-slate-950 shrink-0"
                  style={{ backgroundColor: sel.color }}
                >
                  {seq}
                </span>

                {/* Inline Display Duration Stepper (seconds) */}
                <div className="inline-flex items-center gap-0.5 rounded bg-slate-900/90 border border-slate-700/80 px-1 py-0.5">
                  <Timer className="w-3 h-3 text-amber-400 mr-0.5 shrink-0" />
                  <button
                    type="button"
                    onClick={() => onUpdateMarkerDisplayDuration(sel.id, curDur - 0.5)}
                    disabled={curDur <= 0.5}
                    aria-label="ลดเวลาแสดงผลจุดวัด"
                    className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <Minus className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsQuickDurationOpen((v) => !v)}
                    title="คลิกเพื่อเลือกจำนวนวินาทีที่ต้องการแสดงจุดนี้"
                    className="px-1 font-mono text-[10px] font-semibold text-amber-300 hover:text-amber-200 tabular-nums cursor-pointer whitespace-nowrap"
                  >
                    {curDur.toFixed(1)}วิ
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateMarkerDisplayDuration(sel.id, curDur + 0.5)}
                    disabled={curDur >= project.duration}
                    aria-label="เพิ่มเวลาแสดงผลจุดวัด"
                    className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (zoomEditMarkerId === sel.id) {
                      onToggleZoomEdit(null);
                      return;
                    }
                    if (!sel.zoomFocus?.enabled) {
                      const maxVis = Math.max(
                        0.5,
                        Number((endTime - sel.appearTime).toFixed(1))
                      );
                      const base =
                        sel.zoomFocus ??
                        createDefaultZoomFocus(sel.x, sel.y, maxVis, sel.tipAnchor);
                      onUpdateMarkerZoom(sel.id, { ...base, enabled: true });
                    }
                    onToggleZoomEdit(sel.id);
                  }}
                  title="เปิด/ปรับกรอบพื้นที่ที่จะซูมเข้าจุดวัดนี้ และกำหนดระยะเวลาการซูม"
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                    zoomEditMarkerId === sel.id
                      ? 'bg-cyan-400 text-slate-950 font-semibold'
                      : sel.zoomFocus?.enabled
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/30'
                        : 'bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  <Focus className="w-3 h-3" />
                  {sel.zoomFocus?.enabled
                    ? `ซูม ${boxWidthToMagnification(sel.zoomFocus.boxWidthPct ?? DEFAULT_ZOOM_BOX_WIDTH).toFixed(1)}×`
                    : 'กรอบซูม'}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleMarkerLock(sel.id)}
                  title={
                    isLocked
                      ? 'ล็อกติดกับภาพอยู่ (ซูม/ย่อ/ขยายจะไม่เคลื่อน) — คลิกเพื่อปลดล็อก'
                      : 'ไม่ได้ล็อกติดกับภาพ — คลิกเพื่อล็อกให้อยู่จุดเดิมบนภาพ'
                  }
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                    isLocked
                      ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                      : 'bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  {isLocked ? 'ล็อกติดภาพ' : 'ปลดล็อก'}
                </button>
                <button
                  type="button"
                  onClick={onOpenMenu}
                  title="เปิดเมนูตั้งค่าละเอียดของจุดนี้"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 text-[10px] font-medium cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  ตั้งค่า
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteMarker(sel.id)}
                  title="ลบจุดวัดนี้"
                  className="p-0.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-950/60 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>

                {/* Inline Zoom Frame Quick Controls Bar (visible when editing the zoom box) */}
                {zoomEditMarker && (() => {
                  const zBox = getEffectiveZoomBox(zoomEditMarker, mt, mediaAspect, project.duration);
                  const maxVis = Math.max(0.5, Number((endTime - sel.appearTime).toFixed(1)));
                  return (
                    <div className="w-full flex flex-wrap items-center gap-1.5 pt-1.5 mt-0.5 border-t border-slate-700/80">
                      <span className="text-[10px] text-cyan-300 font-semibold whitespace-nowrap">
                        ลากกรอบ/มุมบนภาพ:
                      </span>
                      <div className="inline-flex items-center gap-0.5">
                        {[1.5, 2, 2.5, 3, 4].map((mag) => (
                          <button
                            key={mag}
                            type="button"
                            onClick={() => {
                              const nextW = magnificationToBoxWidth(mag);
                              const half = nextW / 2;
                              onUpdateMarkerZoom(sel.id, {
                                enabled: true,
                                boxWidthPct: nextW,
                                x: Number(Math.max(half, Math.min(100 - half, zBox.x)).toFixed(1)),
                                y: Number(Math.max(half, Math.min(100 - half, zBox.y)).toFixed(1)),
                              });
                            }}
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] border cursor-pointer tabular-nums ${
                              Math.abs(zBox.magnification - mag) < 0.14
                                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                            }`}
                          >
                            {mag}×
                          </button>
                        ))}
                      </div>
                      <div className="inline-flex items-center gap-0.5 rounded bg-slate-900 border border-slate-700 px-1 py-0.5">
                        <span className="text-[10px] text-slate-400 mr-0.5">นาน</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMarkerZoom(sel.id, {
                              duration: Math.max(0.5, Number((zBox.duration - 0.5).toFixed(1))),
                            })
                          }
                          disabled={zBox.duration <= 0.5}
                          className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-300 disabled:opacity-30 cursor-pointer"
                        >
                          <Minus className="w-2.5 h-2.5" />
                        </button>
                        <span className="px-1 font-mono text-[10px] font-semibold text-amber-300 tabular-nums">
                          {zBox.duration.toFixed(1)}วิ
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMarkerZoom(sel.id, {
                              duration: Math.min(maxVis, Number((zBox.duration + 0.5).toFixed(1))),
                            })
                          }
                          disabled={zBox.duration >= maxVis}
                          className="w-4 h-4 rounded hover:bg-slate-700 inline-flex items-center justify-center text-slate-300 disabled:opacity-30 cursor-pointer"
                        >
                          <Plus className="w-2.5 h-2.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onTestMarkerZoom(sel.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-semibold text-[10px] hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-2.5 h-2.5 fill-current" />
                        เล่นทดสอบ
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateMarkerZoom(sel.id, { enabled: false })}
                        className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-200 text-[10px] hover:bg-rose-500/25 cursor-pointer"
                      >
                        ปิดซูม
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleZoomEdit(null)}
                        className="px-2 py-0.5 rounded bg-cyan-500 text-slate-950 font-semibold text-[10px] hover:bg-cyan-400 cursor-pointer"
                      >
                        เสร็จสิ้น
                      </button>
                    </div>
                  );
                })()}

                {isQuickDurationOpen && (
                  <div className="absolute left-0 top-full mt-1.5 z-50 w-60 rounded-xl bg-[#0D121C] border border-slate-700 shadow-2xl p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-200">จุดที่ {seq} แสดงนานกี่วินาที</span>
                      <span className="font-mono text-amber-300 tabular-nums">
                        {sel.appearTime.toFixed(1)}–{endTime.toFixed(1)}s
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={0.5}
                        max={remainingToEnd}
                        step={0.5}
                        value={Math.min(curDur, remainingToEnd)}
                        onChange={(e) => onUpdateMarkerDisplayDuration(sel.id, Number(e.target.value))}
                        className="studio-slider flex-1"
                      />
                      <input
                        type="number"
                        min={0.5}
                        max={project.duration}
                        step={0.5}
                        value={curDur}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) onUpdateMarkerDisplayDuration(sel.id, v);
                        }}
                        aria-label="จำนวนวินาทีที่แสดงจุดวัด"
                        className="w-14 rounded bg-[#090D14] border border-slate-700 px-1.5 py-0.5 text-right font-mono text-xs text-slate-100 focus:outline-none focus:border-amber-500 tabular-nums"
                      />
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {[1, 2, 3, 4, 5, 8, 10].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => onUpdateMarkerDisplayDuration(sel.id, Math.min(project.duration, sec))}
                          className={`py-1 rounded font-mono text-[10px] font-medium border cursor-pointer tabular-nums ${
                            Math.abs(curDur - sec) < 0.05
                              ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                              : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {sec}วิ
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => onUpdateMarkerDisplayDuration(sel.id, remainingToEnd)}
                        className="py-1 rounded text-[10px] font-medium border bg-[#090D14] border-slate-800 text-cyan-300 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        จบคลิป
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Non-zooming Top-Right Live HUD */}
        <div className="absolute top-2.5 right-2.5 z-40 flex flex-col items-end gap-1.5 pointer-events-none">
          {isPlacementMode && (
            <div className="rounded-lg bg-cyan-950/92 border border-cyan-500/70 px-3 py-1.5 text-xs font-medium text-cyan-100 flex items-center gap-2 shadow-lg">
              <Crosshair className="w-3.5 h-3.5 text-cyan-300" />
              <span>คลิกตำแหน่งที่จะวัด</span>
              {hoverCoords && (
                <span className="font-mono text-cyan-300 tabular-nums">
                  {hoverCoords.x.toFixed(1)}%, {hoverCoords.y.toFixed(1)}%
                </span>
              )}
            </div>
          )}

          {draggingTarget && (
            <div className="rounded-lg bg-[#090D14]/92 border border-amber-500/60 px-2.5 py-1 text-[11px] font-mono text-amber-200 flex items-center gap-2 tabular-nums shadow-lg">
              <span className="text-slate-300 font-sans">
                {draggingTarget.part === 'tip' ? 'ปลายลูกศร' : 'วงกลมผลวัด'}
              </span>
              <span>
                X {draggingTarget.x.toFixed(1)}% · Y {draggingTarget.y.toFixed(1)}%
              </span>
            </div>
          )}

          {activeMediaDrag && (
            <div className="rounded-lg bg-[#090D14]/92 border border-cyan-500/70 px-2.5 py-1 text-[11px] font-mono text-cyan-200 flex items-center gap-2 tabular-nums shadow-lg">
              <span className="text-slate-300 font-sans">
                {activeMediaDrag.mode === 'resize'
                  ? 'ขนาดภาพ'
                  : activeMediaDrag.mode === 'rotate'
                    ? 'หมุนภาพ'
                    : 'ตำแหน่งภาพ'}
              </span>
              <span>
                {activeMediaDrag.mode === 'resize' && `${Math.round((activeMediaDrag.scale ?? mt.scale) * 100)}%`}
                {activeMediaDrag.mode === 'rotate' && `${activeMediaDrag.rotation ?? mt.rotation}°`}
                {activeMediaDrag.mode === 'move' &&
                  `X ${(activeMediaDrag.offsetX ?? mt.offsetX).toFixed(1)}% · Y ${(activeMediaDrag.offsetY ?? mt.offsetY).toFixed(1)}%`}
              </span>
            </div>
          )}
        </div>

        {/* Floating Bottom-Right Workspace Zoom & Pan Dock (does NOT affect exported video) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-2.5 right-2.5 z-40 flex items-center gap-1 p-1 rounded-lg bg-[#090D14]/92 border border-slate-700/80 backdrop-blur-sm shadow-xl"
          title="ซูมมุมมองพื้นที่แก้ไขเพื่อวางจุดมาร์กให้แม่นยำขึ้น (เลื่อนลูกกลิ้งเมาส์หรือถ่างนิ้วบนภาพได้)"
        >
          {stageZoom > 1 && (
            <>
              <button
                type="button"
                onClick={() => {
                  setIsMediaSelected(false);
                  setIsPanMode((v) => !v);
                }}
                title={isPanMode ? 'กลับโหมดแก้ไขจุดมาร์ก/ภาพ' : 'โหมดมือลากเลื่อนมุมมองภาพ'}
                className={`h-6 px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                  isPanMode
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Hand className="w-3 h-3" />
                <span className="hidden sm:inline">เลื่อน</span>
              </button>
              <span className="w-px h-4 bg-slate-700 mx-0.5" aria-hidden="true" />
            </>
          )}

          <button
            type="button"
            onClick={() => {
              const steps = [1, 1.5, 2, 2.5, 3, 4];
              const prev = [...steps].reverse().find((s) => s < stageZoom - 0.05) ?? 1;
              zoomAtPoint(prev);
            }}
            disabled={stageZoom <= 1.01}
            title="ซูมออก"
            aria-label="ซูมออกมุมมองแก้ไข"
            className="h-6 w-6 inline-flex items-center justify-center rounded-md text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={resetStageZoom}
            title="คลิกเพื่อรีเซ็ตมุมมองเป็น 100%"
            className={`h-6 px-1.5 min-w-[42px] rounded-md font-mono text-[10px] font-semibold tabular-nums cursor-pointer transition-colors ${
              stageZoom > 1
                ? 'text-amber-300 hover:bg-amber-500/15'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            {Math.round(stageZoom * 100)}%
          </button>

          <button
            type="button"
            onClick={() => {
              const steps = [1, 1.5, 2, 2.5, 3, 4];
              const next = steps.find((s) => s > stageZoom + 0.05) ?? 4;
              zoomAtPoint(next);
            }}
            disabled={stageZoom >= 3.99}
            title="ซูมเข้าเพื่อแก้ไขจุดมาร์กให้ละเอียดขึ้น"
            aria-label="ซูมเข้ามุมมองแก้ไข"
            className="h-6 w-6 inline-flex items-center justify-center rounded-md text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Transport & Playback Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
        {/* Left: Playback controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-slate-100 text-slate-950 font-semibold text-sm hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            {isPlaying ? 'หยุด' : 'เล่น'}
          </button>

          <button
            type="button"
            onClick={onRestart}
            title="กลับไปวินาทีที่ 0"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:border-slate-600 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <div className="ml-1 font-mono text-sm tabular-nums text-slate-300 whitespace-nowrap">
            <span className="text-slate-50 font-semibold">{formatTimecode(currentTime)}</span>
            <span className="text-slate-600 mx-1.5">/</span>
            <span>{formatTimecode(project.duration)}</span>
          </div>
        </div>

        {/* Right hint: clip duration & fullscreen moved to New Project / Settings / Top bar */}
        <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-400 whitespace-nowrap">
          <span>แก้ไขเวลาคลิปได้ที่เมนู &ldquo;เมนู &gt; ตั้งค่า/เวลา&rdquo;</span>
        </div>
      </div>
    </section>
  );
}
