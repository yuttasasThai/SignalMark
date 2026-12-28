import type { CalloutPlacement, DashedLineAnnotation, MarkerPoint, MediaTransform, StudioProject, TextBoxAnnotation, WaveformType } from '../types';
import { DEFAULT_MEDIA_TRANSFORM, computeInsetBoxSize, formatTimecode, getMarkerEndTime, getMarkerLeadInSec, getRectEdgePoint, hexToRgba, isAnnotationVisibleAt, isMarkerTopVisibleAt, isMarkerVisibleAt, sortMarkersByTime } from '../types';
import { getEffectiveDashedLinePoints, getEffectiveMarkerCoords } from './mediaCoords';
import {
  buildLockedZoomCamera,
  clampReadoutToViewport,
  clampSplitPct,
  computeZoomCameraState,
  projectPointToCamera,
  rotateViewportPoint,
  type ZoomCameraState,
} from './zoomCamera';

export interface RenderFrameOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  project: StudioProject;
  currentTime: number;
  mediaEl: HTMLImageElement | HTMLVideoElement | null;
  logoEl?: HTMLImageElement | null;
  insetElements?: Record<string, HTMLImageElement | HTMLVideoElement | null>;
  /** Always render both reference overview and zoom panel with generous proportions for video export */
  forceSplitForExport?: boolean;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawTransformedMedia(
  ctx: CanvasRenderingContext2D,
  media: HTMLImageElement | HTMLVideoElement,
  width: number,
  height: number,
  transform: MediaTransform,
  clipBounds = true
) {
  const mw =
    media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth || media.width;
  const mh =
    media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight || media.height;
  if (!mw || !mh) return;

  const baseScale =
    transform.fit === 'cover' ? Math.max(width / mw, height / mh) : Math.min(width / mw, height / mh);
  const dw = mw * baseScale;
  const dh = mh * baseScale;

  const tx = width / 2 + ((transform.offsetX ?? 0) / 100) * width;
  const ty = height / 2 + ((transform.offsetY ?? 0) / 100) * height;
  const rad = ((transform.rotation ?? 0) * Math.PI) / 180;
  const sc = Math.max(0.1, transform.scale ?? 1);

  ctx.save();
  if (clipBounds) {
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
  }
  ctx.translate(tx, ty);
  ctx.rotate(rad);
  ctx.scale(sc, sc);
  ctx.drawImage(media, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

function drawWaveformPath(
  ctx: CanvasRenderingContext2D,
  waveform: WaveformType,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  phase: number
) {
  // Subtle grid line
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y + h / 2);
  ctx.lineTo(x + w, y + h / 2);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();

  const samples = 80;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const px = x + t * w;
    let ny = 0;
    const arg = t * Math.PI * 6 + phase * 5;

    switch (waveform) {
      case 'dc':
        ny = -0.35;
        break;
      case 'sine':
        ny = Math.sin(arg) * 0.72;
        break;
      case 'square':
        ny = Math.sin(arg) >= 0 ? -0.68 : 0.68;
        break;
      case 'pwm':
        ny = ((t * 3 + phase * 0.8) % 1) < 0.32 ? -0.7 : 0.65;
        break;
      case 'triangle':
        ny = (2 / Math.PI) * Math.asin(Math.sin(arg)) * 0.75;
        break;
      case 'ripple':
        ny = -0.25 + Math.sin(arg * 2.2) * 0.26 + Math.sin(arg * 5.7) * 0.08;
        break;
      default:
        ny = 0;
    }

    const py = y + h / 2 + ny * (h * 0.42);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

export function resolveCalloutSide(
  placement: CalloutPlacement,
  xPct: number,
  yPct: number
): 'top' | 'bottom' | 'left' | 'right' {
  if (placement !== 'auto') return placement;
  if (yPct > 66) return 'top';
  if (yPct < 28) return 'bottom';
  if (xPct > 72) return 'left';
  if (xPct < 24) return 'right';
  return 'top';
}

function fitRect16x9(boxX: number, boxY: number, boxW: number, boxH: number) {
  const target = 16 / 9;
  let w = boxW;
  let h = w / target;
  if (h > boxH) {
    h = boxH;
    w = h * target;
  }
  return {
    x: boxX + (boxW - w) / 2,
    y: boxY + (boxH - h) / 2,
    w,
    h,
  };
}

function drawLogoBadge(
  ctx: CanvasRenderingContext2D,
  logoEl: HTMLImageElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  logoSize: number,
  marginRight: number,
  marginBottom: number
) {
  const lx = rx + rw - logoSize - marginRight;
  const ly = ry + rh - logoSize - marginBottom;
  const lcx = lx + logoSize / 2;
  const lcy = ly + logoSize / 2;
  const lr = logoSize / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(lcx, lcy, lr, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(9, 13, 20, 0.9)';
  ctx.fill();
  ctx.clip();

  const lw = logoEl.naturalWidth || logoEl.width;
  const lh = logoEl.naturalHeight || logoEl.height;
  if (lw > 0 && lh > 0) {
    const sc = Math.max(logoSize / lw, logoSize / lh);
    ctx.drawImage(
      logoEl,
      lcx - (lw * sc) / 2,
      lcy - (lh * sc) / 2,
      lw * sc,
      lh * sc
    );
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(lcx, lcy, lr, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
  ctx.lineWidth = Math.max(1.8, logoSize * 0.03);
  ctx.stroke();
  ctx.restore();
}

function drawInsetMediaFrame(
  ctx: CanvasRenderingContext2D,
  insetEl: HTMLImageElement | HTMLVideoElement,
  marker: MarkerPoint,
  anchorCenterX: number,
  anchorCenterY: number,
  baseOffsetY: number,
  scaleFactor: number,
  baseWidth = 112,
  centered = false,
  seqBadge?: number
) {
  const inset = marker.insetMedia;
  if (!inset) return;
  const imw =
    insetEl instanceof HTMLVideoElement ? insetEl.videoWidth : insetEl.naturalWidth || insetEl.width;
  const imh =
    insetEl instanceof HTMLVideoElement ? insetEl.videoHeight : insetEl.naturalHeight || insetEl.height;
  const natAspect = imw > 0 && imh > 0 ? imw / imh : inset.aspect;
  const { width: logW, height: logH } = computeInsetBoxSize(natAspect, inset.scale, baseWidth);
  const drawW = logW * scaleFactor;
  const drawH = logH * scaleFactor;
  const ox = (Number.isFinite(inset.offsetX) ? (inset.offsetX as number) : 0) * scaleFactor;
  const oy = (Number.isFinite(inset.offsetY) ? (inset.offsetY as number) : 0) * scaleFactor;
  const cx = anchorCenterX + ox;
  const cy = anchorCenterY + (centered ? 0 : (baseOffsetY + logH / 2) * scaleFactor) + oy;
  const x = cx - drawW / 2;
  const y = cy - drawH / 2;
  const r = Math.max(6, Math.round(8 * scaleFactor));

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = Math.round(14 * Math.min(1.5, scaleFactor));
  ctx.shadowOffsetY = Math.round(4 * Math.min(1.5, scaleFactor));
  roundRect(ctx, x, y, drawW, drawH, r);
  ctx.fillStyle = 'rgba(9, 13, 20, 0.95)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, x, y, drawW, drawH, r);
  ctx.clip();
  if (imw > 0 && imh > 0) {
    const sc = Math.max(drawW / imw, drawH / imh);
    ctx.drawImage(
      insetEl,
      cx - (imw * sc) / 2,
      cy - (imh * sc) / 2,
      imw * sc,
      imh * sc
    );
  }
  ctx.restore();

  ctx.save();
  roundRect(ctx, x, y, drawW, drawH, r);
  ctx.lineWidth = Math.max(2, 2.2 * Math.min(1.6, scaleFactor));
  ctx.strokeStyle = marker.color;
  ctx.stroke();
  ctx.restore();

  if (typeof seqBadge === 'number' && seqBadge > 0) {
    const br = Math.max(8, 12 * Math.min(1.6, scaleFactor));
    const bx = x + drawW - br - 5 * scaleFactor;
    const by = y + br + 5 * scaleFactor;
    ctx.save();
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = marker.color;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, 2 * Math.min(1.5, scaleFactor));
    ctx.strokeStyle = '#0B0F17';
    ctx.stroke();
    ctx.font = `700 ${Math.max(9, Math.round(11.5 * Math.min(1.6, scaleFactor)))}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = '#0B0F17';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(seqBadge), bx, by + 0.5);
    ctx.restore();
  }
}

function drawDashedLineOnCanvas(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  line: DashedLineAnnotation,
  scaleFactor: number
) {
  if (pts.length < 2) return;
  const sw = Math.max(1.6, line.strokeWidth * scaleFactor);
  const dash = [
    Math.max(4, line.dashLength * scaleFactor),
    Math.max(3, line.gapLength * scaleFactor),
  ];
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.strokeStyle = 'rgba(9, 13, 20, 0.72)';
  ctx.lineWidth = sw + 2.6 * scaleFactor;
  ctx.stroke();
  ctx.strokeStyle = line.color;
  ctx.lineWidth = sw;
  ctx.stroke();
  ctx.setLineDash([]);

  if (line.arrowEnd) {
    const pPrev = pts[pts.length - 2];
    const pLast = pts[pts.length - 1];
    const angle = Math.atan2(pLast.y - pPrev.y, pLast.x - pPrev.x);
    const size = Math.max(9, 13 * Math.max(0.75, Math.min(1.8, line.strokeWidth / 3)) * scaleFactor);
    const backX = pLast.x - Math.cos(angle) * size;
    const backY = pLast.y - Math.sin(angle) * size;
    const px = -Math.sin(angle) * size * 0.58;
    const py = Math.cos(angle) * size * 0.58;
    ctx.beginPath();
    ctx.moveTo(pLast.x, pLast.y);
    ctx.lineTo(backX + px, backY + py);
    ctx.lineTo(backX - px, backY - py);
    ctx.closePath();
    ctx.fillStyle = line.color;
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, 1.8 * scaleFactor);
    ctx.strokeStyle = '#0B0F17';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function drawTextBoxOnCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tb: TextBoxAnnotation,
  scaleFactor: number,
  maxWidth: number
) {
  const raw = (tb.text || 'ข้อความ').trim() || 'ข้อความ';
  const fontSize = Math.max(11, Math.round(tb.fontSize * scaleFactor));
  ctx.save();
  ctx.font = `${tb.bold ? 700 : 500} ${fontSize}px "IBM Plex Sans Thai", system-ui, sans-serif`;
  const padX = Math.round(11 * scaleFactor);
  const padY = Math.round(6 * scaleFactor);
  const lineHeight = fontSize * 1.32;
  const paragraphs = raw.split('\n');
  const lines: string[] = [];
  const innerMax = Math.max(60, maxWidth - padX * 2);

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const ch of para) {
      const next = current + ch;
      if (ctx.measureText(next).width > innerMax && current.length > 0) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }
  const textW = lines.reduce((acc, l) => Math.max(acc, ctx.measureText(l).width), 0);
  const boxW = Math.min(maxWidth, textW + padX * 2);
  const boxH = lines.length * lineHeight + padY * 2;
  const bx = cx - boxW / 2;
  const by = cy - boxH / 2;
  const r = Math.max(5, Math.round(7 * scaleFactor));

  const bgFill =
    tb.bgColor && tb.bgColor !== 'transparent'
      ? hexToRgba(tb.bgColor, tb.bgOpacity ?? 0.78)
      : 'transparent';
  if (bgFill !== 'transparent') {
    roundRect(ctx, bx, by, boxW, boxH, r);
    ctx.fillStyle = bgFill;
    ctx.fill();
  }
  if (tb.border) {
    roundRect(ctx, bx, by, boxW, boxH, r);
    ctx.lineWidth = Math.max(1.4, 2 * scaleFactor);
    ctx.strokeStyle = tb.color;
    ctx.stroke();
  }

  ctx.fillStyle = tb.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = Math.round(4 * scaleFactor);
  lines.forEach((line, idx) => {
    const ty = by + padY + lineHeight * (idx + 0.5);
    ctx.fillText(line, cx, ty);
  });
  ctx.restore();
}

export function renderCompositionFrame({
  ctx,
  width,
  height,
  project,
  currentTime,
  mediaEl,
  logoEl,
  insetElements,
  forceSplitForExport = false,
}: RenderFrameOptions): void {
  const isSplit = forceSplitForExport || (project.stageLayout ?? 'split') === 'split';
  const isPortrait = height > width;
  const uiScale = isPortrait ? width / 720 : width / 1280;

  // Base background
  ctx.fillStyle = isSplit ? '#070A10' : '#090D14';
  ctx.fillRect(0, 0, width, height);

  const mediaTransform = project.mediaTransform ?? DEFAULT_MEDIA_TRANSFORM;
  const mediaAspect = (() => {
    if (!mediaEl) return 16 / 9;
    const mw =
      mediaEl instanceof HTMLVideoElement ? mediaEl.videoWidth : mediaEl.naturalWidth || mediaEl.width;
    const mh =
      mediaEl instanceof HTMLVideoElement ? mediaEl.videoHeight : mediaEl.naturalHeight || mediaEl.height;
    return mw > 0 && mh > 0 ? mw / mh : 16 / 9;
  })();

  // In split mode, lock directly onto each marker's zoom crop box with NO zoom-in animation
  const animZoomCam = computeZoomCameraState(
    project.markers,
    currentTime,
    project.duration,
    mediaTransform,
    mediaAspect,
    isSplit,
    isSplit
  );
  const rightViewRot = project.rightViewRotation ?? 0;

  // Ordered visible markers (respect each marker's own display window [appearTime, endTime])
  const ordered = sortMarkersByTime(project.markers).filter(
    (m) => m.appearTime <= project.duration
  );
  const visibleMarkers = ordered.filter((m) => isMarkerVisibleAt(m, currentTime, project.duration));
  const latestMarker = visibleMarkers.length > 0 ? visibleMarkers[visibleMarkers.length - 1] : null;
  const zoomCam =
    isSplit && !animZoomCam.active && project.splitViewBox
      ? buildLockedZoomCamera(
          latestMarker ?? ordered[0] ?? null,
          latestMarker ? ordered.findIndex((m) => m.id === latestMarker.id) + 1 : 0,
          mediaTransform,
          mediaAspect,
          project.duration,
          project.splitViewBox
        )
      : animZoomCam;

  const drawTimelineBar = () => {
    if (!project.showTimelineBar) return;
    const barY = height - Math.round((isPortrait ? 26 : 28) * uiScale);
    const sidePad = Math.round((isPortrait ? 22 : 36) * uiScale);
    const barX = sidePad;
    const barW = Math.max(120, width - Math.round((isPortrait ? 185 : 205) * uiScale));
    const barH = Math.max(4, Math.round(4 * uiScale));

    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, barX, barY, barW, barH, barH / 2);
    ctx.fill();

    const progress = Math.max(0, Math.min(1, currentTime / project.duration));
    ctx.fillStyle = '#F59E0B';
    roundRect(ctx, barX, barY, barW * progress, barH, barH / 2);
    ctx.fill();

    ordered.forEach((m) => {
      const mx = barX + (m.appearTime / project.duration) * barW;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(mx, barY + barH / 2, Math.max(4, 4.5 * uiScale), 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.font = `600 ${Math.round((isPortrait ? 12.5 : 13) * uiScale)}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'right';
    ctx.fillText(
      `${formatTimecode(currentTime)} / ${formatTimecode(project.duration)}`,
      width - sidePad,
      barY + Math.round(5.5 * uiScale)
    );
    ctx.textAlign = 'left';
  };

  if (isSplit) {
    const drawPointerTipSplit = (
      px: number,
      py: number,
      fromX: number,
      fromY: number,
      color: string,
      style: string,
      size: number
    ) => {
      const dx = px - fromX;
      const dy = py - fromY;
      const dist = Math.hypot(dx, dy);
      const angle = dist > 4 ? Math.atan2(dy, dx) : Math.PI * 0.75;

      ctx.save();
      if (style === 'arrow' || style === 'triangle') {
        const headLen = (style === 'arrow' ? 18 : 16) * size;
        const headWidth = (style === 'arrow' ? 12 : 11) * size;
        const baseCenterX = px - Math.cos(angle) * headLen;
        const baseCenterY = py - Math.sin(angle) * headLen;
        const perpX = -Math.sin(angle) * (headWidth / 2);
        const perpY = Math.cos(angle) * (headWidth / 2);

        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(baseCenterX + perpX, baseCenterY + perpY);
        if (style === 'arrow') {
          ctx.lineTo(px - Math.cos(angle) * (headLen * 0.76), py - Math.sin(angle) * (headLen * 0.76));
        }
        ctx.lineTo(baseCenterX - perpX, baseCenterY - perpY);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.lineWidth = Math.max(1, 1.8 * size);
        ctx.strokeStyle = '#0B0F17';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.fill();

        const tr = Math.max(6, 12.5 * size);
        ctx.save();
        ctx.setLineDash([Math.max(2, 3.8 * size), Math.max(1.8, 3 * size)]);
        ctx.beginPath();
        ctx.arc(px, py, tr, 0, Math.PI * 2);
        ctx.strokeStyle = '#0B0F17';
        ctx.lineWidth = Math.max(2, 3 * size);
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.2, 1.8 * size);
        ctx.stroke();
        ctx.restore();
      } else if (style === 'crosshair') {
        const r = Math.max(4, 9 * size);
        const arm = Math.max(6, 14 * size);
        ctx.strokeStyle = '#0B0F17';
        ctx.lineWidth = Math.max(2.2, 3.4 * size);
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.moveTo(px - arm, py);
        ctx.lineTo(px + arm, py);
        ctx.moveTo(px, py - arm);
        ctx.lineTo(px, py + arm);
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.2, 2 * size);
        ctx.stroke();
      } else if (style === 'pin') {
        const h = Math.max(10, 22 * size);
        const r = Math.max(3.5, 7.5 * size);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - r * 0.65, py - h * 0.58);
        ctx.arc(px, py - h + r, r, Math.PI * 0.85, Math.PI * 0.15, false);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.lineWidth = Math.max(1.2, 1.8 * size);
        ctx.strokeStyle = '#0B0F17';
        ctx.stroke();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px, py - h + r, r * 0.36, 0, Math.PI * 2);
        ctx.fillStyle = '#0B0F17';
        ctx.fill();
      } else {
        const r = Math.max(2.8, 6 * size);
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = Math.max(1, 1.8 * size);
        ctx.strokeStyle = '#0B0F17';
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawShaftSplit = (
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: string,
      startPad: number,
      endPad: number,
      size: number
    ) => {
      const dx = toX - fromX;
      const dy = toY - fromY;
      const dist = Math.hypot(dx, dy);
      if (dist < startPad + endPad + 3) return;
      const ux = dx / dist;
      const uy = dy / dist;
      const sx = fromX + ux * startPad;
      const sy = fromY + uy * startPad;
      const ex = toX - ux * endPad;
      const ey = toY - uy * endPad;

      ctx.save();
      ctx.strokeStyle = 'rgba(9, 13, 20, 0.78)';
      ctx.lineWidth = Math.max(2.2, 4.4 * Math.min(1.4, Math.max(0.55, size)));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.2, 2.4 * Math.min(1.4, Math.max(0.55, size)));
      ctx.stroke();
      ctx.restore();
    };

    // Title overlay is drawn directly on top of the top zoom image (below)
    const hasTitle = Boolean(project.showTitleOverlay !== false && (project.title || project.subtitle));

    const outerPadX = Math.round(12 * uiScale);
    const gap = Math.round((isPortrait ? 8 : 6) * uiScale);
    const headerH = Math.round((isPortrait ? 26 : 24) * uiScale);
    const leftHeaderH = Math.round((isPortrait ? 24 : forceSplitForExport ? 22 : 16) * uiScale);
    const topY = Math.round(10 * uiScale);
    const botPad = project.showTimelineBar ? Math.round((isPortrait ? 38 : 38) * uiScale) : Math.round(10 * uiScale);
    const availH = Math.max(200, height - topY - botPad);
    const fullW = width - outerPadX * 2;
    const totalH = Math.max(120, availH - gap);

    let leftCardH: number;
    if (isPortrait) {
      // Fit full-width 16:9 original reference image cleanly at the bottom (short-video layout)
      const idealBottomImgH = Math.round((fullW - 4 * uiScale) / (16 / 9));
      leftCardH = Math.min(
        Math.round(totalH * 0.4),
        Math.max(Math.round(180 * uiScale), idealBottomImgH + leftHeaderH + Math.round(6 * uiScale))
      );
    } else {
      // In landscape export, ensure the original reference image is always clearly visible (min 36%)
      const splitPct = forceSplitForExport
        ? Math.max(36, clampSplitPct(project.overviewSplitPct))
        : clampSplitPct(project.overviewSplitPct);
      leftCardH = Math.round((totalH * splitPct) / 100);
    }
    const rightCardH = totalH - leftCardH;
    // TOP = Zoom Measurement Panel (rightCard*), BOTTOM = Reference Overview Panel (leftCard*)
    const rightCardX = outerPadX;
    const rightCardY = topY;
    const rightCardW = fullW;
    const leftCardX = outerPadX;
    const leftCardY = topY + rightCardH + gap;
    const leftCardW = fullW;

    // Panel frames
    roundRect(ctx, leftCardX, leftCardY, leftCardW, leftCardH, Math.round(10 * uiScale));
    ctx.fillStyle = '#0A0E17';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, 1.5 * uiScale);
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
    ctx.stroke();

    roundRect(ctx, rightCardX, rightCardY, rightCardW, rightCardH, Math.round(10 * uiScale));
    ctx.fillStyle = '#0A0E17';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, 1.5 * uiScale);
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
    ctx.stroke();

    // Panel header bars
    ctx.save();
    roundRect(ctx, leftCardX, leftCardY, leftCardW, leftHeaderH, Math.round(10 * uiScale));
    ctx.fillStyle = '#0D121C';
    ctx.fill();
    ctx.fillRect(leftCardX, leftCardY + leftHeaderH - Math.round(8 * uiScale), leftCardW, Math.round(8 * uiScale));
    ctx.font = `600 ${Math.round((leftHeaderH >= 20 ? 12 : 10) * Math.max(1, uiScale * 0.9))}px "IBM Plex Sans Thai", system-ui, sans-serif`;
    ctx.fillStyle = '#E2E8F0';
    ctx.textBaseline = 'middle';
    ctx.fillText('ภาพต้นแบบ', leftCardX + Math.round(12 * uiScale), leftCardY + leftHeaderH / 2 + 0.5);
    if (zoomCam.active && zoomCam.scale > 1.0005) {
      ctx.font = `700 ${Math.round(11 * uiScale)}px "IBM Plex Mono", monospace`;
      ctx.fillStyle = zoomCam.activeColor ?? '#22D3EE';
      ctx.textAlign = 'right';
      ctx.fillText(`${zoomCam.scale.toFixed(1)}×`, leftCardX + leftCardW - Math.round(12 * uiScale), leftCardY + leftHeaderH / 2 + 0.5);
      ctx.textAlign = 'left';
    }

    roundRect(ctx, rightCardX, rightCardY, rightCardW, headerH, Math.round(10 * uiScale));
    ctx.fillStyle = '#0D121C';
    ctx.fill();
    ctx.fillRect(rightCardX, rightCardY + headerH - Math.round(8 * uiScale), rightCardW, Math.round(8 * uiScale));
    ctx.font = `600 ${Math.round(12.5 * uiScale)}px "IBM Plex Sans Thai", system-ui, sans-serif`;
    ctx.fillStyle = '#CFFAFE';
    ctx.fillText('ภาพซูมการวัด', rightCardX + Math.round(12 * uiScale), rightCardY + headerH / 2 + 0.5);
    if (zoomCam.active && zoomCam.scale > 1.0005) {
      const badge = `ZOOM ${zoomCam.scale.toFixed(1)}×`;
      const accent = zoomCam.activeColor ?? '#22D3EE';
      ctx.font = `700 ${Math.round(11 * uiScale)}px "IBM Plex Mono", monospace`;
      const tw = ctx.measureText(badge).width;
      const bw = tw + Math.round(16 * uiScale);
      const bh = Math.round(18 * uiScale);
      const bx = rightCardX + rightCardW - bw - Math.round(10 * uiScale);
      const by = rightCardY + (headerH - bh) / 2;
      roundRect(ctx, bx, by, bw, bh, Math.round(5 * uiScale));
      ctx.fillStyle = 'rgba(9, 13, 20, 0.9)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, 1.2 * uiScale);
      ctx.strokeStyle = accent;
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.textAlign = 'center';
      ctx.fillText(badge, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    const leftInnerPad = 2;
    const leftRect = fitRect16x9(
      leftCardX + leftInnerPad,
      leftCardY + leftHeaderH + leftInnerPad,
      Math.max(60, leftCardW - leftInnerPad * 2),
      Math.max(24, leftCardH - leftHeaderH - leftInnerPad * 2)
    );
    const rightClipRect = {
      x: rightCardX + 4,
      y: rightCardY + headerH + 3,
      w: rightCardW - 8,
      h: Math.max(40, rightCardH - headerH - 6),
    };
    const rightRect = fitRect16x9(
      rightClipRect.x,
      rightClipRect.y,
      rightClipRect.w,
      rightClipRect.h
    );

    // Draw LEFT Overview media + synced zoom box + numbered pins
    ctx.save();
    roundRect(ctx, leftRect.x, leftRect.y, leftRect.w, leftRect.h, 6);
    ctx.fillStyle = '#090D14';
    ctx.fill();
    ctx.clip();

    if (mediaEl) {
      try {
        ctx.save();
        ctx.translate(leftRect.x, leftRect.y);
        drawTransformedMedia(ctx, mediaEl, leftRect.w, leftRect.h, mediaTransform);
        ctx.restore();
      } catch {
        // Ignore transient video frame errors while seeking
      }
    }

    if (zoomCam.active && zoomCam.scale > 1.0005) {
      const boxW = (zoomCam.winW / 100) * leftRect.w;
      const boxH = (zoomCam.winW / 100) * leftRect.h;
      const boxX = leftRect.x + (zoomCam.winX / 100) * leftRect.w - boxW / 2;
      const boxY = leftRect.y + (zoomCam.winY / 100) * leftRect.h - boxH / 2;
      const accent = zoomCam.activeColor ?? '#22D3EE';

      // Dim outside region using evenodd fill
      ctx.save();
      ctx.fillStyle = 'rgba(5, 8, 14, 0.44)';
      ctx.beginPath();
      ctx.rect(leftRect.x, leftRect.y, leftRect.w, leftRect.h);
      ctx.rect(boxX, boxY, boxW, boxH);
      ctx.fill('evenodd');

      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(boxX, boxY, boxW, boxH);
      ctx.restore();
    }

    // Numbered pins on BOTTOM overview (appear FIRST at appearTime with pulsing lead-in ring!)
    visibleMarkers.forEach((m) => {
      const seqNum = ordered.findIndex((item) => item.id === m.id) + 1;
      const eff = getEffectiveMarkerCoords(m, mediaTransform, mediaAspect);
      const px = leftRect.x + (eff.x / 100) * leftRect.w;
      const py = leftRect.y + (eff.y / 100) * leftRect.h;
      const endTime = getMarkerEndTime(m, project.duration);
      const leadIn = getMarkerLeadInSec(m, project.duration);
      const age = Math.max(0, currentTime - m.appearTime);
      const remaining = Math.max(0, endTime - currentTime);
      const fadeIn = Math.min(1, age / 0.16);
      const fadeOut = remaining < 0.25 ? Math.max(0, remaining / 0.25) : 1;
      const eased = (1 - Math.pow(1 - fadeIn, 3)) * fadeOut;
      const isAct = latestMarker?.id === m.id;
      const isLeadIn = age < leadIn + 0.3;
      const basePinR = leftRect.h >= 340 ? 22 : leftRect.h >= 240 ? 17 : leftRect.h >= 160 ? 13 : 9;
      const r = isAct || isLeadIn ? basePinR + Math.round(3 * uiScale) : basePinR;

      ctx.save();
      ctx.globalAlpha = eased;
      // Expanding attention ring while highlighting the target spot on the original image first
      if (isLeadIn) {
        const ringDur = Math.max(0.25, leadIn + 0.3);
        const rp = (age % ringDur) / ringDur;
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, r + (4 + rp * 26) * uiScale, 0, Math.PI * 2);
        ctx.strokeStyle = m.color;
        ctx.globalAlpha = (1 - rp) * 0.9;
        ctx.lineWidth = Math.max(2.5, 4 * uiScale);
        ctx.stroke();
        ctx.restore();
      }
      if (isAct || isLeadIn) {
        ctx.beginPath();
        ctx.arc(px, py, r + Math.round(3 * uiScale), 0, Math.PI * 2);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(2, 2.5 * uiScale);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.lineWidth = Math.max(2, 2.4 * uiScale);
      ctx.strokeStyle = '#0B0F17';
      ctx.stroke();

      ctx.font = `700 ${Math.round(r * 1.02)}px "IBM Plex Mono", monospace`;
      ctx.fillStyle = '#0B0F17';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(seqNum), px, py + 0.5);
      ctx.restore();
    });
    if (project.showLogo !== false && logoEl) {
      const logoSize = Math.max(24, Math.min(Math.round(76 * uiScale), Math.round(leftRect.h * (isPortrait ? 0.22 : 0.26))));
      drawLogoBadge(ctx, logoEl, leftRect.x, leftRect.y, leftRect.w, leftRect.h, logoSize, Math.round(8 * uiScale), Math.round(8 * uiScale));
    }
    ctx.restore();

    // Draw TOP Zoomed media + markers clipped to the FULL expanded top viewport
    ctx.save();
    roundRect(ctx, rightClipRect.x, rightClipRect.y, rightClipRect.w, rightClipRect.h, 6);
    ctx.fillStyle = '#090D14';
    ctx.fill();
    ctx.clip();

    if (mediaEl) {
      try {
        ctx.save();
        ctx.translate(rightRect.x + rightRect.w / 2, rightRect.y + rightRect.h / 2);
        if (Math.abs(rightViewRot) > 0.01) {
          ctx.rotate((rightViewRot * Math.PI) / 180);
        }
        ctx.translate(-rightRect.w / 2, -rightRect.h / 2);
        if (zoomCam.active && zoomCam.scale > 1.0005) {
          ctx.translate(
            (zoomCam.translateXPct / 100) * rightRect.w,
            (zoomCam.translateYPct / 100) * rightRect.h
          );
          ctx.scale(zoomCam.scale, zoomCam.scale);
        }
        drawTransformedMedia(ctx, mediaEl, rightRect.w, rightRect.h, mediaTransform, false);
        ctx.restore();
      } catch {
        // Ignore transient video frame errors while seeking
      }
    }

    // Top panel markers appear AFTER the brief lead-in highlight on the bottom original image.
    // Size measurement circles proportionally to the top viewport so they match the bold editor look!
    const topVisibleMarkers = visibleMarkers.filter((m) =>
      isMarkerTopVisibleAt(m, currentTime, project.duration)
    );
    const targetCircleR = isPortrait ? rightClipRect.w * 0.095 : rightClipRect.h * 0.15;
    const rScale = forceSplitForExport
      ? targetCircleR / (44 * 0.9)
      : Math.max(0.55, Math.min(1.0, rightRect.h / 520));
    topVisibleMarkers.forEach((marker: MarkerPoint) => {
      const seqNum = ordered.findIndex((item) => item.id === marker.id) + 1;
      const isLatest = latestMarker?.id === marker.id;
      const endTime = getMarkerEndTime(marker, project.duration);
      const leadIn = getMarkerLeadInSec(marker, project.duration);
      const age = Math.max(0, currentTime - (marker.appearTime + leadIn));
      const remaining = Math.max(0, endTime - currentTime);
      const fadeIn = Math.min(1, age / 0.2);
      const fadeOut = remaining < 0.25 ? Math.max(0, remaining / 0.25) : 1;
      const eased = (1 - Math.pow(1 - fadeIn, 3)) * fadeOut;

      const eff = getEffectiveMarkerCoords(marker, mediaTransform, mediaAspect);
      const projTipBase = projectPointToCamera(eff.x, eff.y, zoomCam);
      const projTip = rotateViewportPoint(projTipBase.x, projTipBase.y, rightViewRot, 16 / 9);
      const projLabelBase = projectPointToCamera(eff.labelX, eff.labelY, zoomCam);
      const projLabelRot = rotateViewportPoint(projLabelBase.x, projLabelBase.y, rightViewRot, 16 / 9);
      const projLabel = clampReadoutToViewport(
        projLabelRot.x,
        projLabelRot.y,
        zoomCam,
        project.calloutStyle
      );
      const px = rightRect.x + (projTip.x / 100) * rightRect.w;
      const py = rightRect.y + (projTip.y / 100) * rightRect.h;
      const lx = rightRect.x + (projLabel.x / 100) * rightRect.w;
      const ly = rightRect.y + (projLabel.y / 100) * rightRect.h;

      const pointerStyle = marker.markerStyle ?? 'arrow';
      const mSize = Math.max(0.35, Math.min(2.0, marker.markerSize ?? 0.85)) * (forceSplitForExport ? Math.min(2.2, rScale * 0.9) : rScale);
      const cScale = Math.max(0.45, Math.min(1.5, marker.calloutScale ?? 0.9)) * rScale;

      if (age < 0.72) {
        const rp = age / 0.72;
        ctx.save();
        ctx.strokeStyle = marker.color;
        ctx.globalAlpha = (1 - rp) * 0.8;
        ctx.lineWidth = Math.max(1.6, 2.8 * Math.min(1.3, mSize));
        ctx.beginPath();
        ctx.arc(px, py, (7 + rp * 24) * Math.max(0.75, mSize), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const endPad =
        pointerStyle === 'arrow'
          ? 13 * mSize
          : pointerStyle === 'triangle'
            ? 14 * mSize
            : pointerStyle === 'crosshair'
              ? 9 * mSize
              : 6 * mSize;

      const insetEl = insetElements?.[marker.id] ?? null;
      if (marker.insetMedia && insetEl) {
        const imw =
          insetEl instanceof HTMLVideoElement
            ? insetEl.videoWidth
            : insetEl.naturalWidth || insetEl.width;
        const imh =
          insetEl instanceof HTMLVideoElement
            ? insetEl.videoHeight
            : insetEl.naturalHeight || insetEl.height;
        const natAspect = imw > 0 && imh > 0 ? imw / imh : marker.insetMedia.aspect;
        const { width: logW, height: logH } = computeInsetBoxSize(natAspect, marker.insetMedia.scale, 112);
        const halfW = (logW * cScale) / 2;
        const halfH = (logH * cScale) / 2;
        const ox = (Number.isFinite(marker.insetMedia.offsetX) ? (marker.insetMedia.offsetX as number) : 0) * cScale;
        const oy = (Number.isFinite(marker.insetMedia.offsetY) ? (marker.insetMedia.offsetY as number) : 0) * cScale;
        const safeCx = Math.max(
          rightClipRect.x + halfW + 8,
          Math.min(rightClipRect.x + rightClipRect.w - halfW - 8, lx + ox)
        );
        const safeCy = Math.max(
          rightClipRect.y + halfH + 8,
          Math.min(rightClipRect.y + rightClipRect.h - halfH - 8, ly + oy)
        );
        const edge = getRectEdgePoint(safeCx, safeCy, halfW, halfH, px, py);
        ctx.save();
        ctx.globalAlpha = eased;
        drawShaftSplit(edge.x, edge.y, px, py, marker.color, 0, endPad, mSize);
        drawPointerTipSplit(px, py, edge.x, edge.y, marker.color, pointerStyle, mSize);
        drawInsetMediaFrame(ctx, insetEl, marker, safeCx - ox, safeCy - oy, 0, cScale, 112, true, seqNum);
        ctx.restore();
      } else if (project.calloutStyle === 'circle') {
        const baseR = (isLatest ? 43 : 38) * cScale;
        const r = baseR * (0.78 + 0.22 * (1 - Math.pow(1 - fadeIn, 3)));
        const safeLx = Math.max(rightClipRect.x + r + 8, Math.min(rightClipRect.x + rightClipRect.w - r - 8, lx));
        const safeLy = Math.max(rightClipRect.y + r + 8, Math.min(rightClipRect.y + rightClipRect.h - r - 8, ly));

        ctx.save();
        ctx.globalAlpha = eased;
        drawShaftSplit(safeLx, safeLy, px, py, marker.color, r + 1, endPad, mSize);
        drawPointerTipSplit(px, py, safeLx, safeLy, marker.color, pointerStyle, mSize);

        ctx.beginPath();
        ctx.arc(safeLx, safeLy, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(9, 13, 20, 0.94)';
        ctx.fill();
        ctx.lineWidth = Math.max(2.2, (isLatest ? 4.2 : 3.2) * cScale);
        ctx.strokeStyle = marker.color;
        ctx.stroke();

        const valText = (marker.value || '0').slice(0, 7);
        const baseFont = valText.length >= 6 ? 17 : valText.length >= 5 ? 20 : 24;
        ctx.font = `700 ${Math.max(12, Math.round(baseFont * cScale))}px "IBM Plex Mono", monospace`;
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(valText, safeLx, safeLy - 5 * cScale);

        ctx.font = `700 ${Math.max(9, Math.round(12 * cScale))}px "IBM Plex Mono", monospace`;
        ctx.fillStyle = marker.color;
        ctx.fillText(marker.unit.slice(0, 7), safeLx, safeLy + 14 * cScale);

        const br = Math.max(8, 12.5 * cScale);
        const bx = safeLx + r * 0.72;
        const by = safeLy - r * 0.72;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = marker.color;
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, 2.2 * cScale);
        ctx.strokeStyle = '#0B0F17';
        ctx.stroke();

        ctx.font = `700 ${Math.max(9, Math.round(12 * cScale))}px "IBM Plex Mono", monospace`;
        ctx.fillStyle = '#0B0F17';
        ctx.fillText(String(seqNum), bx, by + 0.5);

        const insetEl = insetElements?.[marker.id] ?? null;
        if (insetEl && marker.insetMedia) {
          drawInsetMediaFrame(ctx, insetEl, marker, safeLx, safeLy, (isLatest ? 37 : 33) + 8, cScale);
        }
        ctx.restore();
      } else {
        const hasWave = marker.waveform !== 'none';
        const cardW = 236;
        const cardH = 84 + (hasWave ? 30 : 0) + (marker.note ? 18 : 0);
        const cx = Math.max(
          rightClipRect.x + 8,
          Math.min(rightClipRect.x + rightClipRect.w - cardW * cScale - 8, lx - (cardW * cScale) / 2)
        );
        const cy = Math.max(
          rightClipRect.y + 8,
          Math.min(rightClipRect.y + rightClipRect.h - cardH * cScale - 8, ly - (cardH * cScale) / 2)
        );

        ctx.save();
        ctx.globalAlpha = eased;
        const anchorX = Math.max(cx, Math.min(cx + cardW * cScale, px));
        const anchorY = Math.max(cy, Math.min(cy + cardH * cScale, py));
        drawShaftSplit(anchorX, anchorY, px, py, marker.color, 0, endPad, mSize);
        drawPointerTipSplit(px, py, anchorX, anchorY, marker.color, pointerStyle, mSize);

        ctx.translate(cx, cy);
        ctx.scale(cScale, cScale);
        roundRect(ctx, 0, 0, cardW, cardH, 10);
        ctx.fillStyle = 'rgba(11, 15, 23, 0.94)';
        ctx.fill();
        ctx.lineWidth = isLatest ? 2.6 : 1.8;
        ctx.strokeStyle = isLatest ? marker.color : 'rgba(148, 163, 184, 0.45)';
        ctx.stroke();

        ctx.font = '600 14px "IBM Plex Sans Thai", system-ui, sans-serif';
        ctx.fillStyle = '#CBD5E1';
        ctx.fillText(`จุดที่ ${seqNum} · ${marker.label.slice(0, 22)}`, 14, 24);
        ctx.font = '700 30px "IBM Plex Mono", monospace';
        ctx.fillStyle = '#FFFFFF';
        const valText = marker.value || '0.0';
        ctx.fillText(valText, 14, 58);
        const vw = ctx.measureText(valText).width;
        ctx.font = '700 14px "IBM Plex Mono", monospace';
        ctx.fillStyle = marker.color;
        ctx.fillText(marker.unit, 14 + vw + 8, 56);

        let ny = 68;
        if (marker.note) {
          ctx.font = '400 12px "IBM Plex Sans Thai", system-ui, sans-serif';
          ctx.fillStyle = '#94A3B8';
          ctx.fillText(marker.note.slice(0, 30), 14, ny + 10);
          ny += 18;
        }
        if (hasWave) {
          roundRect(ctx, 12, ny + 2, cardW - 24, 24, 5);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.fill();
          drawWaveformPath(ctx, marker.waveform, 18, ny + 4, cardW - 36, 20, marker.color, currentTime);
        }
        ctx.restore();
        const insetEl = insetElements?.[marker.id] ?? null;
        if (insetEl && marker.insetMedia) {
          ctx.save();
          ctx.globalAlpha = eased;
          drawInsetMediaFrame(
            ctx,
            insetEl,
            marker,
            cx + (cardW * cScale) / 2,
            cy + (cardH * cScale) / 2,
            cardH / 2 + 8,
            cScale
          );
          ctx.restore();
        }
      }
    });

    // User-drawn Dashed Lines (split mode, multi-point & media-locked)
    (project.dashedLines ?? []).forEach((line) => {
      if (!isAnnotationVisibleAt(line.appearTime, line.displayDuration, currentTime, project.duration)) {
        return;
      }
      const effPts = getEffectiveDashedLinePoints(line, mediaTransform, mediaAspect);
      const canvasPts = effPts.map((pt) => {
        const pb = projectPointToCamera(pt.x, pt.y, zoomCam);
        const p = rotateViewportPoint(pb.x, pb.y, rightViewRot, 16 / 9);
        return {
          x: rightRect.x + (p.x / 100) * rightRect.w,
          y: rightRect.y + (p.y / 100) * rightRect.h,
        };
      });
      drawDashedLineOnCanvas(ctx, canvasPts, line, Math.max(0.85, rightRect.w / 640));
    });

    // User Text Boxes (split mode)
    (project.textBoxes ?? []).forEach((tb) => {
      if (!isAnnotationVisibleAt(tb.appearTime, tb.displayDuration, currentTime, project.duration)) {
        return;
      }
      const pb = projectPointToCamera(tb.x, tb.y, zoomCam);
      const p = rotateViewportPoint(pb.x, pb.y, rightViewRot, 16 / 9);
      drawTextBoxOnCanvas(
        ctx,
        rightRect.x + (p.x / 100) * rightRect.w,
        rightRect.y + (p.y / 100) * rightRect.h,
        tb,
        Math.max(0.75, rightRect.w / 760),
        rightClipRect.w * 0.78
      );
    });

    // Subtle corner brackets while zoomed in
    if (zoomCam.active && zoomCam.amount > 0.12) {
      const inset = 12;
      const arm = 18;
      const accent = zoomCam.activeColor ?? '#22D3EE';
      ctx.save();
      ctx.globalAlpha = Math.min(0.88, zoomCam.amount);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rightClipRect.x + inset, rightClipRect.y + inset + arm);
      ctx.lineTo(rightClipRect.x + inset, rightClipRect.y + inset);
      ctx.lineTo(rightClipRect.x + inset + arm, rightClipRect.y + inset);
      ctx.moveTo(rightClipRect.x + rightClipRect.w - inset - arm, rightClipRect.y + inset);
      ctx.lineTo(rightClipRect.x + rightClipRect.w - inset, rightClipRect.y + inset);
      ctx.lineTo(rightClipRect.x + rightClipRect.w - inset, rightClipRect.y + inset + arm);
      ctx.moveTo(rightClipRect.x + inset, rightClipRect.y + rightClipRect.h - inset - arm);
      ctx.lineTo(rightClipRect.x + inset, rightClipRect.y + rightClipRect.h - inset);
      ctx.lineTo(rightClipRect.x + inset + arm, rightClipRect.y + rightClipRect.h - inset);
      ctx.moveTo(rightClipRect.x + rightClipRect.w - inset - arm, rightClipRect.y + rightClipRect.h - inset);
      ctx.lineTo(rightClipRect.x + rightClipRect.w - inset, rightClipRect.y + rightClipRect.h - inset);
      ctx.lineTo(rightClipRect.x + rightClipRect.w - inset, rightClipRect.y + rightClipRect.h - inset - arm);
      ctx.stroke();
      ctx.restore();
    }

    // Lesson title overlay drawn directly on top of the TOP zoom image
    if (hasTitle) {
      const scrimH = Math.round((project.subtitle ? 84 : 62) * uiScale);
      const topScrim = ctx.createLinearGradient(
        0,
        rightClipRect.y,
        0,
        rightClipRect.y + scrimH
      );
      topScrim.addColorStop(0, 'rgba(5, 8, 14, 0.78)');
      topScrim.addColorStop(1, 'rgba(5, 8, 14, 0)');
      ctx.fillStyle = topScrim;
      ctx.fillRect(rightClipRect.x, rightClipRect.y, rightClipRect.w, scrimH);

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = Math.round(6 * uiScale);
      ctx.shadowOffsetY = Math.round(1 * uiScale);
      ctx.font = `700 ${Math.round(22 * uiScale)}px "IBM Plex Sans Thai", system-ui, sans-serif`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'top';
      ctx.fillText(
        project.title || '',
        rightClipRect.x + Math.round(16 * uiScale),
        rightClipRect.y + Math.round(12 * uiScale),
        Math.max(120, rightClipRect.w - Math.round(60 * uiScale))
      );
      if (project.subtitle) {
        ctx.font = `400 ${Math.round(13.5 * uiScale)}px "IBM Plex Sans Thai", system-ui, sans-serif`;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.94)';
        ctx.fillText(
          project.subtitle,
          rightClipRect.x + Math.round(16 * uiScale),
          rightClipRect.y + Math.round(42 * uiScale),
          Math.max(120, rightClipRect.w - Math.round(60 * uiScale))
        );
      }
      ctx.restore();
    }

    ctx.restore();

    drawTimelineBar();
    return;
  }

  // Keep unused type reference safe
  const _cam: ZoomCameraState = zoomCam;
  void _cam;

  // Draw base image or video with exact fit/scale/rotation/pan + active zoom camera transform
  if (mediaEl) {
    try {
      ctx.save();
      if (zoomCam.active && zoomCam.scale > 1.0005) {
        ctx.beginPath();
        ctx.rect(0, 0, width, height);
        ctx.clip();
        ctx.translate(
          (zoomCam.translateXPct / 100) * width,
          (zoomCam.translateYPct / 100) * height
        );
        ctx.scale(zoomCam.scale, zoomCam.scale);
      }
      drawTransformedMedia(ctx, mediaEl, width, height, mediaTransform);
      ctx.restore();
    } catch {
      // Ignore transient video frame errors while seeking
    }
  }

  // Subtle edge vignette scrim for legibility
  const topGrad = ctx.createLinearGradient(0, 0, 0, height * 0.22);
  topGrad.addColorStop(0, 'rgba(7, 10, 16, 0.74)');
  topGrad.addColorStop(1, 'rgba(7, 10, 16, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, height * 0.22);

  const botGrad = ctx.createLinearGradient(0, height * 0.78, 0, height);
  botGrad.addColorStop(0, 'rgba(7, 10, 16, 0)');
  botGrad.addColorStop(1, 'rgba(7, 10, 16, 0.8)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height * 0.78, width, height * 0.22);

  // Title overlay
  if (project.showTitleOverlay && (project.title || project.subtitle)) {
    ctx.save();
    ctx.font = '600 28px "IBM Plex Sans Thai", system-ui, sans-serif';
    ctx.fillStyle = '#F8FAFC';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 10;
    ctx.fillText(project.title, 36, 52);

    if (project.subtitle) {
      ctx.font = '400 16px "IBM Plex Sans Thai", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
      ctx.fillText(project.subtitle, 36, 78);
    }
    ctx.restore();
  }

  // Ordered visible markers computed above

  const drawPointerTip = (
    px: number,
    py: number,
    fromX: number,
    fromY: number,
    color: string,
    style: string,
    size: number
  ) => {
    const dx = px - fromX;
    const dy = py - fromY;
    const dist = Math.hypot(dx, dy);
    const angle = dist > 4 ? Math.atan2(dy, dx) : Math.PI * 0.75; // default down-left

    ctx.save();
    if (style === 'arrow' || style === 'triangle') {
      const headLen = (style === 'arrow' ? 18 : 16) * size;
      const headWidth = (style === 'arrow' ? 12 : 11) * size;
      const tipX = px;
      const tipY = py;
      const baseCenterX = tipX - Math.cos(angle) * headLen;
      const baseCenterY = tipY - Math.sin(angle) * headLen;
      const perpX = -Math.sin(angle) * (headWidth / 2);
      const perpY = Math.cos(angle) * (headWidth / 2);

      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(baseCenterX + perpX, baseCenterY + perpY);
      if (style === 'arrow') {
        const notchX = tipX - Math.cos(angle) * (headLen * 0.76);
        const notchY = tipY - Math.sin(angle) * (headLen * 0.76);
        ctx.lineTo(notchX, notchY);
      }
      ctx.lineTo(baseCenterX - perpX, baseCenterY - perpY);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.lineWidth = Math.max(1.2, 2 * size);
      ctx.strokeStyle = '#0B0F17';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.fill();

      // Hollow dashed target ring ("วงกลมไข่ปลา") so the spot underneath stays crystal clear
      const tr = Math.max(7, 13 * size);
      ctx.save();
      ctx.setLineDash([Math.max(2.5, 4 * size), Math.max(2, 3.2 * size)]);
      ctx.beginPath();
      ctx.arc(px, py, tr, 0, Math.PI * 2);
      ctx.strokeStyle = '#0B0F17';
      ctx.lineWidth = Math.max(2.4, 3.2 * size);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.3, 1.8 * size);
      ctx.stroke();
      ctx.restore();
    } else if (style === 'crosshair') {
      const r = Math.max(4, 9 * size);
      const arm = Math.max(6, 14 * size);
      ctx.strokeStyle = '#0B0F17';
      ctx.lineWidth = Math.max(2.6, 3.6 * size);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.moveTo(px - arm, py);
      ctx.lineTo(px + arm, py);
      ctx.moveTo(px, py - arm);
      ctx.lineTo(px, py + arm);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.3, 2 * size);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.moveTo(px - arm, py);
      ctx.lineTo(px + arm, py);
      ctx.moveTo(px, py - arm);
      ctx.lineTo(px, py + arm);
      ctx.stroke();
    } else if (style === 'pin') {
      const h = Math.max(12, 24 * size);
      const r = Math.max(4, 8 * size);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - r * 0.65, py - h * 0.58);
      ctx.arc(px, py - h + r, r, Math.PI * 0.85, Math.PI * 0.15, false);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.lineWidth = Math.max(1.2, 2 * size);
      ctx.strokeStyle = '#0B0F17';
      ctx.stroke();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py - h + r, r * 0.36, 0, Math.PI * 2);
      ctx.fillStyle = '#0B0F17';
      ctx.fill();
    } else {
      // Minimal dot
      const r = Math.max(3, 6.5 * size);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, 2 * size);
      ctx.strokeStyle = '#0B0F17';
      ctx.stroke();
    }
    ctx.restore();
  };

  const drawConnectorShaft = (
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    color: string,
    startPad: number,
    endPad: number,
    size: number
  ) => {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dist = Math.hypot(dx, dy);
    if (dist < startPad + endPad + 4) return;

    const ux = dx / dist;
    const uy = dy / dist;
    const sx = fromX + ux * startPad;
    const sy = fromY + uy * startPad;
    const ex = toX - ux * endPad;
    const ey = toY - uy * endPad;

    ctx.save();
    ctx.strokeStyle = 'rgba(9, 13, 20, 0.78)';
    ctx.lineWidth = Math.max(2.6, 4.8 * Math.min(1.4, Math.max(0.55, size)));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.4, 2.6 * Math.min(1.4, Math.max(0.55, size)));
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.restore();
  };

  visibleMarkers.forEach((marker: MarkerPoint) => {
    const seqNum = ordered.findIndex((item) => item.id === marker.id) + 1;
    const isLatest = latestMarker?.id === marker.id;
    const endTime = getMarkerEndTime(marker, project.duration);
    const age = Math.max(0, currentTime - marker.appearTime);
    const remaining = Math.max(0, endTime - currentTime);

    const fadeIn = Math.min(1, age / 0.22);
    const fadeOut = remaining < 0.25 ? Math.max(0, remaining / 0.25) : 1;
    const eased = (1 - Math.pow(1 - fadeIn, 3)) * fadeOut;

    const eff = getEffectiveMarkerCoords(marker, mediaTransform, mediaAspect);
    const projTip = projectPointToCamera(eff.x, eff.y, zoomCam);
    const projLabelRaw = projectPointToCamera(eff.labelX, eff.labelY, zoomCam);
    const projLabel = clampReadoutToViewport(
      projLabelRaw.x,
      projLabelRaw.y,
      zoomCam,
      project.calloutStyle
    );
    const px = (projTip.x / 100) * width;
    const py = (projTip.y / 100) * height;
    const lx = (projLabel.x / 100) * width;
    const ly = (projLabel.y / 100) * height;

    const pointerStyle = marker.markerStyle ?? 'arrow';
    const mSize = Math.max(0.35, Math.min(2.0, marker.markerSize ?? 0.85));
    const cScale = Math.max(0.45, Math.min(1.5, marker.calloutScale ?? 0.9));

    // Subtle ping ring at target tip on appear
    if (age < 0.72) {
      const rp = age / 0.72;
      ctx.save();
      ctx.strokeStyle = marker.color;
      ctx.globalAlpha = (1 - rp) * 0.8;
      ctx.lineWidth = Math.max(1.5, 2.8 * Math.min(1.2, mSize));
      ctx.beginPath();
      ctx.arc(px, py, (6 + rp * 22) * Math.max(0.65, mSize), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const endPad =
      pointerStyle === 'arrow'
        ? 13 * mSize
        : pointerStyle === 'triangle'
          ? 14 * mSize
          : pointerStyle === 'crosshair'
            ? 9 * mSize
            : pointerStyle === 'pin'
              ? 6 * mSize
              : 6 * mSize;

    const singleInsetEl = insetElements?.[marker.id] ?? null;
    if (marker.insetMedia && singleInsetEl) {
      const imw =
        singleInsetEl instanceof HTMLVideoElement
          ? singleInsetEl.videoWidth
          : singleInsetEl.naturalWidth || singleInsetEl.width;
      const imh =
        singleInsetEl instanceof HTMLVideoElement
          ? singleInsetEl.videoHeight
          : singleInsetEl.naturalHeight || singleInsetEl.height;
      const natAspect = imw > 0 && imh > 0 ? imw / imh : marker.insetMedia.aspect;
      const { width: logW, height: logH } = computeInsetBoxSize(natAspect, marker.insetMedia.scale, 112);
      const halfW = (logW * cScale) / 2;
      const halfH = (logH * cScale) / 2;
      const ox = (Number.isFinite(marker.insetMedia.offsetX) ? (marker.insetMedia.offsetX as number) : 0) * cScale;
      const oy = (Number.isFinite(marker.insetMedia.offsetY) ? (marker.insetMedia.offsetY as number) : 0) * cScale;
      const safeCx = Math.max(halfW + 12, Math.min(width - halfW - 12, lx + ox));
      const safeCy = Math.max(halfH + 12, Math.min(height - halfH - 12, ly + oy));
      const edge = getRectEdgePoint(safeCx, safeCy, halfW, halfH, px, py);
      ctx.save();
      ctx.globalAlpha = eased;
      drawConnectorShaft(edge.x, edge.y, px, py, marker.color, 0, endPad, mSize);
      drawPointerTip(px, py, edge.x, edge.y, marker.color, pointerStyle, mSize);
      drawInsetMediaFrame(ctx, singleInsetEl, marker, safeCx - ox, safeCy - oy, 0, cScale, 112, true, seqNum);
      ctx.restore();
      return;
    }

    // Compact circle readout (default)
    if (project.calloutStyle === 'circle') {
      const baseR = (isLatest ? 40 : 35) * cScale;
      const r = baseR * (0.78 + 0.22 * (1 - Math.pow(1 - fadeIn, 3)));

      ctx.save();
      ctx.globalAlpha = eased;

      // Connector shaft + precision pointer tip ending right on (px, py)
      drawConnectorShaft(lx, ly, px, py, marker.color, r + 1, endPad, mSize);
      drawPointerTip(px, py, lx, ly, marker.color, pointerStyle, mSize);

      // Free-floating measurement circle at (lx, ly)
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(9, 13, 20, 0.92)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.8, (isLatest ? 3.8 : 2.8) * cScale);
      ctx.strokeStyle = marker.color;
      ctx.stroke();

      const valText = (marker.value || '0').slice(0, 7);
      const baseFont = valText.length >= 6 ? 15 : valText.length >= 5 ? 18 : 21;
      const fontSize = Math.max(9, Math.round(baseFont * cScale));
      ctx.font = `700 ${fontSize}px "IBM Plex Mono", monospace`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(valText, lx, ly - 4 * cScale);

      const unitFont = Math.max(7, Math.round(10 * cScale));
      ctx.font = `600 ${unitFont}px "IBM Plex Mono", monospace`;
      ctx.fillStyle = marker.color;
      ctx.fillText(marker.unit.slice(0, 6), lx, ly + 12 * cScale);

      // Sequence number badge on circle rim
      const br = Math.max(6.5, 11 * cScale);
      const bx = lx + r * 0.72;
      const by = ly - r * 0.72;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = marker.color;
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, 2 * cScale);
      ctx.strokeStyle = '#0B0F17';
      ctx.stroke();

      ctx.font = `700 ${Math.max(7, Math.round(11 * cScale))}px "IBM Plex Mono", monospace`;
      ctx.fillStyle = '#0B0F17';
      ctx.fillText(String(seqNum), bx, by + 0.5);

      const insetEl = insetElements?.[marker.id] ?? null;
      if (insetEl && marker.insetMedia) {
        drawInsetMediaFrame(ctx, insetEl, marker, lx, ly, (isLatest ? 42 : 37) + 8, cScale);
      }

      ctx.restore();
      return;
    }

    // Expanded Callout Card positioned freely around (lx, ly)
    const hasWave = marker.waveform !== 'none';
    const insetEl = insetElements?.[marker.id] ?? null;
    const cardW = 228;
    const cardH = 82 + (hasWave ? 30 : 0) + (marker.note ? 20 : 0);

    const cx = Math.max(12, Math.min(width - cardW * cScale - 12, lx - (cardW * cScale) / 2));
    const cy = Math.max(12, Math.min(height - cardH * cScale - 12, ly - (cardH * cScale) / 2));

    ctx.save();
    ctx.globalAlpha = eased;

    // Arrow from nearest edge of scaled card to exact target point (px, py)
    const anchorX = Math.max(cx, Math.min(cx + cardW * cScale, px));
    const anchorY = Math.max(cy, Math.min(cy + cardH * cScale, py));
    drawConnectorShaft(anchorX, anchorY, px, py, marker.color, 0, endPad, mSize);
    drawPointerTip(px, py, anchorX, anchorY, marker.color, pointerStyle, mSize);

    ctx.translate(cx, cy);
    ctx.scale(cScale, cScale);

    // Card surface
    roundRect(ctx, 0, 0, cardW, cardH, 10);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.92)';
    ctx.fill();
    ctx.lineWidth = isLatest ? 2 : 1.5;
    ctx.strokeStyle = isLatest ? marker.color : 'rgba(148, 163, 184, 0.38)';
    ctx.stroke();

    // Card top header line: index + label
    ctx.font = '600 13px "IBM Plex Sans Thai", system-ui, sans-serif';
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(`จุดที่ ${seqNum} · ${marker.label.slice(0, 22)}`, 14, 24);

    // Main measurement reading
    ctx.font = '700 28px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#FFFFFF';
    const valText = marker.value || '0.0';
    ctx.fillText(valText, 14, 58);

    const valWidth = ctx.measureText(valText).width;
    ctx.font = '600 13px "IBM Plex Mono", monospace';
    ctx.fillStyle = marker.color;
    ctx.fillText(marker.unit, 14 + valWidth + 8, 56);

    let nextY = 68;

    if (marker.note) {
      ctx.font = '400 12px "IBM Plex Sans Thai", system-ui, sans-serif';
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(marker.note.slice(0, 30), 14, nextY + 11);
      nextY += 20;
    }

    if (hasWave) {
      roundRect(ctx, 12, nextY + 2, cardW - 24, 24, 5);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.fill();
      drawWaveformPath(
        ctx,
        marker.waveform,
        18,
        nextY + 4,
        cardW - 36,
        20,
        marker.color,
        currentTime
      );
      nextY += 32;
    }

    ctx.restore();
    if (insetEl && marker.insetMedia) {
      ctx.save();
      ctx.globalAlpha = eased;
      drawInsetMediaFrame(
        ctx,
        insetEl,
        marker,
        cx + (cardW * cScale) / 2,
        cy + (cardH * cScale) / 2,
        cardH / 2 + 8,
        cScale
      );
      ctx.restore();
    }
  });

  // User-drawn Dashed Lines (single mode, multi-point & media-locked)
  (project.dashedLines ?? []).forEach((line) => {
    if (!isAnnotationVisibleAt(line.appearTime, line.displayDuration, currentTime, project.duration)) {
      return;
    }
    const effPts = getEffectiveDashedLinePoints(line, mediaTransform, mediaAspect);
    const canvasPts = effPts.map((pt) => {
      const p = projectPointToCamera(pt.x, pt.y, zoomCam);
      return {
        x: (p.x / 100) * width,
        y: (p.y / 100) * height,
      };
    });
    drawDashedLineOnCanvas(ctx, canvasPts, line, Math.max(0.85, uiScale * 1.15));
  });

  // User Text Boxes (single mode)
  (project.textBoxes ?? []).forEach((tb) => {
    if (!isAnnotationVisibleAt(tb.appearTime, tb.displayDuration, currentTime, project.duration)) {
      return;
    }
    const p = projectPointToCamera(tb.x, tb.y, zoomCam);
    drawTextBoxOnCanvas(
      ctx,
      (p.x / 100) * width,
      (p.y / 100) * height,
      tb,
      Math.max(0.8, uiScale * 1.1),
      width * 0.78
    );
  });

  // Subtle cinematic zoom-focus corner brackets & magnification badge while zoomed in
  if (zoomCam.active && zoomCam.amount > 0.12) {
    const bAlpha = Math.min(0.88, zoomCam.amount);
    const inset = 22;
    const arm = 26;
    const accent = zoomCam.activeColor ?? '#22D3EE';

    ctx.save();
    ctx.globalAlpha = bAlpha;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    // Top-left
    ctx.beginPath();
    ctx.moveTo(inset, inset + arm);
    ctx.lineTo(inset, inset);
    ctx.lineTo(inset + arm, inset);
    // Top-right
    ctx.moveTo(width - inset - arm, inset);
    ctx.lineTo(width - inset, inset);
    ctx.lineTo(width - inset, inset + arm);
    // Bottom-left (above progress bar)
    const bY = project.showTimelineBar ? height - 46 : height - inset;
    ctx.moveTo(inset, bY - arm);
    ctx.lineTo(inset, bY);
    ctx.lineTo(inset + arm, bY);
    // Bottom-right
    ctx.moveTo(width - inset - arm, bY);
    ctx.lineTo(width - inset, bY);
    ctx.lineTo(width - inset, bY - arm);
    ctx.stroke();

    // Top-right ZOOM badge
    const badgeText = `ZOOM ${zoomCam.scale.toFixed(1)}×`;
    ctx.font = '700 13px "IBM Plex Mono", monospace';
    const tw = ctx.measureText(badgeText).width;
    const bw = tw + 24;
    const bh = 28;
    const bx = width - inset - bw;
    const by = inset + 6;
    roundRect(ctx, bx, by, bw, bh, 7);
    ctx.fillStyle = 'rgba(9, 13, 20, 0.85)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, bx + bw / 2, by + bh / 2 + 0.5);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  // Bottom progress bar and timecode
  if (project.showTimelineBar) {
    const barY = height - 28;
    const barX = 36;
    const barW = width - 190;

    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    roundRect(ctx, barX, barY, barW, 4, 2);
    ctx.fill();

    const progress = Math.max(0, Math.min(1, currentTime / project.duration));
    ctx.fillStyle = '#F59E0B';
    roundRect(ctx, barX, barY, barW * progress, 4, 2);
    ctx.fill();

    // Small ticks for markers on progress bar
    ordered.forEach((m) => {
      const mx = barX + (m.appearTime / project.duration) * barW;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(mx, barY + 2, 4, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.font = '600 13px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'right';
    ctx.fillText(
      `${formatTimecode(currentTime)} / ${formatTimecode(project.duration)}`,
      width - 36,
      barY + 6
    );
    ctx.textAlign = 'left';
  }

  // Optional bottom-right logo badge (sized to match measurement circle)
  if (project.showLogo !== false && logoEl) {
    const logoSize = 86;
    const lx = width - logoSize - 24;
    const ly = height - logoSize - (project.showTimelineBar ? 42 : 24);
    const lcx = lx + logoSize / 2;
    const lcy = ly + logoSize / 2;
    const lr = logoSize / 2;

    ctx.save();
    ctx.beginPath();
    ctx.arc(lcx, lcy, lr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(9, 13, 20, 0.9)';
    ctx.fill();
    ctx.clip();

    const lw = logoEl.naturalWidth || logoEl.width;
    const lh = logoEl.naturalHeight || logoEl.height;
    if (lw > 0 && lh > 0) {
      const sc = Math.max(logoSize / lw, logoSize / lh);
      ctx.drawImage(
        logoEl,
        lcx - (lw * sc) / 2,
        lcy - (lh * sc) / 2,
        lw * sc,
        lh * sc
      );
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(lcx, lcy, lr, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }
}
