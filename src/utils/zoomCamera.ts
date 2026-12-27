import type { CalloutStyle, MarkerPoint, MediaTransform } from '../types';
import {
  DEFAULT_ZOOM_BOX_WIDTH,
  DEFAULT_ZOOM_TRANSITION,
  MAX_ZOOM_BOX_WIDTH,
  MIN_ZOOM_BOX_WIDTH,
  getMarkerEndTime,
  sortMarkersByTime,
} from '../types';
import { mediaAnchorToStagePct } from './mediaCoords';

export interface EffectiveZoomBox {
  x: number;
  y: number;
  boxWidthPct: number;
  magnification: number;
  duration: number;
  transitionSec: number;
}

export interface ZoomCameraState {
  active: boolean;
  activeMarkerId: string | null;
  activeSeqNum: number;
  activeColor: string | null;
  amount: number; // 0 (full frame) .. 1 (fully zoomed into box)
  winX: number; // Visible viewport center X in stage %
  winY: number; // Visible viewport center Y in stage %
  winW: number; // Visible viewport width in stage % (100 .. boxWidthPct)
  scale: number; // Current magnification (100 / winW)
  targetScale: number; // Full box magnification (100 / boxWidthPct)
  translateXPct: number; // For transformOrigin: '0 0'
  translateYPct: number; // For transformOrigin: '0 0'
  cssTransform: string;
}

export const IDENTITY_ZOOM_CAMERA: ZoomCameraState = {
  active: false,
  activeMarkerId: null,
  activeSeqNum: 0,
  activeColor: null,
  amount: 0,
  winX: 50,
  winY: 50,
  winW: 100,
  scale: 1,
  targetScale: 1,
  translateXPct: 0,
  translateYPct: 0,
  cssTransform: 'translate(0%, 0%) scale(1)',
};

function easeInOutCubic(p: number): number {
  const t = Math.max(0, Math.min(1, p));
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function clampZoomBoxWidth(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_ZOOM_BOX_WIDTH;
  return Number(Math.max(MIN_ZOOM_BOX_WIDTH, Math.min(MAX_ZOOM_BOX_WIDTH, val)).toFixed(1));
}

export function clampSplitPct(val: number | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 13;
  return Math.max(10, Math.min(65, Math.round(val)));
}

export function clampRightBoxWidth(val: number): number {
  if (!Number.isFinite(val)) return 60;
  return Number(Math.max(16, Math.min(100, val)).toFixed(2));
}

export function normalizeDegrees(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let r = deg % 360;
  if (r > 180) r -= 360;
  if (r <= -180) r += 360;
  return Number(r.toFixed(1));
}

/** Rotates a viewport % coordinate around center (50, 50) accounting for container aspect ratio. */
export function rotateViewportPoint(
  vx: number,
  vy: number,
  deg: number,
  aspect = 16 / 9
): { x: number; y: number } {
  if (!deg || Math.abs(deg) < 0.01) return { x: vx, y: vy };
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = (vx - 50) * aspect;
  const dy = vy - 50;
  return {
    x: 50 + (dx * c - dy * s) / aspect,
    y: 50 + (dx * s + dy * c),
  };
}

/** Inverse-rotates a viewport % coordinate around center (50, 50). */
export function unrotateViewportPoint(
  rx: number,
  ry: number,
  deg: number,
  aspect = 16 / 9
): { x: number; y: number } {
  return rotateViewportPoint(rx, ry, -deg, aspect);
}

export function magnificationToBoxWidth(mag: number): number {
  if (!Number.isFinite(mag) || mag <= 0.1) return DEFAULT_ZOOM_BOX_WIDTH;
  return clampZoomBoxWidth(100 / mag);
}

export function boxWidthToMagnification(boxWidthPct: number): number {
  const w = clampZoomBoxWidth(boxWidthPct);
  return Number((100 / w).toFixed(2));
}

/**
 * Resolves a marker's crop box in normalized media-stage percentages (0..100),
 * keeping it glued to the image if lockedToMedia is enabled.
 */
export function getEffectiveZoomBox(
  marker: MarkerPoint,
  mt: MediaTransform | undefined,
  mediaAspect: number,
  projectDuration: number
): EffectiveZoomBox {
  const z = marker.zoomFocus;
  const boxWidthPct = clampZoomBoxWidth(z?.boxWidthPct ?? DEFAULT_ZOOM_BOX_WIDTH);
  const half = boxWidthPct / 2;
  const isLocked = marker.lockedToMedia !== false;

  let cx = z && Number.isFinite(z.x) ? z.x : marker.x;
  let cy = z && Number.isFinite(z.y) ? z.y : marker.y;

  if (isLocked && z?.anchor) {
    const projected = mediaAnchorToStagePct(z.anchor, mt, mediaAspect);
    if (Number.isFinite(projected.x) && Number.isFinite(projected.y)) {
      cx = projected.x;
      cy = projected.y;
    }
  } else if (isLocked && marker.tipAnchor && (!z || (!Number.isFinite(z.x) && !Number.isFinite(z.y)))) {
    const projected = mediaAnchorToStagePct(marker.tipAnchor, mt, mediaAspect);
    if (Number.isFinite(projected.x) && Number.isFinite(projected.y)) {
      cx = projected.x;
      cy = projected.y;
    }
  }

  cx = Number(Math.max(half, Math.min(100 - half, cx)).toFixed(2));
  cy = Number(Math.max(half, Math.min(100 - half, cy)).toFixed(2));

  const maxVisibleDur = Math.max(0.5, getMarkerEndTime(marker, projectDuration) - marker.appearTime);
  const rawDur = z && Number.isFinite(z.duration) ? z.duration : maxVisibleDur;
  const duration = Number(Math.max(0.5, Math.min(maxVisibleDur, rawDur)).toFixed(1));
  const rawTr = z && Number.isFinite(z.transitionSec) ? z.transitionSec! : DEFAULT_ZOOM_TRANSITION;
  const transitionSec = Math.max(0.12, Math.min(1.5, rawTr, duration * 0.42));

  return {
    x: cx,
    y: cy,
    boxWidthPct,
    magnification: boxWidthToMagnification(boxWidthPct),
    duration,
    transitionSec,
  };
}

/**
 * Builds a ZoomCameraState locked directly onto a specific marker's crop box or an interactive custom view box
 * (used by the Right Zoom panel in split-screen mode, supporting 0 markers and 1.0×..6.25× pinch-zoom).
 */
export function buildLockedZoomCamera(
  marker: MarkerPoint | null,
  seqNum: number,
  mt: MediaTransform | undefined,
  mediaAspect: number,
  projectDuration: number,
  overrideBox?: { x: number; y: number; boxWidthPct: number } | null
): ZoomCameraState {
  if (overrideBox) {
    const winW = clampRightBoxWidth(overrideBox.boxWidthPct);
    const half = winW / 2;
    const cx = Number(Math.max(half, Math.min(100 - half, overrideBox.x)).toFixed(2));
    const cy = Number(Math.max(half, Math.min(100 - half, overrideBox.y)).toFixed(2));
    const scale = 100 / winW;
    const translateXPct = 50 - cx * scale;
    const translateYPct = 50 - cy * scale;
    return {
      active: scale > 1.0005,
      activeMarkerId: marker?.id ?? null,
      activeSeqNum: seqNum,
      activeColor: marker?.color ?? '#22D3EE',
      amount: scale > 1.0005 ? 1 : 0,
      winX: cx,
      winY: cy,
      winW,
      scale,
      targetScale: Number(scale.toFixed(2)),
      translateXPct,
      translateYPct,
      cssTransform: `translate(${translateXPct.toFixed(3)}%, ${translateYPct.toFixed(3)}%) scale(${scale.toFixed(4)})`,
    };
  }
  if (!marker) {
    return {
      ...IDENTITY_ZOOM_CAMERA,
      winW: 100,
      scale: 1,
    };
  }
  const box = getEffectiveZoomBox(marker, mt, mediaAspect, projectDuration);
  const winW = box.boxWidthPct;
  const scale = 100 / winW;
  const translateXPct = 50 - box.x * scale;
  const translateYPct = 50 - box.y * scale;
  return {
    active: true,
    activeMarkerId: marker.id,
    activeSeqNum: seqNum,
    activeColor: marker.color,
    amount: 1,
    winX: box.x,
    winY: box.y,
    winW,
    scale,
    targetScale: box.magnification,
    translateXPct,
    translateYPct,
    cssTransform: `translate(${translateXPct.toFixed(3)}%, ${translateYPct.toFixed(3)}%) scale(${scale.toFixed(4)})`,
  };
}

/**
 * Computes the smooth zoom camera transform at the given playback time.
 * Used for single-stage mode and timed zoom animations during playback/export.
 */
export function computeZoomCameraState(
  markers: MarkerPoint[],
  currentTime: number,
  projectDuration: number,
  mt: MediaTransform | undefined,
  mediaAspect: number,
  forceAllMarkers = false,
  instantCut = false
): ZoomCameraState {
  const ordered = sortMarkersByTime(markers).filter((m) => m.appearTime <= projectDuration);

  let chosen: { marker: MarkerPoint; seqNum: number; box: EffectiveZoomBox; amount: number } | null =
    null;

  for (let i = 0; i < ordered.length; i++) {
    const m = ordered[i];
    if (!forceAllMarkers && !m.zoomFocus?.enabled) continue;
    const box = getEffectiveZoomBox(m, mt, mediaAspect, projectDuration);
    const localT = currentTime - m.appearTime;
    if (localT < 0 || localT >= box.duration) continue;

    let amount = 1;
    if (!instantCut) {
      const tr = box.transitionSec;
      if (localT < tr) {
        amount = easeInOutCubic(localT / tr);
      } else if (localT > box.duration - tr) {
        amount = easeInOutCubic((box.duration - localT) / tr);
      }
    }

    if (amount > 0.001) {
      chosen = { marker: m, seqNum: i + 1, box, amount };
    }
  }

  if (!chosen) return IDENTITY_ZOOM_CAMERA;

  const { marker, seqNum, box, amount } = chosen;
  const winW = 100 + (box.boxWidthPct - 100) * amount;
  const winX = (1 - amount) * 50 + amount * box.x;
  const winY = (1 - amount) * 50 + amount * box.y;
  const scale = 100 / winW;
  const translateXPct = 50 - winX * scale;
  const translateYPct = 50 - winY * scale;

  return {
    active: true,
    activeMarkerId: marker.id,
    activeSeqNum: seqNum,
    activeColor: marker.color,
    amount,
    winX,
    winY,
    winW,
    scale,
    targetScale: box.magnification,
    translateXPct,
    translateYPct,
    cssTransform: `translate(${translateXPct.toFixed(3)}%, ${translateYPct.toFixed(3)}%) scale(${scale.toFixed(4)})`,
  };
}

/** Projects a stage percentage coordinate (0..100) into the current zoomed viewport (0..100). */
export function projectPointToCamera(
  xPct: number,
  yPct: number,
  cam: ZoomCameraState
): { x: number; y: number } {
  if (!cam.active || cam.scale <= 1.0005) {
    return { x: xPct, y: yPct };
  }
  return {
    x: 50 + (xPct - cam.winX) * cam.scale,
    y: 50 + (yPct - cam.winY) * cam.scale,
  };
}

/** Inverse-projects a zoomed viewport percentage coordinate (0..100) back into full-image stage percentage (0..100). */
export function unprojectPointFromCamera(
  vxPct: number,
  vyPct: number,
  cam: ZoomCameraState
): { x: number; y: number } {
  if (!cam.active || cam.scale <= 1.0005) {
    return { x: vxPct, y: vyPct };
  }
  return {
    x: cam.winX + (vxPct - 50) / cam.scale,
    y: cam.winY + (vyPct - 50) / cam.scale,
  };
}

/** Gently keeps a readout circle/card center inside the visible frame while zoomed in without restricting free dragging. */
export function clampReadoutToViewport(
  vx: number,
  vy: number,
  cam: ZoomCameraState,
  calloutStyle: CalloutStyle
): { x: number; y: number } {
  if (!cam.active || cam.amount < 0.02) return { x: vx, y: vy };
  const padX = calloutStyle === 'card' ? 6 : 3;
  const padTop = calloutStyle === 'card' ? 5 : 3;
  const padBottom = calloutStyle === 'card' ? 6 : 3;
  const clampedX = Math.max(padX, Math.min(100 - padX, vx));
  const clampedY = Math.max(padTop, Math.min(100 - padBottom, vy));
  return {
    x: vx + (clampedX - vx) * cam.amount,
    y: vy + (clampedY - vy) * cam.amount,
  };
}
