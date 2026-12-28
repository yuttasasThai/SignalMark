import type { DashedLineAnnotation, MarkerPoint, MediaTransform } from '../types';
import { DEFAULT_MEDIA_TRANSFORM, getDashedLinePoints } from '../types';

export interface MediaAnchor {
  u: number; // Normalized media-local X (-0.5..0.5 from media center)
  v: number; // Normalized media-local Y (-0.5..0.5 from media center)
}

const STAGE_W = 16;
const STAGE_H = 9;
const STAGE_ASPECT = STAGE_W / STAGE_H;

function getBaseMediaSize(fit: MediaTransform['fit'], mediaAspect: number): { bw: number; bh: number } {
  const aspect = Number.isFinite(mediaAspect) && mediaAspect > 0.05 ? mediaAspect : STAGE_ASPECT;
  if (fit === 'cover') {
    if (aspect > STAGE_ASPECT) {
      return { bw: STAGE_H * aspect, bh: STAGE_H };
    }
    return { bw: STAGE_W, bh: STAGE_W / aspect };
  }
  // contain
  if (aspect > STAGE_ASPECT) {
    return { bw: STAGE_W, bh: STAGE_W / aspect };
  }
  return { bw: STAGE_H * aspect, bh: STAGE_H };
}

/**
 * Converts a normalized media-local anchor (u, v) to stage percentage coordinates (xPct, yPct)
 * using the exact CSS transform order: translate(offset) rotate(deg) scale(scale).
 */
export function mediaAnchorToStagePct(
  anchor: MediaAnchor,
  mt: MediaTransform | undefined,
  mediaAspect: number
): { x: number; y: number } {
  const t = mt ?? DEFAULT_MEDIA_TRANSFORM;
  const { bw, bh } = getBaseMediaSize(t.fit, mediaAspect);
  const scale = Number.isFinite(t.scale) && t.scale > 0.05 ? t.scale : 1;
  const rad = ((Number.isFinite(t.rotation) ? t.rotation : 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const sx = anchor.u * bw * scale;
  const sy = anchor.v * bh * scale;
  const rx = sx * cos - sy * sin;
  const ry = sx * sin + sy * cos;

  const px = STAGE_W / 2 + (t.offsetX / 100) * STAGE_W + rx;
  const py = STAGE_H / 2 + (t.offsetY / 100) * STAGE_H + ry;

  return {
    x: Number(((px / STAGE_W) * 100).toFixed(3)),
    y: Number(((py / STAGE_H) * 100).toFixed(3)),
  };
}

/**
 * Inverse transform: converts stage percentage coordinates (xPct, yPct)
 * into a normalized media-local anchor (u, v) that stays glued to the exact image pixel
 * across zoom, resize, rotate, pan, and contain/cover changes.
 */
export function stagePctToMediaAnchor(
  xPct: number,
  yPct: number,
  mt: MediaTransform | undefined,
  mediaAspect: number
): MediaAnchor {
  const t = mt ?? DEFAULT_MEDIA_TRANSFORM;
  const { bw, bh } = getBaseMediaSize(t.fit, mediaAspect);
  const scale = Number.isFinite(t.scale) && t.scale > 0.05 ? t.scale : 1;
  const rad = ((Number.isFinite(t.rotation) ? t.rotation : 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const px = (xPct / 100) * STAGE_W;
  const py = (yPct / 100) * STAGE_H;
  const rx = px - STAGE_W / 2 - (t.offsetX / 100) * STAGE_W;
  const ry = py - STAGE_H / 2 - (t.offsetY / 100) * STAGE_H;

  // Inverse rotation (-rad)
  const sx = rx * cos + ry * sin;
  const sy = -rx * sin + ry * cos;

  return {
    u: sx / (scale * bw),
    v: sy / (scale * bh),
  };
}

/**
 * Returns the exact screen/canvas stage % coordinates for a marker's pointer tip and readout card.
 * If the marker is locked to the media and has saved anchors, it projects straight from the image!
 */
export function getEffectiveMarkerCoords(
  marker: MarkerPoint,
  mt: MediaTransform | undefined,
  mediaAspect: number
): { x: number; y: number; labelX: number; labelY: number } {
  const isLocked = marker.lockedToMedia !== false;
  const safeX = Number.isFinite(marker.x) ? marker.x : 50;
  const safeY = Number.isFinite(marker.y) ? marker.y : 50;
  const safeLX = Number.isFinite(marker.labelX) ? marker.labelX : safeX;
  const safeLY = Number.isFinite(marker.labelY) ? marker.labelY : safeY;

  if (!isLocked) {
    return { x: safeX, y: safeY, labelX: safeLX, labelY: safeLY };
  }

  const tip = marker.tipAnchor
    ? mediaAnchorToStagePct(marker.tipAnchor, mt, mediaAspect)
    : { x: safeX, y: safeY };

  const label = marker.labelAnchor
    ? mediaAnchorToStagePct(marker.labelAnchor, mt, mediaAspect)
    : { x: safeLX, y: safeLY };

  return {
    x: tip.x,
    y: tip.y,
    labelX: label.x,
    labelY: label.y,
  };
}

/**
 * Returns effective canonical stage % points for a multi-point dashed line.
 * When lockedToMedia !== false and a point has a saved media anchor, it projects straight from the image!
 */
export function getEffectiveDashedLinePoints(
  line: DashedLineAnnotation,
  mt: MediaTransform | undefined,
  mediaAspect: number
): Array<{ x: number; y: number }> {
  const pts = getDashedLinePoints(line);
  const isLocked = line.lockedToMedia !== false;
  return pts.map((pt) => {
    if (isLocked && pt.anchor && Number.isFinite(pt.anchor.u) && Number.isFinite(pt.anchor.v)) {
      return mediaAnchorToStagePct(pt.anchor, mt, mediaAspect);
    }
    return { x: pt.x, y: pt.y };
  });
}
