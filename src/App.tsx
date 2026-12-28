import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { TopBar } from './components/TopBar';
import { VideoStage } from './components/VideoStage';
import { SplitStage } from './components/SplitStage';
import { MarkerInspector } from './components/MarkerInspector';
import { Timeline } from './components/Timeline';
import { ExportModal } from './components/ExportModal';
import { PreviewModal } from './components/PreviewModal';
import { BootScreen } from './components/BootScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AdminModal } from './components/AdminModal';
import { NewProjectModal } from './components/NewProjectModal';
import {
  ChangePasswordModal,
  UserLinkGate,
  type UserLinkSession,
} from './components/UserLinkGate';
import { db, handleFirestoreError, OperationType } from './firebase';
import { tickEngine } from './audio/tickEngine';
import { bgmEngine } from './audio/bgmEngine';
import type {
  BgmTrackId,
  DashedLineAnnotation,
  InsetMedia,
  MarkerPoint,
  MediaAsset,
  MediaTransform,
  StudioProject,
  TextBoxAnnotation,
  TickProfile,
} from './types';
import {
  DEFAULT_CALLOUT_SCALE,
  DEFAULT_MARKER_SIZE,
  DEFAULT_MARKER_STYLE,
  DEFAULT_MAX_MARKERS,
  DEFAULT_MEDIA_TRANSFORM,
  MARKER_COLORS,
  MAX_DURATION,
  MAX_MARKERS_LIMIT,
  MIN_DURATION,
  SAMPLE_SCENES,
  clampDuration,
  clampInsetScale,
  clampMaxMarkers,
  computeInitialLabelPos,
  createDefaultProject,
  createDefaultZoomFocus,
  getMarkerEndTime,
  getMarkerLeadInSec,
  sortMarkersByTime,
} from './types';
import { getEffectiveMarkerCoords, stagePctToMediaAnchor } from './utils/mediaCoords';
import { clampRightBoxWidth, clampSplitPct, normalizeDegrees } from './utils/zoomCamera';

const STORAGE_KEY = 'signalmark_project_v2';
const SPLIT_COMPACT_FLAG = 'signalmark_split_compact_v1';
const SPLIT_COMPACT_V2_FLAG = 'signalmark_split_compact_v2';

function hasSavedDraftInStorage(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<StudioProject> | null;
    if (!parsed || typeof parsed !== 'object') return false;
    // Treat as an existing unfinished draft if it has markers OR a custom project title / non-empty setup
    if (Array.isArray(parsed.markers) && parsed.markers.length > 0) return true;
    if (Array.isArray(parsed.textBoxes) && parsed.textBoxes.length > 0) return true;
    if (Array.isArray(parsed.dashedLines) && parsed.dashedLines.length > 0) return true;
    if (typeof parsed.title === 'string' && parsed.title.trim() !== '' && parsed.title !== 'โปรเจกต์ใหม่') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function loadInitialProject(): StudioProject {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultProject();
    const parsed = JSON.parse(raw) as StudioProject;
    if (!parsed || !Array.isArray(parsed.markers)) {
      return createDefaultProject();
    }
    const base = createDefaultProject();
    // Blob URLs expire across reloads; restore default sample image if previous media was a blob URL
    const validMedia =
      parsed.media?.src && !parsed.media.src.startsWith('blob:')
        ? parsed.media
        : base.media;

    const safeNum = (val: unknown, fallback: number, min: number, max: number) =>
      typeof val === 'number' && Number.isFinite(val)
        ? Math.max(min, Math.min(max, val))
        : fallback;

    const savedMaxMarkers = clampMaxMarkers(parsed.maxMarkers ?? DEFAULT_MAX_MARKERS);
    const effectiveMax = Math.min(
      MAX_MARKERS_LIMIT,
      Math.max(savedMaxMarkers, parsed.markers.length)
    );

    const loadedTransform: MediaTransform = {
      ...DEFAULT_MEDIA_TRANSFORM,
      ...(parsed.mediaTransform ?? {}),
    };

    const cleanMarkers = parsed.markers.slice(0, effectiveMax).map((m) => {
      const mx = safeNum(m.x, 50, 1, 99);
      const my = safeNum(m.y, 50, 1, 99);
      const offset = computeInitialLabelPos(mx, my);
      const lx = safeNum(m.labelX, offset.labelX, 1, 99);
      const ly = safeNum(m.labelY, offset.labelY, 1, 99);
      const lockedToMedia = m.lockedToMedia !== false;
      return {
        ...m,
        x: mx,
        y: my,
        displayDuration: Math.max(0.5, safeNum(m.displayDuration, 3.5, 0.5, 30)),
        labelX: lx,
        labelY: ly,
        lockedToMedia,
        tipAnchor: m.tipAnchor ?? stagePctToMediaAnchor(mx, my, loadedTransform, 16 / 9),
        labelAnchor: m.labelAnchor ?? stagePctToMediaAnchor(lx, ly, loadedTransform, 16 / 9),
        markerStyle: m.markerStyle ?? DEFAULT_MARKER_STYLE,
        markerSize: safeNum(m.markerSize, DEFAULT_MARKER_SIZE, 0.35, 2.0),
        calloutScale: safeNum(m.calloutScale, DEFAULT_CALLOUT_SCALE, 0.45, 1.5),
        insetMedia:
          m.insetMedia?.src && !m.insetMedia.src.startsWith('blob:')
            ? {
                ...m.insetMedia,
                scale: clampInsetScale(m.insetMedia.scale),
                offsetX: safeNum(m.insetMedia.offsetX, 0, -600, 600),
                offsetY: safeNum(m.insetMedia.offsetY, 0, -500, 500),
                aspect:
                  typeof m.insetMedia.aspect === 'number' &&
                  Number.isFinite(m.insetMedia.aspect) &&
                  m.insetMedia.aspect > 0.2
                    ? m.insetMedia.aspect
                    : undefined,
              }
            : null,
        zoomFocus:
          m.zoomFocus && typeof m.zoomFocus === 'object'
            ? {
                enabled: Boolean(m.zoomFocus.enabled),
                x: safeNum(m.zoomFocus.x, mx, 10, 90),
                y: safeNum(m.zoomFocus.y, my, 10, 90),
                anchor:
                  m.zoomFocus.anchor &&
                  Number.isFinite(m.zoomFocus.anchor.u) &&
                  Number.isFinite(m.zoomFocus.anchor.v)
                    ? { u: m.zoomFocus.anchor.u, v: m.zoomFocus.anchor.v }
                    : undefined,
                boxWidthPct: safeNum(m.zoomFocus.boxWidthPct, 44, 20, 85),
                duration: safeNum(m.zoomFocus.duration, 3.0, 0.5, 180),
                transitionSec: safeNum(m.zoomFocus.transitionSec, 0.45, 0.12, 1.5),
              }
            : null,
      };
    });

    let migratedSplitPct = parsed.overviewSplitPct;
    try {
      if (!localStorage.getItem(SPLIT_COMPACT_FLAG)) {
        if (typeof migratedSplitPct === 'number' && Number.isFinite(migratedSplitPct)) {
          migratedSplitPct = Math.max(15, Math.min(65, Math.round(migratedSplitPct - 20)));
        } else {
          migratedSplitPct = 22;
        }
        localStorage.setItem(SPLIT_COMPACT_FLAG, '1');
      }
      if (!localStorage.getItem(SPLIT_COMPACT_V2_FLAG)) {
        if (typeof migratedSplitPct === 'number' && Number.isFinite(migratedSplitPct)) {
          migratedSplitPct = Math.max(10, Math.min(65, Math.round(migratedSplitPct * 0.6)));
        } else {
          migratedSplitPct = 13;
        }
        localStorage.setItem(SPLIT_COMPACT_V2_FLAG, '1');
      }
    } catch {
      // Ignore storage access errors
    }

    return {
      ...base,
      ...parsed,
      duration: clampDuration(parsed.duration ?? base.duration),
      maxMarkers: savedMaxMarkers,
      videoVolume: typeof parsed.videoVolume === 'number' ? parsed.videoVolume : 1,
      bgmTrack:
        parsed.bgmTrack === 'tech' ||
        parsed.bgmTrack === 'calm' ||
        parsed.bgmTrack === 'upbeat' ||
        parsed.bgmTrack === 'custom'
          ? parsed.bgmTrack
          : 'none',
      bgmVolume: typeof parsed.bgmVolume === 'number' ? parsed.bgmVolume : 0.28,
      bgmMuted: Boolean(parsed.bgmMuted),
      bgmCustomSrc: typeof parsed.bgmCustomSrc === 'string' ? parsed.bgmCustomSrc : null,
      bgmCustomName: typeof parsed.bgmCustomName === 'string' ? parsed.bgmCustomName : null,
      media: validMedia,
      mediaTransform: loadedTransform,
      markers: cleanMarkers,
      textBoxes: Array.isArray(parsed.textBoxes)
        ? parsed.textBoxes.filter((tb) => tb && typeof tb.id === 'string')
        : [],
      dashedLines: Array.isArray(parsed.dashedLines)
        ? parsed.dashedLines.filter((dl) => dl && typeof dl.id === 'string')
        : [],
      stageLayout: parsed.stageLayout === 'single' ? 'single' : 'split',
      overviewSplitPct: clampSplitPct(migratedSplitPct),
      rightViewRotation:
        typeof parsed.rightViewRotation === 'number'
          ? normalizeDegrees(parsed.rightViewRotation)
          : 0,
      splitViewBox:
        parsed.splitViewBox &&
        typeof parsed.splitViewBox.x === 'number' &&
        typeof parsed.splitViewBox.y === 'number' &&
        typeof parsed.splitViewBox.boxWidthPct === 'number'
          ? {
              x: Math.max(0, Math.min(100, parsed.splitViewBox.x)),
              y: Math.max(0, Math.min(100, parsed.splitViewBox.y)),
              boxWidthPct: clampRightBoxWidth(parsed.splitViewBox.boxWidthPct),
            }
          : { x: 50, y: 50, boxWidthPct: 60 },
    };
  } catch {
    return createDefaultProject();
  }
}

export default function App() {
  const [project, setProject] = useState<StudioProject>(() => loadInitialProject());
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isPlacementMode, setIsPlacementMode] = useState<boolean>(false);
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(
    () => project.markers[0]?.id ?? null
  );
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [sampleIndex, setSampleIndex] = useState<number>(0);
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const [isTimelineOpen, setIsTimelineOpen] = useState<boolean>(false);
  const [zoomEditMarkerId, setZoomEditMarkerId] = useState<string | null>(null);
  const [showBootScreen, setShowBootScreen] = useState<boolean>(true);
  const [hasSavedDraft, setHasSavedDraft] = useState<boolean>(() => hasSavedDraftInStorage());
  const [isStartupNewProject, setIsStartupNewProject] = useState<boolean>(
    () => !hasSavedDraftInStorage()
  );
  const [showNewProjectModal, setShowNewProjectModal] = useState<boolean>(
    () => !hasSavedDraftInStorage()
  );
  const [isAdminOpen, setIsAdminOpen] = useState<boolean>(false);
  const [linkIdParam] = useState<string | null>(() => {
    try {
      const u = new URLSearchParams(window.location.search).get('u')?.trim();
      return u || null;
    } catch {
      return null;
    }
  });
  const [userSession, setUserSession] = useState<UserLinkSession | null>(null);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState<boolean>(false);
  const [userRevokedReason, setUserRevokedReason] = useState<string | null>(null);
  const [defaultNewMarkerDuration, setDefaultNewMarkerDuration] = useState<number>(3.5);
  const [mediaAspect, setMediaAspect] = useState<number>(16 / 9);
  const [nudgeTarget, setNudgeTarget] = useState<'tip' | 'label'>('tip');
  const [nudgeStep, setNudgeStep] = useState<number>(0.5);
  const [toast, setToast] = useState<string | null>(null);

  const mediaAspectRef = useRef<number>(16 / 9);
  mediaAspectRef.current = mediaAspect;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastFrameTimeRef = useRef<number | null>(null);
  const prevPlaybackTimeRef = useRef<number>(currentTime);
  const toastTimerRef = useRef<number | null>(null);
  const objectUrlsRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  // Persist project config to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    } catch {
      // Ignore storage quota issues
    }
  }, [project]);

  // Warn before accidental page refresh, tab close, or swipe-away when a project is active
  const hasActiveWork =
    hasSavedDraft ||
    project.markers.length > 0 ||
    (project.textBoxes?.length ?? 0) > 0 ||
    (project.dashedLines?.length ?? 0) > 0 ||
    project.media.src.startsWith('blob:') ||
    (project.title.trim() !== '' && project.title !== 'โปรเจกต์ใหม่');

  useEffect(() => {
    if (!hasActiveWork) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasActiveWork]);

  // Revoke object URLs on unmount
  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Real-time single-document revocation watcher while a user link session is active
  useEffect(() => {
    if (!userSession) return;
    const ref = doc(db, 'userLinks', userSession.linkId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          setIsPlaying(false);
          setIsChangePasswordOpen(false);
          setUserRevokedReason('ลิงก์นี้ถูกลบโดยผู้ดูแลระบบแล้ว');
          setUserSession(null);
          return;
        }
        const data = snap.data();
        const expMs = data.expiresAt?.toMillis?.() ?? 0;
        if (data.isExpired) {
          setIsPlaying(false);
          setIsChangePasswordOpen(false);
          setUserRevokedReason('ลิงก์นี้ถูกสั่งหมดอายุโดยผู้ดูแลระบบ (Admin) แล้ว');
          setUserSession(null);
          return;
        }
        if (expMs <= Date.now()) {
          setIsPlaying(false);
          setIsChangePasswordOpen(false);
          setUserRevokedReason('ลิงก์นี้หมดอายุการใช้งานแล้ว กรุณาติดต่อผู้ดูแลระบบ');
          setUserSession(null);
          return;
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, `userLinks/${userSession.linkId}`);
        } catch {
          // Keep session intact on transient offline hiccup
        }
      }
    );
    return () => unsub();
  }, [userSession]);

  // Sync video element with playback & trim offset
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || project.media.kind !== 'video') return;

    const target = project.trimStart + currentTime;
    if (!isPlaying) {
      if (!vid.paused) vid.pause();
      if (Math.abs(vid.currentTime - target) > 0.12) {
        try {
          vid.currentTime = target;
        } catch {
          // Ignore seek before ready
        }
      }
    } else if (vid.paused) {
      vid.currentTime = target;
      vid.play().catch(() => {});
    }
  }, [isPlaying, currentTime, project.trimStart, project.media.kind, project.media.src]);

  // Precision RAF playback loop + edge-triggered "tick" SFX
  useEffect(() => {
    if (!isPlaying) {
      lastFrameTimeRef.current = null;
      return;
    }

    let rafId = 0;
    const triggeredIds = new Set<string>();
    let localPrev = prevPlaybackTimeRef.current;

    const step = (now: number) => {
      if (lastFrameTimeRef.current === null) {
        lastFrameTimeRef.current = now;
      }
      const dt = Math.min(0.1, (now - lastFrameTimeRef.current) / 1000);
      lastFrameTimeRef.current = now;

      const next = localPrev + dt;
      if (project.tickEnabled && project.tickVolume > 0) {
        const ordered = sortMarkersByTime(project.markers).filter(
          (m) => m.appearTime <= project.duration
        );
        for (const m of ordered) {
          const triggerAt = m.appearTime + getMarkerLeadInSec(m, project.duration);
          if (!triggeredIds.has(m.id) && localPrev < triggerAt && next >= triggerAt) {
            triggeredIds.add(m.id);
            tickEngine.playTick(project.tickProfile, project.tickVolume);
          }
        }
      }

      if (next >= project.duration) {
        setCurrentTime(project.duration);
        setIsPlaying(false);
        const vid = videoRef.current;
        if (vid) vid.pause();
        prevPlaybackTimeRef.current = project.duration;
        return;
      }

      localPrev = next;
      prevPlaybackTimeRef.current = next;
      setCurrentTime(next);

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, project.duration, project.markers, project.tickEnabled, project.tickProfile, project.tickVolume]);

  // Synchronize background music with play/pause and volume changes
  useEffect(() => {
    const activeTrack: BgmTrackId = project.bgmMuted ? 'none' : (project.bgmTrack ?? 'none');
    const vol = Math.max(0, Math.min(1, project.bgmVolume ?? 0.28));
    if (isPlaying && activeTrack !== 'none' && vol > 0) {
      bgmEngine.startLive(activeTrack, project.bgmCustomSrc, vol, currentTime, project.duration);
    } else {
      bgmEngine.stopLive();
    }
    return () => {
      if (!isPlaying) bgmEngine.stopLive();
    };
  }, [isPlaying, project.bgmTrack, project.bgmCustomSrc, project.bgmVolume, project.bgmMuted, project.duration]);

  useEffect(() => {
    return () => bgmEngine.stopLive();
  }, []);

  const handleTogglePlay = useCallback(() => {
    // Unlock audio context immediately on user click
    tickEngine.getContext();

    if (isPlaying) {
      setIsPlaying(false);
      return;
    }

    // Restart cleanly if playhead sits at the end
    const startingAtZero = currentTime >= project.duration - 0.05;
    if (startingAtZero) {
      setCurrentTime(0);
      prevPlaybackTimeRef.current = -0.01;
      // Trigger marker at 0.0s immediately if one exists
      if (project.tickEnabled) {
        const atZero = project.markers.some((m) => m.appearTime === 0);
        if (atZero) {
          tickEngine.playTick(project.tickProfile, project.tickVolume);
        }
      }
    } else if (project.tickEnabled && currentTime === 0) {
      prevPlaybackTimeRef.current = -0.01;
      const atZero = project.markers.some((m) => m.appearTime === 0);
      if (atZero) {
        tickEngine.playTick(project.tickProfile, project.tickVolume);
      }
    }

    setIsPlacementMode(false);
    setZoomEditMarkerId(null);
    setIsPlaying(true);
  }, [currentTime, isPlaying, project.duration, project.markers, project.tickEnabled, project.tickProfile, project.tickVolume]);

  const handleRestart = useCallback(() => {
    tickEngine.getContext();
    bgmEngine.stopLive();
    setCurrentTime(0);
    prevPlaybackTimeRef.current = -0.01;
    const vid = videoRef.current;
    if (vid && project.media.kind === 'video') {
      vid.currentTime = project.trimStart;
    }
  }, [project.media.kind, project.trimStart]);

  const handleSeek = useCallback(
    (time: number) => {
      const clamped = Math.max(0, Math.min(project.duration, time));
      setCurrentTime(clamped);
      prevPlaybackTimeRef.current = clamped;
      const vid = videoRef.current;
      if (vid && project.media.kind === 'video') {
        try {
          vid.currentTime = project.trimStart + clamped;
        } catch {
          // Ignore seek errors
        }
      }
    },
    [project.duration, project.media.kind, project.trimStart]
  );

  const handleAddMarkerAt = useCallback(
    (x: number, y: number) => {
      setProject((prev) => {
        const limit = clampMaxMarkers(prev.maxMarkers ?? DEFAULT_MAX_MARKERS);
        if (prev.markers.length >= limit) {
          showToast(`เพิ่มจุดมาร์กได้สูงสุด ${limit} จุด (ปรับเพิ่มจำนวนจุดได้ที่แถบด้านขวา)`);
          return prev;
        }

        const nextIndex = prev.markers.length;
        const color = MARKER_COLORS[nextIndex % MARKER_COLORS.length].hex;
        const latestEnd = prev.markers.reduce(
          (max, m) => Math.max(max, getMarkerEndTime(m, prev.duration)),
          0
        );
        const suggestedTime = Math.min(
          Math.max(0, prev.duration - 1.5),
          prev.markers.length === 0 ? 1.5 : Number(latestEnd.toFixed(1))
        );
        const defaultDur = Number(
          Math.max(
            0.5,
            Math.min(defaultNewMarkerDuration, Math.max(0.5, prev.duration - suggestedTime))
          ).toFixed(1)
        );
        const { labelX, labelY } = computeInitialLabelPos(x, y);
        const mt = prev.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
        const tipAnchor = stagePctToMediaAnchor(x, y, mt, mediaAspectRef.current);
        const labelAnchor = stagePctToMediaAnchor(labelX, labelY, mt, mediaAspectRef.current);

        const newMarker: MarkerPoint = {
          id: `m-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          label: `จุดวัดที่ ${nextIndex + 1}`,
          category: 'electrical',
          measurementType: 'voltage_dc',
          value: '',
          unit: 'V DC',
          note: '',
          appearTime: Math.max(0, suggestedTime),
          displayDuration: defaultDur,
          x,
          y,
          labelX,
          labelY,
          lockedToMedia: true,
          tipAnchor,
          labelAnchor,
          color,
          markerStyle: DEFAULT_MARKER_STYLE,
          markerSize: DEFAULT_MARKER_SIZE,
          calloutScale: DEFAULT_CALLOUT_SCALE,
          waveform: 'none',
          placement: 'auto',
        };

        setSelectedMarkerId(newMarker.id);
        setEditingMarkerId(newMarker.id);
        setCurrentTime(newMarker.appearTime);
        setIsPlacementMode(false);
        showToast('ปักและล็อกตำแหน่งติดภาพแล้ว · แตะลากจุดหรือดับเบิลคลิกพิมพ์ค่าได้');

        return {
          ...prev,
          markers: [...prev.markers, newMarker],
        };
      });
    },
    [defaultNewMarkerDuration, showToast]
  );

  const handleAddMarkerImmediate = useCallback(() => {
    const limit = clampMaxMarkers(project.maxMarkers ?? DEFAULT_MAX_MARKERS);
    if (project.markers.length >= limit) {
      showToast(`เพิ่มจุดมาร์กได้สูงสุด ${limit} จุด (ปรับเพิ่มจำนวนจุดได้ในเมนูเพิ่มจุดมาร์ก)`);
      return;
    }
    // Stagger position slightly around center so repeated quick-adds don't stack identically
    const idx = project.markers.length;
    const offsets = [
      { dx: 0, dy: 0 },
      { dx: 10, dy: -8 },
      { dx: -10, dy: 8 },
      { dx: 10, dy: 8 },
      { dx: -10, dy: -8 },
      { dx: 18, dy: 0 },
      { dx: -18, dy: 0 },
      { dx: 0, dy: -16 },
      { dx: 0, dy: 16 },
    ];
    const off = offsets[idx % offsets.length];
    const x = Number(Math.max(10, Math.min(90, 50 + off.dx)).toFixed(1));
    const y = Number(Math.max(12, Math.min(86, 50 + off.dy)).toFixed(1));
    setIsPlaying(false);
    setIsMenuOpen(false);
    handleAddMarkerAt(x, y);
  }, [handleAddMarkerAt, project.markers.length, project.maxMarkers, showToast]);

  const handleQuickAddMarker = useCallback(() => {
    const limit = clampMaxMarkers(project.maxMarkers ?? DEFAULT_MAX_MARKERS);
    if (project.markers.length >= limit) {
      showToast(`เพิ่มจุดมาร์กได้สูงสุด ${limit} จุด (ปรับเพิ่มจำนวนจุดได้ในเมนู)`);
      return;
    }
    setIsPlaying(false);
    setEditingMarkerId(null);
    setIsMenuOpen(false);
    setIsPlacementMode(true);
    showToast('คลิกตำแหน่งบนวิดีโอเพื่อวางและล็อกจุดวัด');
  }, [project.markers.length, project.maxMarkers, showToast]);

  const handleChangeMaxMarkers = useCallback(
    (rawMax: number) => {
      const nextMax = clampMaxMarkers(rawMax);
      setProject((prev) => {
        if (prev.markers.length >= nextMax) {
          setIsPlacementMode(false);
        }
        if (prev.markers.length > nextMax) {
          showToast(
            `ตั้งจำนวนจุดสูงสุด ${nextMax} จุดแล้ว (ยังมีจุดเดิมอยู่ ${prev.markers.length} จุด ไม่ได้ลบทิ้ง)`
          );
        } else {
          showToast(`ตั้งจำนวนจุดมาร์กสูงสุดเป็น ${nextMax} จุด`);
        }
        return { ...prev, maxMarkers: nextMax };
      });
    },
    [showToast]
  );

  const handleUpdateMarker = useCallback((id: string, patch: Partial<MarkerPoint>) => {
    setProject((prev) => {
      const mt = prev.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
      const aspect = mediaAspectRef.current;
      return {
        ...prev,
        markers: prev.markers.map((m) => {
          if (m.id !== id) return m;
          const next = { ...m, ...patch };
          const eff = getEffectiveMarkerCoords(m, mt, aspect);

          // Re-anchor tip when X/Y are edited manually
          if (patch.x !== undefined || patch.y !== undefined) {
            const nx = patch.x ?? eff.x;
            const ny = patch.y ?? eff.y;
            next.x = nx;
            next.y = ny;
            next.tipAnchor = stagePctToMediaAnchor(nx, ny, mt, aspect);
          }

          // Re-anchor label when labelX/labelY are edited manually
          if (patch.labelX !== undefined || patch.labelY !== undefined) {
            const nlx = patch.labelX ?? eff.labelX;
            const nly = patch.labelY ?? eff.labelY;
            next.labelX = nlx;
            next.labelY = nly;
            next.labelAnchor = stagePctToMediaAnchor(nlx, nly, mt, aspect);
          }

          // When toggling lock ON, capture current visual coordinates as exact media anchors
          if (patch.lockedToMedia === true && m.lockedToMedia === false) {
            next.tipAnchor = stagePctToMediaAnchor(next.x, next.y, mt, aspect);
            next.labelAnchor = stagePctToMediaAnchor(next.labelX, next.labelY, mt, aspect);
          }

          // When toggling lock OFF, bake current projected coordinates into raw stage %
          if (patch.lockedToMedia === false && m.lockedToMedia !== false) {
            next.x = eff.x;
            next.y = eff.y;
            next.labelX = eff.labelX;
            next.labelY = eff.labelY;
          }

          return next;
        }),
      };
    });
  }, []);

  const handleToggleMarkerLock = useCallback(
    (id: string) => {
      setProject((prev) => {
        const mt = prev.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
        const aspect = mediaAspectRef.current;
        return {
          ...prev,
          markers: prev.markers.map((m) => {
            if (m.id !== id) return m;
            const currentlyLocked = m.lockedToMedia !== false;
            const eff = getEffectiveMarkerCoords(m, mt, aspect);
            if (currentlyLocked) {
              showToast('ปลดล็อกจุดวัดจากภาพแล้ว (อยู่กับตำแหน่งหน้าจอ)');
              return {
                ...m,
                lockedToMedia: false,
                x: eff.x,
                y: eff.y,
                labelX: eff.labelX,
                labelY: eff.labelY,
              };
            }
            showToast('ล็อกจุดวัดติดกับภาพแล้ว — ซูม/ย่อ/ขยายจะไม่เคลื่อน');
            return {
              ...m,
              lockedToMedia: true,
              x: m.x,
              y: m.y,
              labelX: m.labelX,
              labelY: m.labelY,
              tipAnchor: stagePctToMediaAnchor(m.x, m.y, mt, aspect),
              labelAnchor: stagePctToMediaAnchor(m.labelX, m.labelY, mt, aspect),
            };
          }),
        };
      });
    },
    [showToast]
  );

  const handleMoveMarkerPart = useCallback(
    (id: string, part: 'tip' | 'label', x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const sx = Number(Math.max(1, Math.min(99, x)).toFixed(1));
      const sy = Number(Math.max(1, Math.min(99, y)).toFixed(1));
      setProject((prev) => {
        const mt = prev.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
        const aspect = mediaAspectRef.current;
        const anchor = stagePctToMediaAnchor(sx, sy, mt, aspect);
        return {
          ...prev,
          markers: prev.markers.map((m) => {
            if (m.id !== id) return m;
            return part === 'tip'
              ? { ...m, x: sx, y: sy, tipAnchor: anchor }
              : { ...m, labelX: sx, labelY: sy, labelAnchor: anchor };
          }),
        };
      });
    },
    []
  );

  const handleUpdateMediaTransform = useCallback((patch: Partial<MediaTransform>) => {
    setProject((prev) => ({
      ...prev,
      mediaTransform: {
        ...(prev.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM),
        ...patch,
      },
    }));
  }, []);

  const handleResetMediaTransform = useCallback(() => {
    setProject((prev) => ({
      ...prev,
      mediaTransform: { ...DEFAULT_MEDIA_TRANSFORM },
    }));
    showToast('รีเซ็ตขนาดและการหมุนภาพ/วิดีโอแล้ว');
  }, [showToast]);

  const handleApplyStyleToAll = useCallback(
    (markerStyle: MarkerPoint['markerStyle'], markerSize: number, calloutScale: number) => {
      setProject((prev) => ({
        ...prev,
        markers: prev.markers.map((m) => ({
          ...m,
          markerStyle: markerStyle ?? DEFAULT_MARKER_STYLE,
          markerSize,
          calloutScale,
        })),
      }));
      showToast('นำรูปแบบและขนาดนี้ไปใช้กับทุกจุดแล้ว');
    },
    [showToast]
  );

  const handleUpdateMarkerZoom = useCallback(
    (id: string, patch: Partial<NonNullable<MarkerPoint['zoomFocus']>>) => {
      setProject((prev) => {
        const mt = prev.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
        const aspect = mediaAspectRef.current;
        return {
          ...prev,
          markers: prev.markers.map((m) => {
            if (m.id !== id) return m;
            const maxVis = Math.max(
              0.5,
              Number((getMarkerEndTime(m, prev.duration) - m.appearTime).toFixed(1))
            );
            const eff = getEffectiveMarkerCoords(m, mt, aspect);
            const base =
              m.zoomFocus ??
              createDefaultZoomFocus(eff.x, eff.y, maxVis, m.tipAnchor);
            const next = { ...base, ...patch };
            next.duration = Number(
              Math.max(0.5, Math.min(maxVis, next.duration ?? maxVis)).toFixed(1)
            );
            return { ...m, zoomFocus: next };
          }),
        };
      });
    },
    []
  );

  const handleTestMarkerZoom = useCallback(
    (id: string) => {
      const target = project.markers.find((m) => m.id === id);
      if (!target) return;
      tickEngine.getContext();
      setZoomEditMarkerId(null);
      setIsMenuOpen(false);
      setEditingMarkerId(null);
      setSelectedMarkerId(id);
      const start = Math.max(0, Math.min(project.duration - 0.5, target.appearTime));
      setCurrentTime(start);
      prevPlaybackTimeRef.current = start - 0.01;
      const vid = videoRef.current;
      if (vid && project.media.kind === 'video') {
        try {
          vid.currentTime = project.trimStart + start;
        } catch {
          // Ignore seek errors
        }
      }
      if (project.tickEnabled) {
        tickEngine.playTick(project.tickProfile, project.tickVolume);
      }
      setIsPlaying(true);
    },
    [project.duration, project.markers, project.media.kind, project.tickEnabled, project.tickProfile, project.tickVolume, project.trimStart]
  );

  const handleDeleteMarker = useCallback(
    (id: string) => {
      setProject((prev) => {
        const nextMarkers = prev.markers.filter((m) => m.id !== id);
        if (selectedMarkerId === id) {
          setSelectedMarkerId(nextMarkers[0]?.id ?? null);
        }
        return { ...prev, markers: nextMarkers };
      });
      setZoomEditMarkerId((cur) => (cur === id ? null : cur));
      showToast('ลบจุดมาร์กแล้ว');
    },
    [selectedMarkerId, showToast]
  );

  const handleDuplicateMarker = useCallback(
    (id: string) => {
      setProject((prev) => {
        const limit = clampMaxMarkers(prev.maxMarkers ?? DEFAULT_MAX_MARKERS);
        if (prev.markers.length >= limit) {
          showToast(`เพิ่มจุดมาร์กได้สูงสุด ${limit} จุด (ปรับเพิ่มจำนวนจุดได้ที่แถบด้านขวา)`);
          return prev;
        }
        const orig = prev.markers.find((m) => m.id === id);
        if (!orig) return prev;
        const nextStart = Math.min(
          prev.duration - 1,
          Number(getMarkerEndTime(orig, prev.duration).toFixed(1))
        );
        const mt = prev.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
        const aspect = mediaAspectRef.current;
        const effOrig = getEffectiveMarkerCoords(orig, mt, aspect);
        const nx = Math.min(92, effOrig.x + 6);
        const ny = Math.min(88, effOrig.y + 6);
        const nextLabel = computeInitialLabelPos(nx, ny);
        const copy: MarkerPoint = {
          ...orig,
          id: `m-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          label: `${orig.label} (สำเนา)`,
          x: nx,
          y: ny,
          labelX: nextLabel.labelX,
          labelY: nextLabel.labelY,
          lockedToMedia: orig.lockedToMedia !== false,
          tipAnchor: stagePctToMediaAnchor(nx, ny, mt, aspect),
          labelAnchor: stagePctToMediaAnchor(nextLabel.labelX, nextLabel.labelY, mt, aspect),
          appearTime: nextStart,
          displayDuration: Math.max(0.5, Math.min(orig.displayDuration ?? 3.5, prev.duration - nextStart)),
        };
        setSelectedMarkerId(copy.id);
        return { ...prev, markers: [...prev.markers, copy] };
      });
    },
    [showToast]
  );

  const handleAutoSpaceMarkers = useCallback(() => {
    setProject((prev) => {
      const sorted = sortMarkersByTime(prev.markers);
      const count = sorted.length;
      if (count === 0) return prev;
      const startOffset = 1.0;
      const usableSpan = Math.max(2, prev.duration - 2.0);
      const slot = Number((usableSpan / count).toFixed(1));

      const updated = sorted.map((m, i) => ({
        ...m,
        appearTime: Number((startOffset + i * slot).toFixed(1)),
        displayDuration: Math.max(1.0, Number((slot - 0.3).toFixed(1))),
      }));
      return { ...prev, markers: updated };
    });
    showToast('แบ่งช่วงเวลาจุดวัดไม่ให้ซ้อนทับกันเรียบร้อยแล้ว');
  }, [showToast]);

  const handleChangeDuration = useCallback(
    (rawDuration: number) => {
      const nextDuration = clampDuration(rawDuration);
      setProject((prev) => {
        const maxTrimStart =
          prev.media.kind === 'video' && prev.media.sourceDuration
            ? Math.max(0, prev.media.sourceDuration - nextDuration)
            : 0;
        const nextTrimStart = Math.min(prev.trimStart, maxTrimStart);
        // Clamp any marker sitting past the new cut duration
        const adjustedMarkers = prev.markers.map((m) =>
          m.appearTime > nextDuration - 0.5
            ? { ...m, appearTime: Math.max(0, Number((nextDuration - 0.5).toFixed(1))) }
            : m
        );
        return {
          ...prev,
          duration: nextDuration,
          trimStart: nextTrimStart,
          markers: adjustedMarkers,
        };
      });
      setCurrentTime((prev) => Math.min(prev, nextDuration));
    },
    []
  );

  const handleUploadMedia = useCallback(
    (file: File) => {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isVideo && !isImage) {
        showToast('กรุณาเลือกไฟล์รูปภาพหรือวิดีโอเท่านั้น');
        return;
      }

      const url = URL.createObjectURL(file);
      objectUrlsRef.current.add(url);

      setIsPlaying(false);
      setCurrentTime(0);
      setProject((prev) => ({
        ...prev,
        trimStart: 0,
        media: {
          kind: isVideo ? 'video' : 'image',
          src: url,
          name: file.name,
          isSample: false,
        },
      }));
      showToast(`นำเข้า${isVideo ? 'วิดีโอ' : 'รูปภาพ'}: ${file.name}`);
    },
    [showToast]
  );

  const handleVideoMetadataLoaded = useCallback(
    (sourceDuration: number) => {
      setProject((prev) => {
        if (prev.media.sourceDuration === sourceDuration) return prev;
        let nextDuration = prev.duration;
        if (sourceDuration < MIN_DURATION) {
          nextDuration = MIN_DURATION;
        } else if (sourceDuration <= MAX_DURATION) {
          nextDuration = clampDuration(sourceDuration);
        } else {
          nextDuration = MAX_DURATION;
          showToast(
            `วิดีโอยาว ${sourceDuration.toFixed(1)} วิ ระบบตั้งความยาว ${nextDuration} วิ (ปรับได้ 3–180 วิ)`
          );
        }
        return {
          ...prev,
          duration: nextDuration,
          media: { ...prev.media, sourceDuration },
        };
      });
    },
    [showToast]
  );

  const handleUploadInsetMedia = useCallback(
    (markerId: string, file: File) => {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isVideo && !isImage) {
        showToast('รองรับเฉพาะไฟล์รูปภาพหรือวิดีโอ');
        return;
      }
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.add(url);
      handleUpdateMarker(markerId, {
        insetMedia: {
          kind: isVideo ? 'video' : 'image',
          src: url,
          name: file.name,
          scale: 1,
          offsetX: 0,
          offsetY: 0,
        },
      });
      showToast('แนบสื่อประกอบผลการวัดแล้ว · ถ่าง 2 นิ้วเพื่อย่อ-ขยายได้');
    },
    [handleUpdateMarker, showToast]
  );

  const handleUpdateInsetMedia = useCallback(
    (markerId: string, patch: Partial<InsetMedia>) => {
      setProject((prev) => ({
        ...prev,
        markers: prev.markers.map((m) => {
          if (m.id !== markerId || !m.insetMedia) return m;
          return {
            ...m,
            insetMedia: {
              ...m.insetMedia,
              ...patch,
              ...(patch.scale !== undefined ? { scale: clampInsetScale(patch.scale) } : {}),
            },
          };
        }),
      }));
    },
    []
  );

  const handleAddTextBox = useCallback(
    (x = 50, y = 45): TextBoxAnnotation => {
      const tb: TextBoxAnnotation = {
        id: `tb-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        text: 'ข้อความอธิบาย',
        x: Number(Math.max(5, Math.min(95, x)).toFixed(1)),
        y: Number(Math.max(8, Math.min(92, y)).toFixed(1)),
        color: '#FFFFFF',
        bgColor: '#090D14',
        bgOpacity: 0.85,
        fontSize: 18,
        bold: true,
        border: true,
        appearTime: Number(Math.max(0, Math.min(project.duration - 0.5, currentTime)).toFixed(1)),
        displayDuration: Number(
          Math.max(1, Math.min(project.duration, Math.min(5, project.duration - currentTime || project.duration))).toFixed(1)
        ),
      };
      setProject((prev) => ({
        ...prev,
        textBoxes: [...(prev.textBoxes ?? []), tb],
      }));
      showToast('เพิ่มกล่องข้อความแล้ว · ลากย้ายหรือแตะเพื่อแก้ไขข้อความ');
      return tb;
    },
    [currentTime, project.duration, showToast]
  );

  const handleUpdateTextBox = useCallback((id: string, patch: Partial<TextBoxAnnotation>) => {
    setProject((prev) => ({
      ...prev,
      textBoxes: (prev.textBoxes ?? []).map((tb) => (tb.id === id ? { ...tb, ...patch } : tb)),
    }));
  }, []);

  const handleDeleteTextBox = useCallback(
    (id: string) => {
      setProject((prev) => ({
        ...prev,
        textBoxes: (prev.textBoxes ?? []).filter((tb) => tb.id !== id),
      }));
      showToast('ลบกล่องข้อความแล้ว');
    },
    [showToast]
  );

  const handleAddDashedLine = useCallback(
    (line: Omit<DashedLineAnnotation, 'id'>): DashedLineAnnotation => {
      const dl: DashedLineAnnotation = {
        ...line,
        id: `dl-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      };
      setProject((prev) => ({
        ...prev,
        dashedLines: [...(prev.dashedLines ?? []), dl],
      }));
      showToast('เพิ่มเส้นปะแล้ว · ลากจุด/ขยับทั้งเส้นหรือลบได้ทุกเมื่อ');
      return dl;
    },
    [showToast]
  );

  const handleUpdateDashedLine = useCallback((id: string, patch: Partial<DashedLineAnnotation>) => {
    setProject((prev) => ({
      ...prev,
      dashedLines: (prev.dashedLines ?? []).map((dl) => (dl.id === id ? { ...dl, ...patch } : dl)),
    }));
  }, []);

  const handleDeleteDashedLine = useCallback(
    (id: string) => {
      setProject((prev) => ({
        ...prev,
        dashedLines: (prev.dashedLines ?? []).filter((dl) => dl.id !== id),
      }));
      showToast('ลบเส้นปะแล้ว');
    },
    [showToast]
  );

  const handleCycleSample = useCallback(() => {
    const nextIdx = (sampleIndex + 1) % SAMPLE_SCENES.length;
    const sample = SAMPLE_SCENES[nextIdx];
    setSampleIndex(nextIdx);
    setIsPlaying(false);
    setCurrentTime(0);
    setEditingMarkerId(null);
    setProject((prev) => ({
      ...prev,
      title: sample.name,
      subtitle: sample.subtitle,
      trimStart: 0,
      media: { ...sample.media },
      mediaTransform: { ...DEFAULT_MEDIA_TRANSFORM },
      markers: [],
    }));
    setSelectedMarkerId(null);
    showToast(`สลับเป็นฉากตัวอย่าง: ${sample.name} · กด "เพิ่มจุดมาร์ก" เพื่อเริ่มปักจุดเอง`);
  }, [sampleIndex, showToast]);

  const handleUploadLogo = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        showToast('กรุณาเลือกไฟล์รูปภาพสำหรับโลโก้เท่านั้น');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const rawUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!rawUrl) return;
        const img = new Image();
        img.onload = () => {
          const maxDim = 256;
          const sc = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          const w = Math.max(1, Math.round((img.naturalWidth || maxDim) * sc));
          const h = Math.max(1, Math.round((img.naturalHeight || maxDim) * sc));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const cctx = c.getContext('2d');
          if (!cctx) return;
          cctx.drawImage(img, 0, 0, w, h);
          const dataUrl = c.toDataURL('image/png');
          setProject((prev) => ({
            ...prev,
            showLogo: true,
            logo: { src: dataUrl, name: file.name },
          }));
          showToast('เพิ่มโลโก้มุมล่างขวาเรียบร้อยแล้ว');
        };
        img.onerror = () => showToast('ไม่สามารถอ่านไฟล์โลโก้ได้');
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    },
    [showToast]
  );

  const handleCreateNewProject = useCallback(
    (config: { title: string; subtitle: string; duration: number; media: MediaAsset }) => {
      if (config.media.src.startsWith('blob:')) {
        objectUrlsRef.current.add(config.media.src);
      }
      const fresh = createDefaultProject();
      setIsPlaying(false);
      setCurrentTime(0);
      setIsPlacementMode(false);
      setEditingMarkerId(null);
      setSelectedMarkerId(null);
      setZoomEditMarkerId(null);
      setHasSavedDraft(true);
      setIsStartupNewProject(false);
      setShowNewProjectModal(false);
      setProject({
        ...fresh,
        title: config.title,
        subtitle: config.subtitle,
        duration: clampDuration(config.duration),
        media: config.media,
        mediaTransform: { ...DEFAULT_MEDIA_TRANSFORM },
        markers: [],
        textBoxes: [],
        dashedLines: [],
        rightViewRotation: 0,
        splitViewBox: { x: 50, y: 50, boxWidthPct: 60 },
      });
      showToast(`สร้างโปรเจกต์ "${config.title}" แล้ว · กด "เพิ่มจุดมาร์ก" เพื่อเริ่มปักจุด`);
    },
    [showToast]
  );

  const handleUpdateRightView = useCallback(
    (patch: {
      rightViewRotation?: number;
      splitViewBox?: { x: number; y: number; boxWidthPct: number };
    }) => {
      setProject((prev) => ({
        ...prev,
        ...(patch.rightViewRotation !== undefined
          ? { rightViewRotation: normalizeDegrees(patch.rightViewRotation) }
          : {}),
        ...(patch.splitViewBox
          ? {
              splitViewBox: {
                x: patch.splitViewBox.x,
                y: patch.splitViewBox.y,
                boxWidthPct: clampRightBoxWidth(patch.splitViewBox.boxWidthPct),
              },
            }
          : {}),
      }));
    },
    []
  );

  const handleResetProject = useCallback(() => {
    setIsPlaying(false);
    setIsStartupNewProject(false);
    setShowNewProjectModal(true);
  }, []);

  const handleTestTick = useCallback(
    (profile?: TickProfile) => {
      tickEngine.playTick(profile ?? project.tickProfile, project.tickVolume);
    },
    [project.tickProfile, project.tickVolume]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (
        showExportModal ||
        showPreviewModal ||
        showNewProjectModal ||
        isAdminOpen ||
        isChangePasswordOpen ||
        Boolean(linkIdParam && !userSession)
      ) {
        return;
      }

      // Alt + Arrow keys nudge the selected marker's arrow tip or readout circle finely
      if (
        e.altKey &&
        !isInputFocused &&
        selectedMarkerId &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown')
      ) {
        e.preventDefault();
        const delta = e.shiftKey ? 0.1 : nudgeStep;
        const dx = e.key === 'ArrowLeft' ? -delta : e.key === 'ArrowRight' ? delta : 0;
        const dy = e.key === 'ArrowUp' ? -delta : e.key === 'ArrowDown' ? delta : 0;
        setProject((prev) => {
          const mt = prev.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
          const aspect = mediaAspectRef.current;
          return {
            ...prev,
            markers: prev.markers.map((m) => {
              if (m.id !== selectedMarkerId) return m;
              const eff = getEffectiveMarkerCoords(m, mt, aspect);
              if (nudgeTarget === 'tip') {
                const nx = Number(Math.max(1, Math.min(99, eff.x + dx)).toFixed(1));
                const ny = Number(Math.max(1, Math.min(99, eff.y + dy)).toFixed(1));
                return {
                  ...m,
                  x: nx,
                  y: ny,
                  tipAnchor: stagePctToMediaAnchor(nx, ny, mt, aspect),
                };
              }
              const nlx = Number(Math.max(1, Math.min(99, eff.labelX + dx)).toFixed(1));
              const nly = Number(Math.max(1, Math.min(99, eff.labelY + dy)).toFixed(1));
              return {
                ...m,
                labelX: nlx,
                labelY: nly,
                labelAnchor: stagePctToMediaAnchor(nlx, nly, mt, aspect),
              };
            }),
          };
        });
        return;
      }

      if (e.code === 'Space' && !isInputFocused) {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowRight' && !isInputFocused) {
        e.preventDefault();
        handleSeek(currentTime + (e.shiftKey ? 0.1 : 0.5));
      } else if (e.key === 'ArrowLeft' && !isInputFocused) {
        e.preventDefault();
        handleSeek(currentTime - (e.shiftKey ? 0.1 : 0.5));
      } else if ((e.key === 'r' || e.key === 'R' || e.key === 'Home') && !isInputFocused) {
        handleRestart();
      } else if (e.key === 'Escape' && zoomEditMarkerId) {
        setZoomEditMarkerId(null);
      } else if (e.key === 'Escape' && isMenuOpen) {
        setIsMenuOpen(false);
      } else if (e.key === 'Escape' && isPlacementMode) {
        setIsPlacementMode(false);
      } else if (e.key === 'Escape' && isTimelineOpen) {
        setIsTimelineOpen(false);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !isInputFocused && selectedMarkerId) {
        handleDeleteMarker(selectedMarkerId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentTime,
    handleDeleteMarker,
    handleRestart,
    handleSeek,
    handleTogglePlay,
    isAdminOpen,
    isChangePasswordOpen,
    isMenuOpen,
    isPlacementMode,
    isTimelineOpen,
    linkIdParam,
    nudgeStep,
    nudgeTarget,
    selectedMarkerId,
    showExportModal,
    showNewProjectModal,
    showPreviewModal,
    userSession,
    zoomEditMarkerId,
  ]);

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#0B0F17] text-slate-100 lg:overflow-hidden">
      {/* Hidden Global Media Upload Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUploadMedia(file);
          e.target.value = '';
        }}
      />

      <TopBar
        project={project}
        activeSampleId={project.media.isSample ? SAMPLE_SCENES[sampleIndex]?.id ?? null : null}
        onTriggerUpload={() => fileInputRef.current?.click()}
        onOpenPreview={() => setShowPreviewModal(true)}
        onCycleSample={handleCycleSample}
        onResetProject={handleResetProject}
        onOpenExport={() => {
          setIsPlaying(false);
          setShowExportModal(true);
        }}
        onChangeCalloutStyle={(calloutStyle) => {
          setEditingMarkerId(null);
          setProject((prev) => ({ ...prev, calloutStyle }));
        }}
        onChangeDisplayMode={(displayMode) =>
          setProject((prev) => ({ ...prev, displayMode }))
        }
        onChangeStageLayout={(stageLayout) => {
          setZoomEditMarkerId(null);
          setProject((prev) => ({ ...prev, stageLayout }));
        }}
        onToggleVideoMute={() =>
          setProject((prev) => ({
            ...prev,
            videoMuted: !prev.videoMuted,
            videoVolume: prev.videoMuted && prev.videoVolume === 0 ? 0.8 : prev.videoVolume,
          }))
        }
        onChangeVideoVolume={(videoVolume) =>
          setProject((prev) => ({
            ...prev,
            videoVolume,
            videoMuted: videoVolume === 0,
          }))
        }
        onToggleTick={() => setProject((prev) => ({ ...prev, tickEnabled: !prev.tickEnabled }))}
        onChangeTickProfile={(tickProfile) => setProject((prev) => ({ ...prev, tickProfile }))}
        onChangeTickVolume={(tickVolume) => setProject((prev) => ({ ...prev, tickVolume }))}
        onTestTick={handleTestTick}
        onChangeBgmTrack={(bgmTrack) =>
          setProject((prev) => ({
            ...prev,
            bgmTrack,
            bgmMuted: bgmTrack === 'none' ? true : false,
          }))
        }
        onUploadBgm={(file) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              setProject((prev) => ({
                ...prev,
                bgmTrack: 'custom',
                bgmCustomSrc: reader.result as string,
                bgmCustomName: file.name,
                bgmMuted: false,
                bgmVolume: prev.bgmVolume && prev.bgmVolume > 0 ? prev.bgmVolume : 0.28,
              }));
              showToast(`แทรกเพลงพื้นหลัง "${file.name}" แล้ว`);
            }
          };
          reader.onerror = () => showToast('ไม่สามารถอ่านไฟล์เพลงได้');
          reader.readAsDataURL(file);
        }}
        onRemoveBgm={() => {
          bgmEngine.stopLive();
          setProject((prev) => ({
            ...prev,
            bgmTrack: prev.bgmTrack === 'custom' ? 'none' : prev.bgmTrack,
            bgmCustomSrc: null,
            bgmCustomName: null,
          }));
          showToast('ลบไฟล์เพลงแล้ว');
        }}
        onChangeBgmVolume={(bgmVolume) => {
          bgmEngine.setLiveVolume(bgmVolume);
          setProject((prev) => ({
            ...prev,
            bgmVolume,
            bgmMuted: bgmVolume === 0,
          }));
        }}
        onToggleBgmMute={() =>
          setProject((prev) => {
            const nextMuted = !prev.bgmMuted;
            if (nextMuted) bgmEngine.stopLive();
            return {
              ...prev,
              bgmMuted: nextMuted,
              bgmTrack: !nextMuted && (!prev.bgmTrack || prev.bgmTrack === 'none') ? 'tech' : prev.bgmTrack,
              bgmVolume: !nextMuted && (prev.bgmVolume ?? 0) === 0 ? 0.28 : prev.bgmVolume,
            };
          })
        }
        onPreviewBgm={(track) => {
          const target = track ?? project.bgmTrack ?? 'none';
          bgmEngine.previewShort(
            target,
            project.bgmCustomSrc,
            project.bgmVolume && project.bgmVolume > 0 ? project.bgmVolume : 0.28
          );
        }}
        onUploadLogo={handleUploadLogo}
        onToggleShowLogo={() =>
          setProject((prev) => ({ ...prev, showLogo: prev.showLogo === false }))
        }
        onRemoveLogo={() => {
          setProject((prev) => ({ ...prev, logo: null }));
          showToast('ลบโลโก้แล้ว');
        }}
        onOpenAdmin={() => setIsAdminOpen(true)}
        userSession={userSession}
        onOpenChangePassword={() => setIsChangePasswordOpen(true)}
      />

      {/* Main Full-Width Studio Workspace + Slide-Over Menu Drawer */}
      <main className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        {(project.stageLayout ?? 'split') === 'split' ? (
          <SplitStage
            project={project}
            currentTime={currentTime}
            isPlaying={isPlaying}
            isPlacementMode={isPlacementMode}
            selectedMarkerId={selectedMarkerId}
            editingMarkerId={editingMarkerId}
            isMenuOpen={isMenuOpen}
            isTimelineOpen={isTimelineOpen}
            defaultNewMarkerDuration={defaultNewMarkerDuration}
            videoRef={videoRef}
            onToggleMenu={() => setIsMenuOpen((v) => !v)}
            onOpenMenu={() => setIsMenuOpen(true)}
            onToggleTimeline={() => setIsTimelineOpen((v) => !v)}
            onChangeDefaultMarkerDuration={(sec) =>
              setDefaultNewMarkerDuration(Math.max(0.5, Math.min(project.duration, sec)))
            }
            onChangeMaxMarkers={handleChangeMaxMarkers}
            onChangeDuration={handleChangeDuration}
            onChangeOverviewSplitPct={(pct) =>
              setProject((prev) => ({ ...prev, overviewSplitPct: clampSplitPct(pct) }))
            }
            onAddMarkerImmediate={handleAddMarkerImmediate}
            onMediaAspectChange={setMediaAspect}
            onTogglePlay={handleTogglePlay}
            onRestart={handleRestart}
            onTogglePlacementMode={() => {
              const limit = clampMaxMarkers(project.maxMarkers ?? DEFAULT_MAX_MARKERS);
              if (!isPlacementMode && project.markers.length >= limit) {
                showToast(`เพิ่มจุดมาร์กได้สูงสุด ${limit} จุด (ปรับเพิ่มจำนวนจุดได้ในเมนู)`);
                return;
              }
              setEditingMarkerId(null);
              setIsMenuOpen(false);
              setIsPlacementMode((v) => !v);
            }}
            onAddMarkerAt={handleAddMarkerAt}
            onSelectMarker={(id) => {
              setSelectedMarkerId(id);
            }}
            onStartEditMarker={(id) => {
              setIsPlaying(false);
              setEditingMarkerId(id);
            }}
            onEndEditMarker={() => setEditingMarkerId(null)}
            onUpdateMarkerValue={(id, value) => handleUpdateMarker(id, { value })}
            onUpdateMarkerUnit={(id, unit) => handleUpdateMarker(id, { unit })}
            onUpdateMarkerAppearTime={(id, appearTime) =>
              handleUpdateMarker(id, {
                appearTime: Number(
                  Math.max(0, Math.min(Math.max(0, project.duration - 0.5), appearTime)).toFixed(1)
                ),
              })
            }
            onUpdateMarkerDisplayDuration={(id, displayDuration) =>
              handleUpdateMarker(id, {
                displayDuration: Number(
                  Math.max(0.5, Math.min(project.duration, displayDuration)).toFixed(1)
                ),
              })
            }
            onUpdateMarkerZoom={handleUpdateMarkerZoom}
            onMoveMarkerPart={handleMoveMarkerPart}
            onToggleMarkerLock={handleToggleMarkerLock}
            onDeleteMarker={handleDeleteMarker}
            onUpdateMediaTransform={handleUpdateMediaTransform}
            onResetMediaTransform={handleResetMediaTransform}
            onUploadMedia={handleUploadMedia}
            onVideoMetadataLoaded={handleVideoMetadataLoaded}
            onOpenPreview={() => setShowPreviewModal(true)}
            onTriggerUpload={() => fileInputRef.current?.click()}
            onTestMarkerZoom={handleTestMarkerZoom}
            onUpdateRightView={handleUpdateRightView}
            onUploadInsetMedia={handleUploadInsetMedia}
            onUpdateInsetMedia={handleUpdateInsetMedia}
            onRemoveInsetMedia={(id) => handleUpdateMarker(id, { insetMedia: null })}
            onAddTextBox={handleAddTextBox}
            onUpdateTextBox={handleUpdateTextBox}
            onDeleteTextBox={handleDeleteTextBox}
            onAddDashedLine={handleAddDashedLine}
            onUpdateDashedLine={handleUpdateDashedLine}
            onDeleteDashedLine={handleDeleteDashedLine}
          />
        ) : (
          <VideoStage
            project={project}
            currentTime={currentTime}
            isPlaying={isPlaying}
            isPlacementMode={isPlacementMode}
            selectedMarkerId={selectedMarkerId}
            editingMarkerId={editingMarkerId}
            isMenuOpen={isMenuOpen}
            isTimelineOpen={isTimelineOpen}
            defaultNewMarkerDuration={defaultNewMarkerDuration}
            videoRef={videoRef}
            onToggleMenu={() => setIsMenuOpen((v) => !v)}
            onOpenMenu={() => setIsMenuOpen(true)}
            onToggleTimeline={() => setIsTimelineOpen((v) => !v)}
            onChangeDefaultMarkerDuration={(sec) =>
              setDefaultNewMarkerDuration(Math.max(0.5, Math.min(project.duration, sec)))
            }
            onChangeMaxMarkers={handleChangeMaxMarkers}
            onChangeDuration={handleChangeDuration}
            onAddMarkerImmediate={handleAddMarkerImmediate}
            onMediaAspectChange={setMediaAspect}
            onTogglePlay={handleTogglePlay}
            onRestart={handleRestart}
            onTogglePlacementMode={() => {
              const limit = clampMaxMarkers(project.maxMarkers ?? DEFAULT_MAX_MARKERS);
              if (!isPlacementMode && project.markers.length >= limit) {
                showToast(`เพิ่มจุดมาร์กได้สูงสุด ${limit} จุด (ปรับเพิ่มจำนวนจุดได้ในเมนู)`);
                return;
              }
              setEditingMarkerId(null);
              setIsMenuOpen(false);
              setIsPlacementMode((v) => !v);
            }}
            onAddMarkerAt={handleAddMarkerAt}
            onSelectMarker={(id) => {
              setSelectedMarkerId(id);
            }}
            onStartEditMarker={(id) => {
              setIsPlaying(false);
              setEditingMarkerId(id);
            }}
            onEndEditMarker={() => setEditingMarkerId(null)}
            onUpdateMarkerValue={(id, value) => handleUpdateMarker(id, { value })}
            onUpdateMarkerDisplayDuration={(id, displayDuration) =>
              handleUpdateMarker(id, {
                displayDuration: Number(
                  Math.max(0.5, Math.min(project.duration, displayDuration)).toFixed(1)
                ),
              })
            }
            onMoveMarkerPart={handleMoveMarkerPart}
            onToggleMarkerLock={handleToggleMarkerLock}
            onDeleteMarker={handleDeleteMarker}
            onUpdateMediaTransform={handleUpdateMediaTransform}
            onResetMediaTransform={handleResetMediaTransform}
            onUploadMedia={handleUploadMedia}
            onVideoMetadataLoaded={handleVideoMetadataLoaded}
            onOpenPreview={() => setShowPreviewModal(true)}
            onTriggerUpload={() => fileInputRef.current?.click()}
            zoomEditMarkerId={zoomEditMarkerId}
            onToggleZoomEdit={(id) => {
              if (id) {
                setIsPlaying(false);
                setIsPlacementMode(false);
                setEditingMarkerId(null);
                setSelectedMarkerId(id);
              }
              setZoomEditMarkerId(id);
            }}
            onUpdateMarkerZoom={handleUpdateMarkerZoom}
            onTestMarkerZoom={handleTestMarkerZoom}
            onUpdateInsetMedia={handleUpdateInsetMedia}
            onUpdateTextBox={handleUpdateTextBox}
            onUpdateDashedLine={handleUpdateDashedLine}
          />
        )}

        {/* Slide-Over Menu Drawer (keeps main editing canvas clean & uncluttered) */}
        {isMenuOpen && (
          <>
            <div
              className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px] lg:bg-black/25"
              onClick={() => setIsMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-[380px] h-[100dvh] max-h-[100dvh] shadow-2xl flex flex-col">
              <MarkerInspector
                project={project}
                selectedMarkerId={selectedMarkerId}
                nudgeTarget={nudgeTarget}
                nudgeStep={nudgeStep}
                onClose={() => setIsMenuOpen(false)}
                onChangeNudgeTarget={setNudgeTarget}
                onChangeNudgeStep={setNudgeStep}
                onSelectMarker={(id) => {
                  setSelectedMarkerId(id);
                  const target = project.markers.find((m) => m.id === id);
                  if (target && !isPlaying) {
                    handleSeek(Math.min(project.duration, target.appearTime));
                  }
                }}
                onAddMarker={handleQuickAddMarker}
                onUpdateMarker={handleUpdateMarker}
                onDeleteMarker={handleDeleteMarker}
                onDuplicateMarker={handleDuplicateMarker}
                onAutoSpaceMarkers={handleAutoSpaceMarkers}
                onUpdateProject={(patch) => setProject((prev) => ({ ...prev, ...patch }))}
                onUpdateMediaTransform={handleUpdateMediaTransform}
                onResetMediaTransform={handleResetMediaTransform}
                onChangeDuration={handleChangeDuration}
                onChangeMaxMarkers={handleChangeMaxMarkers}
                onTestTick={handleTestTick}
                onUploadInsetMedia={handleUploadInsetMedia}
                onUpdateInsetMedia={handleUpdateInsetMedia}
                onRemoveInsetMedia={(id) => handleUpdateMarker(id, { insetMedia: null })}
                onApplyStyleToAll={handleApplyStyleToAll}
                onStartEditZoom={(id) => {
                  setIsPlaying(false);
                  setIsPlacementMode(false);
                  setEditingMarkerId(null);
                  setSelectedMarkerId(id);
                  setZoomEditMarkerId(id);
                }}
                onTestMarkerZoom={handleTestMarkerZoom}
              />
            </div>
          </>
        )}
      </main>

      {/* Toggleable Bottom Interactive Timeline (hidden by default to maximize image canvas) */}
      {isTimelineOpen && (
        <Timeline
          project={project}
          currentTime={currentTime}
          selectedMarkerId={selectedMarkerId}
          onSeek={handleSeek}
          onSelectMarker={(id) => {
            setSelectedMarkerId(id);
            const target = project.markers.find((m) => m.id === id);
            if (target && !isPlaying) {
              handleSeek(target.appearTime);
            }
          }}
          onResizeMarkerWindow={(id, appearTime, displayDuration) => {
            handleUpdateMarker(id, { appearTime, displayDuration });
          }}
          onChangeDuration={handleChangeDuration}
          onClose={() => setIsTimelineOpen(false)}
        />
      )}

      {/* Export Video Modal */}
      {showExportModal && (
        <ExportModal project={project} onClose={() => setShowExportModal(false)} />
      )}

      {/* Fullscreen Student Presentation Preview */}
      {showPreviewModal && (
        <PreviewModal
          project={project}
          currentTime={currentTime}
          isPlaying={isPlaying}
          onTogglePlay={handleTogglePlay}
          onRestart={handleRestart}
          onClose={() => setShowPreviewModal(false)}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900/95 border border-slate-700 text-xs font-medium text-slate-100 shadow-xl pointer-events-none transition-all ${
            isTimelineOpen ? 'bottom-52' : 'bottom-16'
          }`}
        >
          {toast}
        </div>
      )}

      {/* Admin Management Modal */}
      {isAdminOpen && (
        <AdminModal onClose={() => setIsAdminOpen(false)} onToast={showToast} />
      )}

      {/* User Self-Service Change Password Modal */}
      {isChangePasswordOpen && userSession && (
        <ChangePasswordModal
          session={userSession}
          onClose={() => setIsChangePasswordOpen(false)}
          onSuccess={() => showToast('เปลี่ยนรหัสผ่านของคุณเรียบร้อยแล้ว')}
          onRevoked={(reason) => {
            setIsPlaying(false);
            setIsChangePasswordOpen(false);
            setUserRevokedReason(reason);
            setUserSession(null);
          }}
        />
      )}

      {/* Shareable User Link Login Gate (shown after BootScreen when ?u=<linkId> is present) */}
      {!showBootScreen && linkIdParam && !userSession && (
        <UserLinkGate
          linkId={linkIdParam}
          revokedReason={userRevokedReason}
          onAuthenticated={(session) => {
            setUserRevokedReason(null);
            setUserSession(session);
            showToast(`ยินดีต้อนรับ ${session.displayName}`);
          }}
        />
      )}

      {/* New Project Setup Modal (always shown on fresh start so user sets project name, duration & adds markers manually) */}
      {!showBootScreen && showNewProjectModal && !(linkIdParam && !userSession) && (
        <NewProjectModal
          allowCancel={hasSavedDraft}
          cancelLabel={isStartupNewProject ? 'ทำต่อโปรเจกต์เดิม' : 'ยกเลิก'}
          onCreate={handleCreateNewProject}
          onCancel={() => {
            setIsStartupNewProject(false);
            setShowNewProjectModal(false);
          }}
          onOpenAdmin={() => setIsAdminOpen(true)}
        />
      )}

      <OfflineIndicator />

      {showBootScreen && (
        <BootScreen durationMs={4000} onFinish={() => setShowBootScreen(false)} />
      )}
    </div>
  );
}
