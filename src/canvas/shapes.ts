import type { StrokePoint, Vec } from '../db/types';
import { boundsOfPoints, distToPolyline, distToSegmentSq, ellipsePoints } from './geometry';

/** How far, as a share of the shape's size, the drawn line may stray on average and still snap. */
const TOLERANCE = 0.035;
/** Sides or radii within this ratio snap to a square or a circle. */
const EVEN = 1.2;
/** What one more side of a right-angled outline has to save, as a share of the shape's size squared. */
const SIDE_PRICE = 0.008;

/**
 * The clean line, rectangle, ellipse or right-angled outline (an L, T, U, plus or steps) a hand-drawn
 * stroke is close to, as ink points, or null when it is close to none of them.
 * shortcut: everything but lines is axis-aligned only; fit a rotated box if tilted ones are wanted.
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
  // Before the plain shapes, because a rectangle with a small notch is close to a rectangle too.
  const outline = rightAngled(points, size);
  if (outline && mean(points, (q) => distToPolyline(q, [...outline, outline[0]])) < Math.min(size * TOLERANCE, best * 0.7)) {
    return sharp(outline).map(ink);
  }
  if (best > size * TOLERANCE) return null;

  if (toRect < toEllipse) {
    return sharp([
      { x: cx - hw, y: cy - hh },
      { x: cx + hw, y: cy - hh },
      { x: cx + hw, y: cy + hh },
      { x: cx - hw, y: cy + hh },
    ]).map(ink);
  }
  return ellipsePoints(cx, cy, hw, hh).map(ink);
}

function mean(points: Vec[], f: (p: Vec) => number): number {
  return points.reduce((sum, q) => sum + f(q), 0) / points.length;
}

/** A closed outline. Corners twice over: ink curves through the points between them, and would round the corners off. */
function sharp(corners: Vec[]): Vec[] {
  return [corners[0], ...corners.slice(1).flatMap((c) => [c, c]), corners[0]];
}

/** `count` points evenly spaced along the stroke, so slow parts do not weigh more than fast ones. */
function resample(points: Vec[], count: number): Vec[] {
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  let i = 1;
  return Array.from({ length: count }, (_, k) => {
    const d = (along[along.length - 1] * k) / (count - 1);
    while (i < points.length - 1 && along[i] < d) i++;
    const t = (d - along[i - 1]) / (along[i] - along[i - 1] || 1);
    return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
  });
}

interface Side {
  /** 0 is level, 1 is upright. */
  axis: number;
  /** The y of a level side, the x of an upright one. */
  at: number;
  points: Vec[];
}

/**
 * The cheapest way to cut a path into sides that take turns being level and upright. A side costs how far
 * its points spread from it, plus a fixed `price` that keeps wobble from adding sides.
 * With `ends`, the first and last sides are both of that axis.
 */
function cutSides(q: Vec[], price: number, ends?: number): Side[] {
  // Running totals, so the spread of any stretch is one subtraction.
  const sums = (['y', 'x'] as const).map((key) => {
    const total = [0];
    const squares = [0];
    for (const v of q) {
      total.push(total[total.length - 1] + v[key]);
      squares.push(squares[squares.length - 1] + v[key] ** 2);
    }
    return { total, squares };
  });
  const middle = (axis: number, i: number, j: number) => (sums[axis].total[j] - sums[axis].total[i]) / (j - i);
  /** cuts[axis][j]: the cheapest cut of the first j points that ends in a side of that axis, starting at `from`. */
  const cuts = [0, 1].map((axis) => [{ cost: axis === ends ? Infinity : 0, from: 0 }]);
  for (let j = 1; j <= q.length; j++) {
    for (const axis of [0, 1]) {
      const { squares } = sums[axis];
      let cut = { cost: Infinity, from: 0 };
      for (let i = 0; i < j; i++) {
        const cost = cuts[1 - axis][i].cost + squares[j] - squares[i] - middle(axis, i, j) ** 2 * (j - i) + price;
        if (cost < cut.cost) cut = { cost, from: i };
      }
      cuts[axis][j] = cut;
    }
  }
  const sides: Side[] = [];
  let axis = ends ?? (cuts[0][q.length].cost < cuts[1][q.length].cost ? 0 : 1);
  for (let j = q.length; j > 0; axis = 1 - axis) {
    const { from } = cuts[axis][j];
    sides.unshift({ axis, at: middle(axis, from, j), points: q.slice(from, j) });
    j = from;
  }
  return sides;
}

/** The 6 to 12 corners of the closed outline of level and upright sides that fits best, or null. */
function rightAngled(points: Vec[], size: number): Vec[] | null {
  const price = size * size * SIDE_PRICE;
  const q = resample(points, 128);
  // Start again from the middle of the longest side: the pen may have started partway along a short one.
  const longest = cutSides(q, price).reduce((a, b) => (b.points.length > a.points.length ? b : a));
  const start = q.indexOf(longest.points[longest.points.length >> 1]);
  const sides = cutSides([...q.slice(start), ...q.slice(0, start)], price, longest.axis);
  if (sides.length < 7 || sides.length > 13) return null;
  // The first and last are the two halves of that side.
  const end = sides.pop()!;
  const n = sides[0].points.length;
  const m = end.points.length;
  sides[0] = { ...sides[0], at: (sides[0].at * n + end.at * m) / (n + m), points: [...end.points, ...sides[0].points] };

  // Sides that nearly line up, like the two tops of a U, do line up.
  const lined = sides.map((s) => {
    const near = sides.filter((o) => o.axis === s.axis && Math.abs(o.at - s.at) < size * 0.06);
    return near.reduce((sum, o) => sum + o.at, 0) / near.length;
  });
  const corners = sides.map((s, i) => {
    const before = lined[(i || sides.length) - 1];
    return s.axis === 0 ? { x: before, y: lined[i] } : { x: lined[i], y: before };
  });
  // Steps can hug a slope or a curve, but the pen only ran along most of a side if it is really there.
  const real = sides.every((s, i) => {
    const key = s.axis === 0 ? 'x' : 'y';
    const length = Math.abs(corners[(i + 1) % corners.length][key] - corners[i][key]);
    const ran = s.points.map((v) => v[key]);
    return length > size * 0.1 && Math.max(...ran) - Math.min(...ran) > length * 0.6;
  });
  return real ? corners : null;
}
