import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import type { MarkerPointerStyle, StudioProject } from '../types';
import {
  DEFAULT_CALLOUT_SCALE,
  DEFAULT_MARKER_SIZE,
  DEFAULT_MARKER_STYLE,
  computeInsetBoxSize,
  formatTimecode,
  getMarkerEndTime,
  getMarkerLeadInSec,
  getRectEdgePoint,
  hexToRgba,
  isAnnotationVisibleAt,
  isMarkerTopVisibleAt,
  isMarkerVisibleAt,
  sortMarkersByTime,
} from '../types';
import { getEffectiveDashedLinePoints, getEffectiveMarkerCoords } from '../utils/mediaCoords';
import {
  buildLockedZoomCamera,
  clampReadoutToViewport,
  clampSplitPct,
  computeZoomCameraState,
  getEffectiveZoomBox,
  projectPointToCamera,
  rotateViewportPoint,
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

interface PreviewModalProps {
  project: StudioProject;
  currentTime: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onRestart: () => void;
  onClose: () => void;
}

export function PreviewModal({
  project,
  currentTime,
  isPlaying,
  onTogglePlay,
  onRestart,
  onClose,
}: PreviewModalProps) {
  const vidRef = useRef<HTMLVideoElement>(null);
  const zoomVidRef = useRef<HTMLVideoElement>(null);
  const pvZoomRef = useRef<HTMLDivElement>(null);
  const [mediaAspect, setMediaAspect] = useState<number>(16 / 9);
  const [pvZoomSize, setPvZoomSize] = useState<{ w: number; h: number }>({ w: 16, h: 9 });

  useEffect(() => {
    setMediaAspect(16 / 9);
  }, [project.media.src]);

  useEffect(() => {
    const el = pvZoomRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setPvZoomSize({ w: r.width, h: r.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const syncVideo = (vid: HTMLVideoElement | null, isMutedHost: boolean) => {
      if (!vid) return;
      if (isMutedHost) {
        vid.volume = 0;
        vid.muted = true;
      } else {
        vid.muted = project.videoMuted;
        vid.volume = project.videoMuted ? 0 : Math.max(0, Math.min(1, project.videoVolume ?? 1));
      }
      const target = project.trimStart + currentTime;
      if (Math.abs(vid.currentTime - target) > 0.3) {
        try {
          vid.currentTime = target;
        } catch {
          // Ignore seek errors
        }
      }
      if (isPlaying && vid.paused) {
        vid.play().catch(() => {});
      } else if (!isPlaying && !vid.paused) {
        vid.pause();
      }
    };
    syncVideo(vidRef.current, false);
    syncVideo(zoomVidRef.current, true);
  }, [currentTime, isPlaying, project.trimStart, project.videoMuted, project.videoVolume]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const ordered = sortMarkersByTime(project.markers).filter(
    (m) => m.appearTime <= project.duration
  );
  const visibleMarkers = ordered.filter((m) => isMarkerVisibleAt(m, currentTime, project.duration));
  const latestMarker = visibleMarkers.length > 0 ? visibleMarkers[visibleMarkers.length - 1] : null;
  const latestId = latestMarker?.id ?? null;

  const isSplit = (project.stageLayout ?? 'split') === 'split';
  const splitPct = clampSplitPct(project.overviewSplitPct);
  const rightViewRot = project.rightViewRotation ?? 0;
  const mt = project.mediaTransform ?? { fit: 'contain', scale: 1, rotation: 0, offsetX: 0, offsetY: 0 };

  const animZoomCam = computeZoomCameraState(
    project.markers,
    currentTime,
    project.duration,
    mt,
    mediaAspect,
    isSplit,
    isSplit
  );
  const fallbackMarker = latestMarker ?? ordered[0] ?? null;
  const fallbackSeq = fallbackMarker ? ordered.findIndex((x) => x.id === fallbackMarker.id) + 1 : 0;
  const zoomCam =
    isSplit && !isPlaying && !animZoomCam.active
      ? buildLockedZoomCamera(
          fallbackMarker,
          fallbackSeq,
          mt,
          mediaAspect,
          project.duration,
          project.splitViewBox ?? null
        )
      : isSplit && !animZoomCam.active && project.splitViewBox
        ? buildLockedZoomCamera(
            fallbackMarker,
            fallbackSeq,
            mt,
            mediaAspect,
            project.duration,
            project.splitViewBox
          )
        : animZoomCam;

  const activeColor = zoomCam.activeColor ?? fallbackMarker?.color ?? '#22D3EE';
  const mediaFitClass = mt.fit === 'cover' ? 'object-cover' : 'object-contain';
  const mediaTransformStyle: React.CSSProperties = {
    transform: `translate(${mt.offsetX}%, ${mt.offsetY}%) rotate(${mt.rotation}deg) scale(${mt.scale})`,
    transformOrigin: 'center center',
  };

  const renderMediaNode = (ref: React.RefObject<HTMLVideoElement | null>, isSecondary: boolean) =>
    project.media.kind === 'video' ? (
      <video
        ref={ref}
        src={project.media.src}
        muted={isSecondary ? true : project.videoMuted}
        playsInline
        onLoadedMetadata={
          isSecondary
            ? undefined
            : (e) => {
                const v = e.currentTarget;
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  setMediaAspect(v.videoWidth / v.videoHeight);
                }
              }
        }
        style={mediaTransformStyle}
        className={`w-full h-full ${mediaFitClass}`}
      />
    ) : (
      <img
        src={project.media.src}
        alt={project.title}
        referrerPolicy="no-referrer"
        onLoad={
          isSecondary
            ? undefined
            : (e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setMediaAspect(img.naturalWidth / img.naturalHeight);
                }
              }
        }
        style={mediaTransformStyle}
        className={`w-full h-full ${mediaFitClass}`}
      />
    );

  if (isSplit) {
    const activeOverviewBox =
      zoomCam.active && zoomCam.scale > 1.0005
        ? {
            x: zoomCam.winX,
            y: zoomCam.winY,
            w: zoomCam.winW,
            color: zoomCam.activeColor ?? '#22D3EE',
            mag: zoomCam.scale,
          }
        : fallbackMarker
          ? (() => {
              const b = getEffectiveZoomBox(fallbackMarker, mt, mediaAspect, project.duration);
              return {
                x: b.x,
                y: b.y,
                w: b.boxWidthPct,
                color: fallbackMarker.color,
                mag: b.magnification,
              };
            })()
          : null;

    const previewMarkers =
      !isPlaying && visibleMarkers.length === 0 && fallbackMarker ? [fallbackMarker] : visibleMarkers;
    const topPreviewMarkers = isPlaying
      ? visibleMarkers.filter((m) => isMarkerTopVisibleAt(m, currentTime, project.duration))
      : previewMarkers;

    return (
      <div className="fixed inset-0 z-50 bg-[#05070B] flex flex-col items-center justify-center p-4 sm:p-8">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 z-40 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
          ปิดพรีวิว
        </button>

        <div className="relative w-full max-w-6xl aspect-video rounded-xl overflow-hidden bg-[#070A10] border border-slate-800 shadow-2xl flex flex-col">
          {/* Split-Screen Content: TOP = ภาพซูมการวัด | BOTTOM = ภาพต้นแบบ */}
          <div className="flex-1 flex flex-col items-stretch gap-1.5 px-2.5 py-1.5 min-h-0 overflow-hidden">
            {/* BOTTOM PANEL: Reference Overview */}
            <div
              style={{ height: `${splitPct}%` }}
              className="order-2 w-full flex flex-col min-h-0 shrink-0 rounded-md border border-slate-800 bg-[#0A0E17] overflow-hidden"
            >
              <div className="h-4 px-2 bg-[#0D121C] border-b border-slate-800 flex items-center justify-between shrink-0">
                <span className="text-[9px] font-semibold text-slate-200 truncate">ภาพต้นแบบ</span>
                {activeOverviewBox && (
                  <span
                    className="font-mono text-[9px] font-bold"
                    style={{ color: activeOverviewBox.color }}
                  >
                    {activeOverviewBox.mag.toFixed(1)}×
                  </span>
                )}
              </div>
              <div className="flex-1 flex items-center justify-center p-0.5 min-h-0 overflow-hidden">
                <div className="relative h-full max-w-full aspect-video rounded overflow-hidden bg-[#090D14] border border-slate-700/80">
                  {renderMediaNode(vidRef, false)}

                  {activeOverviewBox && zoomCam.active && zoomCam.scale > 1.0005 && (
                    <div
                      style={{
                        left: `${activeOverviewBox.x - activeOverviewBox.w / 2}%`,
                        top: `${activeOverviewBox.y - activeOverviewBox.w / 2}%`,
                        width: `${activeOverviewBox.w}%`,
                        height: `${activeOverviewBox.w}%`,
                        borderColor: activeOverviewBox.color,
                        boxShadow: '0 0 0 9999px rgba(5, 8, 14, 0.42)',
                      }}
                      className="absolute border-2 border-dashed rounded-[3px] pointer-events-none z-10"
                    />
                  )}

                  {previewMarkers.map((m) => {
                    const eff = getEffectiveMarkerCoords(m, mt, mediaAspect);
                    const seqNum = ordered.findIndex((x) => x.id === m.id) + 1;
                    const isAct = latestId === m.id || (!latestId && fallbackMarker?.id === m.id);
                    const endTime = getMarkerEndTime(m, project.duration);
                    const leadIn = getMarkerLeadInSec(m, project.duration);
                    const age = currentTime - m.appearTime;
                    const isLeadIn = isPlaying && age >= 0 && age < leadIn + 0.3;
                    const rem = endTime - currentTime;
                    const fadeOut = isPlaying && rem < 0.25 ? Math.max(0.2, rem / 0.25) : 1;
                    return (
                      <span
                        key={`pv-ov-pin-${m.id}`}
                        style={{
                          left: `${eff.x}%`,
                          top: `${eff.y}%`,
                          backgroundColor: m.color,
                          opacity: fadeOut,
                        }}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 rounded-full flex items-center justify-center font-mono font-bold text-slate-950 border-2 border-[#0B0F17] pointer-events-none ${
                          isAct || isLeadIn
                            ? 'w-5 h-5 text-[10px] ring-2 ring-white'
                            : 'w-4 h-4 text-[9px]'
                        }`}
                      >
                        {isLeadIn && (
                          <span
                            className="absolute inset-0 rounded-full border-2 animate-marker-ring pointer-events-none"
                            style={{ borderColor: m.color }}
                          />
                        )}
                        {seqNum}
                      </span>
                    );
                  })}
                  {/* Optional Logo Badge overlaid on top of reference image at bottom-right corner (20% smaller) */}
                  {project.showLogo !== false && project.logo?.src && (
                    <div className="absolute bottom-1.5 right-1.5 z-20 h-[28%] max-h-[60px] min-h-[22px] aspect-square rounded-full overflow-hidden border-[2px] border-amber-400/85 bg-[#090D14]/90 shadow-xl pointer-events-none">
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
            </div>

            {/* TOP PANEL: Magnified Zoom Viewport (full height down to bottom reference panel!) */}
            <div className="order-1 flex-1 w-full flex flex-col min-w-0 min-h-0 rounded-md border border-cyan-500/40 bg-[#0A0E17] overflow-hidden">
              <div className="h-6 px-2 bg-[#0D121C] border-b border-slate-800 flex items-center justify-between shrink-0">
                <span className="text-[10px] font-semibold text-cyan-100 truncate">ภาพซูมการวัด</span>
                {zoomCam.active && zoomCam.scale > 1.0005 && (
                  <span
                    className="px-1.5 py-px rounded font-mono text-[10px] font-bold"
                    style={{
                      color: activeColor,
                      backgroundColor: 'rgba(9,13,20,0.85)',
                      border: `1px solid ${activeColor}`,
                    }}
                  >
                    ZOOM {zoomCam.scale.toFixed(1)}×
                  </span>
                )}
              </div>
              <div className="flex-1 flex items-center justify-center p-0.5 min-h-0 overflow-hidden">
                <div
                  ref={pvZoomRef}
                  className="relative w-full h-full flex items-center justify-center rounded overflow-hidden bg-[#090D14] border border-cyan-500/40"
                >
                  {/* Top vignette & Lesson Title Overlay directly on top zoom image */}
                  {project.showTitleOverlay !== false && (project.title || project.subtitle) && (
                    <>
                      <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/75 via-black/35 to-transparent pointer-events-none z-20" />
                      <div className="absolute top-2.5 left-3.5 z-30 max-w-[78%] pointer-events-none">
                        <h2 className="text-base sm:text-xl font-bold text-white leading-tight truncate drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                          {project.title}
                        </h2>
                        {project.subtitle && (
                          <p className="text-[11px] sm:text-xs text-slate-200/95 leading-tight truncate mt-0.5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                            {project.subtitle}
                          </p>
                        )}
                      </div>
                    </>
                  )}
                  <div
                    className="relative aspect-video shrink-0 overflow-visible"
                    style={{
                      width: pvZoomSize.w / Math.max(1, pvZoomSize.h) <= 16 / 9 ? '100%' : 'auto',
                      height: pvZoomSize.w / Math.max(1, pvZoomSize.h) > 16 / 9 ? '100%' : 'auto',
                    }}
                  >
                    <div
                      className="w-full h-full will-change-transform"
                      style={{
                        transform: `rotate(${rightViewRot}deg)`,
                        transformOrigin: 'center center',
                      }}
                    >
                      <div
                        className="w-full h-full will-change-transform"
                        style={{
                          transform: zoomCam.cssTransform,
                          transformOrigin: '0 0',
                        }}
                      >
                        {renderMediaNode(zoomVidRef, true)}
                      </div>
                    </div>

                  {/* Vector Arrow Connectors & Arrowheads */}
                  <svg
                    viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none z-10"
                    aria-hidden="true"
                  >
                    {topPreviewMarkers.map((m) => {
                      const eff = getEffectiveMarkerCoords(m, mt, mediaAspect);
                      const pTipBase = projectPointToCamera(eff.x, eff.y, zoomCam);
                      const pTip = rotateViewportPoint(pTipBase.x, pTipBase.y, rightViewRot, 16 / 9);
                      const pLblBase = projectPointToCamera(eff.labelX, eff.labelY, zoomCam);
                      const pLblRot = rotateViewportPoint(pLblBase.x, pLblBase.y, rightViewRot, 16 / 9);
                      const pLbl = clampReadoutToViewport(
                        pLblRot.x,
                        pLblRot.y,
                        zoomCam,
                        project.calloutStyle
                      );
                      const style: MarkerPointerStyle = m.markerStyle ?? DEFAULT_MARKER_STYLE;
                      const mSize = Math.max(0.35, Math.min(2.0, m.markerSize ?? DEFAULT_MARKER_SIZE));
                      const cScale = Math.max(0.45, Math.min(1.5, m.calloutScale ?? DEFAULT_CALLOUT_SCALE));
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
                        const edge = getRectEdgePoint(
                          pLbl.x + (oxPx / 640) * 100,
                          pLbl.y + (oyPx / 360) * 100,
                          ((iw * cScale) / 2 / 640) * 100,
                          ((ih * cScale) / 2 / 360) * 100,
                          pTip.x,
                          pTip.y
                        );
                        shaftAnchorX = edge.x;
                        shaftAnchorY = edge.y;
                        startPad = 0;
                      }
                      const endPad = getEndPad(style, mSize);
                      const seg = getShaftSegment(shaftAnchorX, shaftAnchorY, pTip.x, pTip.y, startPad, endPad);
                      const strokeW = Math.max(1.2, 2.5 * Math.min(1.4, Math.max(0.5, mSize)));
                      const endTime = getMarkerEndTime(m, project.duration);
                      const rem = endTime - currentTime;
                      const opacity = isPlaying && rem < 0.25 ? Math.max(0.2, rem / 0.25) : 1;

                      return (
                        <g key={`pv-sp-arr-${m.id}`} style={{ opacity }}>
                          {seg && (
                            <>
                              <line
                                x1={seg.sx}
                                y1={seg.sy}
                                x2={seg.ex}
                                y2={seg.ey}
                                stroke="rgba(9,13,20,0.8)"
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
                              />
                            </>
                          )}
                          {(style === 'arrow' || style === 'triangle') && (
                            <polygon
                              points={computeArrowPolygonPoints(
                                pTip.x,
                                pTip.y,
                                shaftAnchorX,
                                shaftAnchorY,
                                style,
                                mSize
                              )}
                              fill={m.color}
                              stroke="#0B0F17"
                              strokeWidth={Math.max(1, 1.8 * Math.min(1.2, mSize))}
                              strokeLinejoin="round"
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
                      const projPts = effPts.map((pt) => {
                        const pb = projectPointToCamera(pt.x, pt.y, zoomCam);
                        return rotateViewportPoint(pb.x, pb.y, rightViewRot, 16 / 9);
                      });
                      const polyStr = projPts
                        .map((p) => `${(p.x / 100) * SVG_W},${(p.y / 100) * SVG_H}`)
                        .join(' ');
                      const pPrev = projPts[projPts.length - 2];
                      const pLast = projPts[projPts.length - 1];
                      const dashArr = `${Math.max(2, line.dashLength * 1.4)} ${Math.max(2, line.gapLength * 1.4)}`;
                      const sw = Math.max(1.5, line.strokeWidth * 1.2);
                      return (
                        <g key={`pv-sp-dl-${line.id}`}>
                          <polyline points={polyStr} fill="none" stroke="rgba(9,13,20,0.65)" strokeWidth={sw + 2.4} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dashArr} />
                          <polyline points={polyStr} fill="none" stroke={line.color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dashArr} />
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

                  {topPreviewMarkers.map((m) => {
                    const eff = getEffectiveMarkerCoords(m, mt, mediaAspect);
                    const pTipBase = projectPointToCamera(eff.x, eff.y, zoomCam);
                    const pTip = rotateViewportPoint(pTipBase.x, pTipBase.y, rightViewRot, 16 / 9);
                    const pLblBase = projectPointToCamera(eff.labelX, eff.labelY, zoomCam);
                    const pLblRot = rotateViewportPoint(pLblBase.x, pLblBase.y, rightViewRot, 16 / 9);
                    const pLbl = clampReadoutToViewport(
                      pLblRot.x,
                      pLblRot.y,
                      zoomCam,
                      project.calloutStyle
                    );
                    const seqNum = ordered.findIndex((x) => x.id === m.id) + 1;
                    const isLatest = latestId === m.id || (!latestId && fallbackMarker?.id === m.id);
                    const endTime = getMarkerEndTime(m, project.duration);
                    const age = currentTime - m.appearTime;
                    const rem = endTime - currentTime;
                    const fadeOut = isPlaying && rem < 0.25 ? Math.max(0.2, rem / 0.25) : 1;
                    const valLen = (m.value || '').length;
                    const valSizeClass =
                      valLen >= 6 ? 'text-[11px]' : valLen >= 5 ? 'text-[13px]' : 'text-[15px]';
                    const style: MarkerPointerStyle = m.markerStyle ?? DEFAULT_MARKER_STYLE;
                    const mSize = Math.max(0.35, Math.min(2.0, m.markerSize ?? DEFAULT_MARKER_SIZE));
                    const cScale = Math.max(0.45, Math.min(1.5, m.calloutScale ?? DEFAULT_CALLOUT_SCALE));

                    return (
                      <div key={`pv-sp-m-${m.id}`} style={{ opacity: fadeOut }}>
                        <div className="absolute z-20" style={{ left: `${pTip.x}%`, top: `${pTip.y}%` }}>
                          {isPlaying && age >= 0 && age < 0.72 && (
                            <span
                              className="absolute rounded-full border-2 animate-marker-ring pointer-events-none"
                              style={{
                                borderColor: m.color,
                                width: `${Math.max(22, 42 * mSize)}px`,
                                height: `${Math.max(22, 42 * mSize)}px`,
                              }}
                            />
                          )}
                          {(style === 'arrow' || style === 'triangle') && (
                            <span
                              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed pointer-events-none"
                              style={{
                                width: `${Math.max(15, 24 * mSize)}px`,
                                height: `${Math.max(15, 24 * mSize)}px`,
                                borderColor: m.color,
                                boxShadow: '0 0 0 1px rgba(11,15,23,0.75)',
                              }}
                            />
                          )}
                          {style === 'crosshair' && (
                            <svg
                              width={Math.max(12, 26 * mSize)}
                              height={Math.max(12, 26 * mSize)}
                              viewBox="-14 -14 28 28"
                              className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                            >
                              <circle r="7.5" fill="none" stroke="#0B0F17" strokeWidth="3.6" />
                              <line x1="-12" y1="0" x2="12" y2="0" stroke="#0B0F17" strokeWidth="3.6" />
                              <line x1="0" y1="-12" x2="0" y2="12" stroke="#0B0F17" strokeWidth="3.6" />
                              <circle r="7.5" fill="none" stroke={m.color} strokeWidth="2" />
                              <line x1="-12" y1="0" x2="12" y2="0" stroke={m.color} strokeWidth="2" />
                              <line x1="0" y1="-12" x2="0" y2="12" stroke={m.color} strokeWidth="2" />
                            </svg>
                          )}
                          {style === 'pin' && (
                            <svg
                              width={Math.max(12, 24 * mSize)}
                              height={Math.max(14, 28 * mSize)}
                              viewBox="-10 -26 20 28"
                              className="absolute -translate-x-1/2 -translate-y-full pointer-events-none"
                            >
                              <path
                                d="M0,0 L-5.5,-13 A7,7 0 1,1 5.5,-13 Z"
                                fill={m.color}
                                stroke="#0B0F17"
                                strokeWidth="2"
                                strokeLinejoin="round"
                              />
                              <circle cx="0" cy="-16.5" r="2.6" fill="#0B0F17" />
                            </svg>
                          )}
                          {style === 'dot' && (
                            <span
                              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#0B0F17] pointer-events-none"
                              style={{
                                width: `${Math.max(6, 13 * mSize)}px`,
                                height: `${Math.max(6, 13 * mSize)}px`,
                                backgroundColor: m.color,
                              }}
                            />
                          )}
                        </div>

                        <div className="absolute z-20" style={{ left: `${pLbl.x}%`, top: `${pLbl.y}%` }}>
                          <div
                            className="relative"
                            style={{
                              transform: `translate(-50%, -50%) scale(${cScale})`,
                              transformOrigin: 'center center',
                            }}
                          >
                            {!m.insetMedia && (project.calloutStyle === 'circle' ? (
                              <div
                                className={`relative rounded-full flex flex-col items-center justify-center bg-[#090D14]/94 backdrop-blur-sm border-[3px] shadow-2xl ${
                                  isLatest ? 'w-[74px] h-[74px]' : 'w-[66px] h-[66px]'
                                }`}
                                style={{ borderColor: m.color }}
                              >
                                <span
                                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center font-mono text-[10px] font-bold text-slate-950 border-2 border-[#0B0F17]"
                                  style={{ backgroundColor: m.color }}
                                >
                                  {seqNum}
                                </span>
                                <span
                                  className={`font-mono font-bold text-white leading-none tabular-nums ${valSizeClass}`}
                                >
                                  {m.value || '0'}
                                </span>
                                <span
                                  className="font-mono text-[9px] font-semibold leading-none mt-1"
                                  style={{ color: m.color }}
                                >
                                  {m.unit}
                                </span>
                              </div>
                            ) : (
                              <div
                                className="w-[192px] rounded-lg bg-[#0B0F17]/94 backdrop-blur-sm px-3 py-2 border shadow-2xl"
                                style={{ borderColor: m.color }}
                              >
                                <div className="text-[10px] text-slate-300 font-medium truncate">
                                  จุดที่ {seqNum} · {m.label}
                                </div>
                                <div className="flex items-baseline gap-1.5 mt-0.5">
                                  <span className="font-mono text-lg font-bold text-white tabular-nums">
                                    {m.value}
                                  </span>
                                  <span
                                    className="font-mono text-[11px] font-semibold"
                                    style={{ color: m.color }}
                                  >
                                    {m.unit}
                                  </span>
                                </div>
                                {m.note && (
                                  <p className="text-[10px] text-slate-300/90 mt-0.5 truncate">
                                    {m.note}
                                  </p>
                                )}
                                {m.waveform !== 'none' && (
                                  <div className="mt-1">
                                    <WaveformMini
                                      waveform={m.waveform}
                                      color={m.color}
                                      phase={currentTime}
                                      height={20}
                                    />
                                  </div>
                                )}
                              </div>
                            ))}
                            {m.insetMedia && (
                              <InsetMediaFrame
                                inset={m.insetMedia}
                                color={m.color}
                                isSelected={isLatest}
                                isPlaying={isPlaying}
                                centered={true}
                                seqBadge={seqNum}
                                baseOffsetY={0}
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
                    const pBase = projectPointToCamera(tb.x, tb.y, zoomCam);
                    const p = rotateViewportPoint(pBase.x, pBase.y, rightViewRot, 16 / 9);
                    const bgFill =
                      tb.bgColor && tb.bgColor !== 'transparent'
                        ? hexToRgba(tb.bgColor, tb.bgOpacity ?? 0.78)
                        : 'transparent';
                    return (
                      <div
                        key={`pv-sp-tb-${tb.id}`}
                        style={{
                          left: `${p.x}%`,
                          top: `${p.y}%`,
                          color: tb.color,
                          backgroundColor: bgFill,
                          fontSize: `${Math.max(10, Math.round(tb.fontSize * 0.75))}px`,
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

                  {/* Corner brackets while zoomed */}
                  {zoomCam.active && zoomCam.amount > 0.12 && (
                    <div
                      className="absolute inset-0 z-20 pointer-events-none"
                      style={{ opacity: Math.min(0.85, zoomCam.amount) }}
                    >
                      <span
                        className="absolute top-2.5 left-2.5 w-4 h-4 border-t-[2.5px] border-l-[2.5px] rounded-tl"
                        style={{ borderColor: activeColor }}
                      />
                      <span
                        className="absolute top-2.5 right-2.5 w-4 h-4 border-t-[2.5px] border-r-[2.5px] rounded-tr"
                        style={{ borderColor: activeColor }}
                      />
                      <span
                        className="absolute bottom-2.5 left-2.5 w-4 h-4 border-b-[2.5px] border-l-[2.5px] rounded-bl"
                        style={{ borderColor: activeColor }}
                      />
                      <span
                        className="absolute bottom-2.5 right-2.5 w-4 h-4 border-b-[2.5px] border-r-[2.5px] rounded-br"
                        style={{ borderColor: activeColor }}
                      />
                    </div>
                  )}

                  </div>
                </div>
              </div>
            </div>
          </div>

          {project.showTimelineBar && (
            <div className="px-5 pb-3 pt-1 flex items-center gap-3 shrink-0">
              <div className="relative flex-1 h-1.5 rounded-full bg-white/20 overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-400 rounded-full"
                  style={{
                    width: `${Math.max(0, Math.min(100, (currentTime / project.duration) * 100))}%`,
                  }}
                />
              </div>
              <span className="font-mono text-xs text-white tabular-nums">
                {formatTimecode(currentTime)} / {formatTimecode(project.duration)}
              </span>
            </div>
          )}
        </div>

        {/* Bottom Controls */}
        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={onRestart}
            className="h-10 w-10 inline-flex items-center justify-center rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center gap-2 h-10 px-6 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            {isPlaying ? 'หยุด' : 'เล่นสื่อการสอน'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#05070B] flex flex-col items-center justify-center p-4 sm:p-8">
      <button
        type="button"
        onClick={onClose}
        className="absolute top-4 right-4 z-40 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
      >
        <X className="w-4 h-4" />
        ปิดพรีวิว
      </button>

      <div className="relative w-full max-w-6xl aspect-video rounded-xl overflow-hidden bg-[#090D14] border border-slate-800 shadow-2xl">
        <div
          className="w-full h-full will-change-transform"
          style={{
            transform: zoomCam.cssTransform,
            transformOrigin: '0 0',
          }}
        >
          {project.media.kind === 'video' ? (
            <video
              ref={vidRef}
              src={project.media.src}
              muted={project.videoMuted}
              playsInline
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  setMediaAspect(v.videoWidth / v.videoHeight);
                }
              }}
              style={mediaTransformStyle}
              className={`w-full h-full ${mediaFitClass}`}
            />
          ) : (
            <img
              src={project.media.src}
              alt={project.title}
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setMediaAspect(img.naturalWidth / img.naturalHeight);
                }
              }}
              style={mediaTransformStyle}
              className={`w-full h-full ${mediaFitClass}`}
            />
          )}
        </div>

        <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/75 via-black/30 to-transparent pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />

        {project.showTitleOverlay && (
          <div className="absolute top-5 left-6 right-24 pointer-events-none">
            <h2 className="text-xl sm:text-2xl font-bold text-white drop-shadow">{project.title}</h2>
            {project.subtitle && (
              <p className="text-sm text-slate-200/90 mt-1 drop-shadow">{project.subtitle}</p>
            )}
          </div>
        )}

        {/* Vector Arrow Connectors & Arrowheads */}
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none z-10"
          aria-hidden="true"
        >
          {visibleMarkers.map((m) => {
            const eff = getEffectiveMarkerCoords(m, mt, mediaAspect);
            const pTip = projectPointToCamera(eff.x, eff.y, zoomCam);
            const pLblRaw = projectPointToCamera(eff.labelX, eff.labelY, zoomCam);
            const pLbl = clampReadoutToViewport(pLblRaw.x, pLblRaw.y, zoomCam, project.calloutStyle);
            const style: MarkerPointerStyle = m.markerStyle ?? DEFAULT_MARKER_STYLE;
            const mSize = Math.max(0.35, Math.min(2.0, m.markerSize ?? DEFAULT_MARKER_SIZE));
            const cScale = Math.max(0.45, Math.min(1.5, m.calloutScale ?? DEFAULT_CALLOUT_SCALE));
            let lxPct = pLbl.x;
            let lyPct = pLbl.y;
            let startPad = project.calloutStyle === 'circle' ? 35 * cScale : 12;
            if (m.insetMedia) {
              const { width: iw, height: ih } = computeInsetBoxSize(
                m.insetMedia.aspect,
                m.insetMedia.scale
              );
              const oxPx = (Number.isFinite(m.insetMedia.offsetX) ? (m.insetMedia.offsetX as number) : 0) * cScale;
              const oyPx = (Number.isFinite(m.insetMedia.offsetY) ? (m.insetMedia.offsetY as number) : 0) * cScale;
              const edge = getRectEdgePoint(
                pLbl.x + (oxPx / 768) * 100,
                pLbl.y + (oyPx / 432) * 100,
                ((iw * cScale) / 2 / 768) * 100,
                ((ih * cScale) / 2 / 432) * 100,
                pTip.x,
                pTip.y
              );
              lxPct = edge.x;
              lyPct = edge.y;
              startPad = 0;
            }
            const endPad = getEndPad(style, mSize);
            const seg = getShaftSegment(lxPct, lyPct, pTip.x, pTip.y, startPad, endPad);
            const strokeW = Math.max(1.2, 2.5 * Math.min(1.4, Math.max(0.5, mSize)));
            const endTime = getMarkerEndTime(m, project.duration);
            const rem = endTime - currentTime;
            const opacity = rem < 0.25 ? Math.max(0.2, rem / 0.25) : 1;

            return (
              <g key={`pv-arrow-${m.id}`} style={{ opacity }}>
                {seg && (
                  <>
                    <line
                      x1={seg.sx}
                      y1={seg.sy}
                      x2={seg.ex}
                      y2={seg.ey}
                      stroke="rgba(9,13,20,0.8)"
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
                    />
                  </>
                )}
                {(style === 'arrow' || style === 'triangle') && (
                  <polygon
                    points={computeArrowPolygonPoints(pTip.x, pTip.y, lxPct, lyPct, style, mSize)}
                    fill={m.color}
                    stroke="#0B0F17"
                    strokeWidth={Math.max(1, 1.8 * Math.min(1.2, mSize))}
                    strokeLinejoin="round"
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
              <g key={`pv-dl-${line.id}`}>
                <polyline points={polyStr} fill="none" stroke="rgba(9,13,20,0.65)" strokeWidth={sw + 2.4} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dashArr} />
                <polyline points={polyStr} fill="none" stroke={line.color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dashArr} />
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

        {visibleMarkers.map((m) => {
          const eff = getEffectiveMarkerCoords(m, mt, mediaAspect);
          const pTip = projectPointToCamera(eff.x, eff.y, zoomCam);
          const pLblRaw = projectPointToCamera(eff.labelX, eff.labelY, zoomCam);
          const pLbl = clampReadoutToViewport(pLblRaw.x, pLblRaw.y, zoomCam, project.calloutStyle);
          const seqNum = ordered.findIndex((x) => x.id === m.id) + 1;
          const isLatest = latestId === m.id;
          const endTime = getMarkerEndTime(m, project.duration);
          const age = currentTime - m.appearTime;
          const rem = endTime - currentTime;
          const fadeOut = rem < 0.25 ? Math.max(0.2, rem / 0.25) : 1;
          const lx = pLbl.x;
          const ly = pLbl.y;
          const valLen = (m.value || '').length;
          const valSizeClass =
            valLen >= 6 ? 'text-[13px]' : valLen >= 5 ? 'text-[15px]' : 'text-[18px]';
          const style: MarkerPointerStyle = m.markerStyle ?? DEFAULT_MARKER_STYLE;
          const mSize = Math.max(0.35, Math.min(2.0, m.markerSize ?? DEFAULT_MARKER_SIZE));
          const cScale = Math.max(0.45, Math.min(1.5, m.calloutScale ?? DEFAULT_CALLOUT_SCALE));

          return (
            <div key={m.id} style={{ opacity: fadeOut }}>
              {/* Pointer tip */}
              <div className="absolute z-20" style={{ left: `${pTip.x}%`, top: `${pTip.y}%` }}>
                {age >= 0 && age < 0.72 && (
                  <span
                    className="absolute rounded-full border-2 animate-marker-ring pointer-events-none"
                    style={{
                      borderColor: m.color,
                      width: `${Math.max(24, 48 * mSize)}px`,
                      height: `${Math.max(24, 48 * mSize)}px`,
                    }}
                  />
                )}
                {(style === 'arrow' || style === 'triangle') && (
                  <span
                    className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed pointer-events-none"
                    style={{
                      width: `${Math.max(16, 26 * mSize)}px`,
                      height: `${Math.max(16, 26 * mSize)}px`,
                      borderColor: m.color,
                      boxShadow: '0 0 0 1px rgba(11,15,23,0.75)',
                    }}
                  />
                )}
                {style === 'crosshair' && (
                  <svg
                    width={Math.max(12, 28 * mSize)}
                    height={Math.max(12, 28 * mSize)}
                    viewBox="-14 -14 28 28"
                    className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                  >
                    <circle r="7.5" fill="none" stroke="#0B0F17" strokeWidth="3.6" />
                    <line x1="-12" y1="0" x2="12" y2="0" stroke="#0B0F17" strokeWidth="3.6" />
                    <line x1="0" y1="-12" x2="0" y2="12" stroke="#0B0F17" strokeWidth="3.6" />
                    <circle r="7.5" fill="none" stroke={m.color} strokeWidth="2" />
                    <line x1="-12" y1="0" x2="12" y2="0" stroke={m.color} strokeWidth="2" />
                    <line x1="0" y1="-12" x2="0" y2="12" stroke={m.color} strokeWidth="2" />
                  </svg>
                )}
                {style === 'pin' && (
                  <svg
                    width={Math.max(12, 26 * mSize)}
                    height={Math.max(14, 30 * mSize)}
                    viewBox="-10 -26 20 28"
                    className="absolute -translate-x-1/2 -translate-y-full pointer-events-none"
                  >
                    <path
                      d="M0,0 L-5.5,-13 A7,7 0 1,1 5.5,-13 Z"
                      fill={m.color}
                      stroke="#0B0F17"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                    <circle cx="0" cy="-16.5" r="2.6" fill="#0B0F17" />
                  </svg>
                )}
                {style === 'dot' && (
                  <span
                    className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#0B0F17] pointer-events-none"
                    style={{
                      width: `${Math.max(6, 14 * mSize)}px`,
                      height: `${Math.max(6, 14 * mSize)}px`,
                      backgroundColor: m.color,
                    }}
                  />
                )}
              </div>

              {/* Free circle or card readout scaled by calloutScale */}
              <div className="absolute z-20" style={{ left: `${lx}%`, top: `${ly}%` }}>
                <div
                  className="relative"
                  style={{
                    transform: `translate(-50%, -50%) scale(${cScale})`,
                    transformOrigin: 'center center',
                  }}
                >
                  {!m.insetMedia && (project.calloutStyle === 'circle' ? (
                    <div
                      className={`relative rounded-full flex flex-col items-center justify-center bg-[#090D14]/94 backdrop-blur-sm border-[3px] shadow-2xl ${
                        isLatest ? 'w-[90px] h-[90px]' : 'w-[80px] h-[80px]'
                      }`}
                      style={{ borderColor: m.color }}
                    >
                      <span
                        className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full flex items-center justify-center font-mono text-[11px] font-bold text-slate-950 border-2 border-[#0B0F17]"
                        style={{ backgroundColor: m.color }}
                      >
                        {seqNum}
                      </span>
                      <span
                        className={`font-mono font-bold text-white leading-none tabular-nums ${valSizeClass}`}
                      >
                        {m.value || '0'}
                      </span>
                      <span
                        className="font-mono text-[10px] font-semibold leading-none mt-1"
                        style={{ color: m.color }}
                      >
                        {m.unit}
                      </span>
                    </div>
                  ) : (
                    <div
                      className="w-[230px] rounded-lg bg-[#0B0F17]/94 backdrop-blur-sm px-3.5 py-2.5 border shadow-2xl"
                      style={{ borderColor: m.color }}
                    >
                      <div className="text-xs text-slate-300 font-medium truncate">
                        จุดที่ {seqNum} · {m.label}
                      </div>
                      <div className="flex items-baseline gap-1.5 mt-1">
                        <span className="font-mono text-2xl font-bold text-white tabular-nums">
                          {m.value}
                        </span>
                        <span className="font-mono text-xs font-semibold" style={{ color: m.color }}>
                          {m.unit}
                        </span>
                      </div>
                      {m.note && <p className="text-xs text-slate-300/90 mt-1">{m.note}</p>}
                      {m.waveform !== 'none' && (
                        <div className="mt-1.5">
                          <WaveformMini waveform={m.waveform} color={m.color} phase={currentTime} />
                        </div>
                      )}
                    </div>
                  ))}
                  {m.insetMedia && (
                    <InsetMediaFrame
                      inset={m.insetMedia}
                      color={m.color}
                      isSelected={isLatest}
                      isPlaying={isPlaying}
                      centered={true}
                      seqBadge={seqNum}
                      baseOffsetY={0}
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
              key={`pv-tb-${tb.id}`}
              style={{
                left: `${p.x}%`,
                top: `${p.y}%`,
                color: tb.color,
                backgroundColor: bgFill,
                fontSize: `${Math.max(10, Math.round(tb.fontSize * 0.9))}px`,
                fontWeight: tb.bold ? 700 : 500,
                borderColor: tb.border ? tb.color : 'transparent',
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 px-2.5 py-1 rounded-md max-w-[78%] whitespace-pre-wrap text-center leading-snug pointer-events-none shadow-lg ${
                tb.border ? 'border' : ''
              }`}
            >
              {tb.text || 'ข้อความ'}
            </div>
          );
        })}

        {/* Subtle Cinematic Zoom Focus Brackets & Badge */}
        {zoomCam.active && zoomCam.amount > 0.12 && (
          <div
            className="absolute inset-0 z-20 pointer-events-none"
            style={{ opacity: Math.min(0.9, zoomCam.amount) }}
          >
            <span
              className="absolute top-4 left-4 w-6 h-6 border-t-[3px] border-l-[3px] rounded-tl"
              style={{ borderColor: zoomCam.activeColor ?? '#22D3EE' }}
            />
            <span
              className="absolute top-4 right-4 w-6 h-6 border-t-[3px] border-r-[3px] rounded-tr"
              style={{ borderColor: zoomCam.activeColor ?? '#22D3EE' }}
            />
            <span
              className={`absolute left-4 w-6 h-6 border-b-[3px] border-l-[3px] rounded-bl ${
                project.showTimelineBar ? 'bottom-10' : 'bottom-4'
              }`}
              style={{ borderColor: zoomCam.activeColor ?? '#22D3EE' }}
            />
            <span
              className={`absolute right-4 w-6 h-6 border-b-[3px] border-r-[3px] rounded-br ${
                project.showTimelineBar ? 'bottom-10' : 'bottom-4'
              }`}
              style={{ borderColor: zoomCam.activeColor ?? '#22D3EE' }}
            />
            <span
              className="absolute top-5 right-6 px-2.5 py-0.5 rounded-md bg-[#090D14]/85 border font-mono text-xs font-bold tracking-wide"
              style={{
                color: zoomCam.activeColor ?? '#22D3EE',
                borderColor: zoomCam.activeColor ?? '#22D3EE',
              }}
            >
              ZOOM {zoomCam.scale.toFixed(1)}×
            </span>
          </div>
        )}

        {/* Optional Bottom-Right Logo Badge (same size as measurement circle) */}
        {project.showLogo !== false && project.logo?.src && (
          <div className="absolute bottom-12 right-6 z-20 w-[80px] h-[80px] rounded-full overflow-hidden border-[2.5px] border-amber-400/80 bg-[#090D14]/90 shadow-2xl pointer-events-none">
            <img
              src={project.logo.src}
              alt={project.logo.name || 'โลโก้'}
              className="w-full h-full object-cover"
              draggable={false}
            />
          </div>
        )}

        {project.showTimelineBar && (
          <div className="absolute inset-x-6 bottom-4 flex items-center gap-3">
            <div className="relative flex-1 h-1.5 rounded-full bg-white/25 overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 bg-amber-400 rounded-full"
                style={{
                  width: `${Math.max(0, Math.min(100, (currentTime / project.duration) * 100))}%`,
                }}
              />
            </div>
            <span className="font-mono text-xs text-white tabular-nums">
              {formatTimecode(currentTime)} / {formatTimecode(project.duration)}
            </span>
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="mt-5 flex items-center gap-3">
        <button
          type="button"
          onClick={onRestart}
          className="h-10 w-10 inline-flex items-center justify-center rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          className="inline-flex items-center gap-2 h-10 px-6 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 cursor-pointer"
        >
          {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
          {isPlaying ? 'หยุด' : 'เล่นสื่อการสอน'}
        </button>
      </div>
    </div>
  );
}
