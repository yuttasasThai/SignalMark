import type { MarkerPointerStyle } from '../types';

export const SVG_W = 1000;
export const SVG_H = 562.5;

export function getEndPad(style: MarkerPointerStyle, size: number): number {
  const s = Math.max(0.35, Math.min(2.0, size));
  switch (style) {
    case 'arrow':
      return 11 * s;
    case 'triangle':
      return 12 * s;
    case 'crosshair':
      return 8 * s;
    case 'pin':
      return 5 * s;
    case 'dot':
    default:
      return 5 * s;
  }
}

export function getShaftSegment(
  lxPct: number,
  lyPct: number,
  txPct: number,
  tyPct: number,
  startPad: number,
  endPad: number
): { sx: number; sy: number; ex: number; ey: number; angle: number } | null {
  const lx = lxPct * 10;
  const ly = lyPct * 5.625;
  const tx = txPct * 10;
  const ty = tyPct * 5.625;
  const dx = tx - lx;
  const dy = ty - ly;
  const dist = Math.hypot(dx, dy);
  if (dist < startPad + endPad + 4) return null;

  const ux = dx / dist;
  const uy = dy / dist;
  return {
    sx: lx + ux * startPad,
    sy: ly + uy * startPad,
    ex: tx - ux * endPad,
    ey: ty - uy * endPad,
    angle: Math.atan2(dy, dx),
  };
}

export function computeArrowPolygonPoints(
  txPct: number,
  tyPct: number,
  lxPct: number,
  lyPct: number,
  style: MarkerPointerStyle,
  size: number
): string {
  const s = Math.max(0.35, Math.min(2.0, size));
  const px = txPct * 10;
  const py = tyPct * 5.625;
  const lx = lxPct * 10;
  const ly = lyPct * 5.625;
  const dx = px - lx;
  const dy = py - ly;
  const dist = Math.hypot(dx, dy);
  const angle = dist > 4 ? Math.atan2(dy, dx) : Math.PI * 0.75;

  const headLen = (style === 'arrow' ? 16 : 14) * s;
  const headWidth = (style === 'arrow' ? 11 : 10) * s;

  const bx = px - Math.cos(angle) * headLen;
  const by = py - Math.sin(angle) * headLen;
  const perpX = -Math.sin(angle) * (headWidth / 2);
  const perpY = Math.cos(angle) * (headWidth / 2);

  const p1 = `${px.toFixed(1)},${py.toFixed(1)}`;
  const p2 = `${(bx + perpX).toFixed(1)},${(by + perpY).toFixed(1)}`;
  const p4 = `${(bx - perpX).toFixed(1)},${(by - perpY).toFixed(1)}`;

  if (style === 'arrow') {
    const nx = px - Math.cos(angle) * (headLen * 0.74);
    const ny = py - Math.sin(angle) * (headLen * 0.74);
    const p3 = `${nx.toFixed(1)},${ny.toFixed(1)}`;
    return `${p1} ${p2} ${p3} ${p4}`;
  }
  return `${p1} ${p2} ${p4}`;
}

export function getPointerAngleDeg(
  txPct: number,
  tyPct: number,
  lxPct: number,
  lyPct: number
): number {
  const dx = (txPct - lxPct) * 10;
  const dy = (tyPct - lyPct) * 5.625;
  if (Math.hypot(dx, dy) < 4) return 135; // default down-left
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}
