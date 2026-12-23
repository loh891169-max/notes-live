import type {
  Bounds,
  Camera,
  ImageObject,
  SceneObject,
  ShapeObject,
  StrokeObject,
  StrokePoint,
  Vec,
} from '../db/types';

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function screenToWorld(p: Vec, cam: Camera): Vec {
  return { x: (p.x - cam.x) / cam.zoom, y: (p.y - cam.y) / cam.zoom };
}

export function worldToScreen(p: Vec, cam: Camera): Vec {
  return { x: p.x * cam.zoom + cam.x, y: p.y * cam.zoom + cam.y };
}

export const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;

/** Zoom keeping the world point under `screen` fixed. */
export function zoomAt(cam: Camera, screen: Vec, factor: number): Camera {
  const zoom = clamp(cam.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const world = screenToWorld(screen, cam);
  return { zoom, x: screen.x - world.x * zoom, y: screen.y - world.y * zoom };
}

/** Where a picture's top left corner is, its size, and its turn in radians. */
export interface PictureView extends Vec {
  zoom: number;
  angle: number;
}

/** Moves what is under `from` to `to`, zooming and turning about it. */
export function pinchPicture(v: PictureView, from: Vec, to: Vec, factor: number, turn: number): PictureView {
  const dx = v.x - from.x;
  const dy = v.y - from.y;
  const cos = Math.cos(turn) * factor;
  const sin = Math.sin(turn) * factor;
  return { x: to.x + dx * cos - dy * sin, y: to.y + dx * sin + dy * cos, zoom: v.zoom * factor, angle: v.angle + turn };
}

export function boundsOfPoints(points: StrokePoint[], pad = 0): Bounds {
  if (points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

export function normalizeBounds(x1: number, y1: number, x2: number, y2: number): Bounds {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

export function expandBounds(b: Bounds, pad: number): Bounds {
  return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
}

function boundsUnion(a: Bounds, b: Bounds): Bounds {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.w, b.x + b.w);
  const bottom = Math.max(a.y + a.h, b.y + b.h);
  return { x, y, w: right - x, h: bottom - y };
}

export function boundsOfObjects(objects: SceneObject[]): Bounds | null {
  if (objects.length === 0) return null;
  let b = objects[0].bbox;
  for (let i = 1; i < objects.length; i++) b = boundsUnion(b, objects[i].bbox);
  return b;
}

export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

export function pointInBounds(p: Vec, b: Bounds): boolean {
  return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
}

export function distToSegmentSq(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  let t = lengthSq === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq;
  t = clamp(t, 0, 1);
  const x = a.x + t * dx - p.x;
  const y = a.y + t * dy - p.y;
  return x * x + y * y;
}

export function distToPolyline(p: Vec, path: Vec[]): number {
  if (path.length === 0) return Infinity;
  if (path.length === 1) return Math.hypot(p.x - path[0].x, p.y - path[0].y);
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const d = distToSegmentSq(p, path[i], path[i + 1]);
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/** Topmost (last drawn) object hit at world point. */
export function hitTopmost(objects: SceneObject[], pt: Vec, tolerance: number): SceneObject | null {
  for (let i = objects.length - 1; i >= 0; i--) {
    if (hitObject(objects[i], pt, tolerance)) return objects[i];
  }
  return null;
}

export function hitObject(obj: SceneObject, pt: Vec, tolerance: number): boolean {
  if (!pointInBounds(pt, expandBounds(obj.bbox, tolerance + (obj.type === 'stroke' ? obj.width / 2 : 0)))) {
    return false;
  }
  if (obj.type === 'stroke') {
    return distToPolyline(pt, obj.points) <= tolerance + obj.width / 2;
  }
  return true;
}

/** Like hitObject, but an empty shape is only touched on its line, so erasing inside a box keeps the box. */
export function eraserHits(obj: SceneObject, pt: Vec, radius: number): boolean {
  if (!hitObject(obj, pt, radius)) return false;
  if (obj.type !== 'shape' || obj.fill !== 'none') return true;
  return distToPolyline(pt, outline(obj)) <= radius + obj.strokeWidth / 2;
}

function outline({ shape, x, y, w, h }: ShapeObject): Vec[] {
  if (shape === 'arrow') return [{ x, y }, { x: x + w, y: y + h }];
  if (shape === 'rect') return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }];
  return ellipsePoints(x + w / 2, y + h / 2, w / 2, h / 2);
}

/** Points around an ellipse, ending where they start. */
export function ellipsePoints(cx: number, cy: number, rx: number, ry: number): Vec[] {
  const steps = 64;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
  });
}

/** Ramer–Douglas–Peucker. A change in pressure counts like a bend, scaled by `pressureScale`. */
export function simplifyPoints<T extends Vec & { p?: number }>(points: T[], tolerance: number, pressureScale = 0): T[] {
  if (points.length <= 2 || tolerance <= 0) return points.slice();
  const sqTolerance = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxDistance = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const from = points[first].p ?? 0;
      const expected = from + ((points[last].p ?? 0) - from) * ((i - first) / (last - first));
      const d =
        distToSegmentSq(points[i], points[first], points[last]) +
        ((points[i].p ?? 0) - expected) ** 2 * pressureScale ** 2;
      if (d > maxDistance) {
        maxDistance = d;
        index = i;
      }
    }
    if (maxDistance > sqTolerance && index > 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  // A doubled point is a sharp corner of a snapped shape (see recognizeShape), so its copy stays too.
  return points.filter((p, i) => keep[i] === 1 || (i > 0 && p.x === points[i - 1].x && p.y === points[i - 1].y));
}

/**
 * Pixel-eraser behaviour: remove the parts of a stroke touched by the eraser
 * path and return the remaining contiguous runs as new strokes.
 * Returns a single-element array (the original) when nothing was touched.
 */
export function splitStroke(
  stroke: StrokeObject,
  eraserPath: Vec[],
  radius: number,
  makeId: () => string,
): StrokeObject[] {
  const reach = radius + stroke.width / 2;
  // Stored points can be far apart (straight lines are simplified), so test
  // interpolated points too.
  const dense = densify(stroke.points, Math.max(radius / 2, 0.25));
  const erased = dense.map((p) => distToPolyline(p, eraserPath) <= reach);
  if (!erased.some(Boolean)) return [stroke];

  const runs: StrokePoint[][] = [];
  let run: StrokePoint[] = [];
  for (let i = 0; i < dense.length; i++) {
    if (erased[i]) {
      if (run.length > 0) runs.push(run);
      run = [];
    } else {
      run.push(dense[i]);
    }
  }
  if (run.length > 0) runs.push(run);

  return runs
    .filter((points) => points.length >= 2)
    .map((run) => {
      // Drop the interpolated points again so the curve keeps its shape.
      const points = simplifyPoints(run, 0.01, stroke.width * 2);
      return { ...stroke, id: makeId(), points, bbox: boundsOfPoints(points, stroke.width / 2 + 1) };
    });
}

function densify(points: StrokePoint[], maxGap: number): StrokePoint[] {
  const out = points.slice(0, 1);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / maxGap);
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const point: StrokePoint = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      if (a.p !== undefined && b.p !== undefined) point.p = a.p + (b.p - a.p) * t;
      out.push(point);
    }
    out.push(b);
  }
  return out;
}

export type Handle = 'nw' | 'ne' | 'sw' | 'se';

/** Drag one corner of a shape or image to `to`; the opposite corner stays put. */
export function resizeObject(obj: ShapeObject | ImageObject, handle: Handle, to: Vec): ShapeObject | ImageObject {
  // Handles sit on the bbox, which is padded around a shape's stroke.
  const pad = obj.type === 'shape' ? obj.strokeWidth / 2 + 1 : 0;
  let x1 = Math.min(obj.x, obj.x + obj.w);
  let y1 = Math.min(obj.y, obj.y + obj.h);
  let x2 = Math.max(obj.x, obj.x + obj.w);
  let y2 = Math.max(obj.y, obj.y + obj.h);
  if (handle.includes('w')) x1 = to.x + pad;
  else x2 = to.x - pad;
  if (handle.includes('n')) y1 = to.y + pad;
  else y2 = to.y - pad;

  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  if (obj.type === 'shape' && obj.shape === 'arrow') {
    // An arrow's signed w/h is its direction; keep it.
    const ax = obj.w < 0 ? x + w : x;
    const ay = obj.h < 0 ? y + h : y;
    const aw = obj.w < 0 ? -w : w;
    const ah = obj.h < 0 ? -h : h;
    return { ...obj, x: ax, y: ay, w: aw, h: ah, bbox: shapeBBox(ax, ay, aw, ah, obj.strokeWidth) };
  }
  const size = { x, y, w: Math.max(6, w), h: Math.max(6, h) };
  const bbox = obj.type === 'shape' ? shapeBBox(size.x, size.y, size.w, size.h, obj.strokeWidth) : size;
  return { ...obj, ...size, bbox };
}

/** The corner of `b` that a handle holds, and the one across from it. */
export function handleCorners(b: Bounds, handle: Handle): { held: Vec; fixed: Vec } {
  const [left, top] = [handle.includes('w'), handle.includes('n')];
  return {
    held: { x: left ? b.x : b.x + b.w, y: top ? b.y : b.y + b.h },
    fixed: { x: left ? b.x + b.w : b.x, y: top ? b.y + b.h : b.y },
  };
}

/** Makes an object `k` times as big, thickness included, with `fixed` staying put. */
export function scaleObject(obj: SceneObject, fixed: Vec, k: number): SceneObject {
  const at = (p: Vec) => ({ x: fixed.x + (p.x - fixed.x) * k, y: fixed.y + (p.y - fixed.y) * k });
  if (obj.type === 'stroke') {
    const points = obj.points.map((p) => ({ ...p, ...at(p) }));
    const width = obj.width * k;
    return { ...obj, points, width, bbox: boundsOfPoints(points, width / 2 + 1) };
  }
  const box = { ...at(obj), w: obj.w * k, h: obj.h * k };
  if (obj.type === 'shape') {
    const strokeWidth = obj.strokeWidth * k;
    return { ...obj, ...box, strokeWidth, bbox: shapeBBox(box.x, box.y, box.w, box.h, strokeWidth) };
  }
  if (obj.type === 'text') return { ...obj, ...box, fontSize: obj.fontSize * k, bbox: box };
  return { ...obj, ...box, bbox: box };
}

export function shiftObject(obj: SceneObject, dx: number, dy: number): SceneObject {
  if (dx === 0 && dy === 0) return obj;
  if (obj.type === 'stroke') {
    const points = obj.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
    return { ...obj, points, bbox: { ...obj.bbox, x: obj.bbox.x + dx, y: obj.bbox.y + dy } };
  }
  return { ...obj, x: obj.x + dx, y: obj.y + dy, bbox: { ...obj.bbox, x: obj.bbox.x + dx, y: obj.bbox.y + dy } };
}

function shapeBBox(x: number, y: number, w: number, h: number, strokeWidth: number): Bounds {
  const pad = strokeWidth / 2 + 1;
  return {
    x: Math.min(x, x + w) - pad,
    y: Math.min(y, y + h) - pad,
    w: Math.abs(w) + pad * 2,
    h: Math.abs(h) + pad * 2,
  };
}

export function makeShape(
  id: string,
  shape: ShapeObject['shape'],
  x: number,
  y: number,
  w: number,
  h: number,
  stroke: string,
  fill: string,
  strokeWidth: number,
): ShapeObject {
  if (shape !== 'arrow') {
    // Keep rectangles and ellipses normalized so w/h are always positive.
    if (w < 0) {
      x += w;
      w = -w;
    }
    if (h < 0) {
      y += h;
      h = -h;
    }
  }
  return {
    id,
    type: 'shape',
    shape,
    x,
    y,
    w,
    h,
    stroke,
    fill,
    strokeWidth,
    bbox: shapeBBox(x, y, w, h, strokeWidth),
  };
}
