import type { StrokePoint, Vec } from '../db/types';
import { boundsOfPoints, distToSegmentSq } from './geometry';

/** How far, as a share of the shape's size, the drawn line may stray on average and still snap. */
const TOLERANCE = 0.035;
/** Sides or radii within this ratio snap to a square or a circle. */
const EVEN = 1.2;

/**
 * The clean line, rectangle or ellipse a hand-drawn stroke is close to, as ink points,
 * or null when it is close to none of them.
 * shortcut: rectangles and ellipses are axis-aligned only; fit a rotated box if tilted ones are wanted.
 */
export function recognizeShape(points: StrokePoint[]): StrokePoint[] | null {
  if (points.length < 4) return null;
  const b = boundsOfPoints(points);
  const size = Math.hypot(b.w, b.h);
  if (size < 8) return null;
  const pressures = points.filter((p) => p.p !== undefined).map((p) => p.p!);
  const p = pressures.length ? pressures.reduce((a, c) => a + c, 0) / pressures.length : undefined;
  const ink = (v: Vec): StrokePoint => (p === undefined ? v : { ...v, p });
  const first = points[0];
  const last = points[points.length - 1];
  const gap = Math.hypot(last.x - first.x, last.y - first.y);

  if (gap > size * 0.8) {
    const off = mean(points, (q) => Math.sqrt(distToSegmentSq(q, first, last)));
    // How far the stroke ever runs back along the line, so a back-and-forth is not a line but jitter is.
    let ahead = 0;
    let back = 0;
    for (const q of points) {
      const t = ((q.x - first.x) * (last.x - first.x) + (q.y - first.y) * (last.y - first.y)) / gap;
      ahead = Math.max(ahead, t);
      back = Math.max(back, ahead - t);
    }
    return off < gap * TOLERANCE && back < gap * 0.15 ? [ink(first), ink(last)] : null;
  }
  if (gap > size * 0.25) return null;

  // The box between the 5th and 95th percentiles, so a few jittery points do not stretch it.
  const xs = points.map((q) => q.x).sort((m, n) => m - n);
  const ys = points.map((q) => q.y).sort((m, n) => m - n);
  const at = (v: number[], f: number) => v[Math.round((v.length - 1) * f)];
  const cx = (at(xs, 0.05) + at(xs, 0.95)) / 2;
  const cy = (at(ys, 0.05) + at(ys, 0.95)) / 2;
  let hw = (at(xs, 0.95) - at(xs, 0.05)) / 2;
  let hh = (at(ys, 0.95) - at(ys, 0.05)) / 2;
  if (Math.max(hw, hh) / Math.max(1e-6, Math.min(hw, hh)) < EVEN) hw = hh = (hw + hh) / 2;

  const toEllipse = mean(points, (q) => Math.abs(Math.hypot((q.x - cx) / hw, (q.y - cy) / hh) - 1) * Math.min(hw, hh));
  const toRect = mean(points, (q) => {
    const dx = Math.abs(q.x - cx) - hw;
    const dy = Math.abs(q.y - cy) - hh;
    return dx < 0 && dy < 0 ? -Math.max(dx, dy) : Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  });
  const best = Math.min(toEllipse, toRect);
  if (best > size * TOLERANCE) return null;

  if (toRect < toEllipse) {
    const [a, b, c, d] = [
      { x: cx - hw, y: cy - hh },
      { x: cx + hw, y: cy - hh },
      { x: cx + hw, y: cy + hh },
      { x: cx - hw, y: cy + hh },
    ];
    // Corners twice over: ink curves through the points between them, and would round the corners off.
    return [a, b, b, c, c, d, d, a].map(ink);
  }
  const steps = 64;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return ink({ x: cx + Math.cos(a) * hw, y: cy + Math.sin(a) * hh });
  });
}

function mean(points: Vec[], f: (p: Vec) => number): number {
  return points.reduce((sum, q) => sum + f(q), 0) / points.length;
}
