import { INK_COLORS, type Bounds, type Camera, type Paper, type SceneObject } from '../db/types';
import { boundsIntersect } from './geometry';
import { getImage } from './images';
import { pageRect } from './pages';
import { fontFor, TEXT_LINE_HEIGHT } from './text';

export interface RenderOptions {
  width: number;
  height: number;
  dpr: number;
  selected: SceneObject[];
  draft?: SceneObject | null;
  editingId?: string | null;
  onImageLoad?: () => void;
  showGrid?: boolean;
  dark?: boolean;
  paper?: Paper;
  /** Drag-to-select rectangle, in world units. */
  marquee?: { x: number; y: number; w: number; h: number };
  /** Set for A4 notebooks: draw this many pages and clip content to them. */
  pages?: number;
  /** This scene already rendered at the same size: draw only `draft` on top of it. */
  backdrop?: HTMLCanvasElement;
}

type Ink = { width: number; path: Path2D };
const pathCache = new WeakMap<SceneObject, { count: number; ink: Ink[] }>();

const LIGHT = { paper: '#fdfcf8', desk: '#e4dfd3', edge: '#cfc9bc', grid: '#bdb6a6', select: '#3b7dd8', handle: '#ffffff' };
const DARK = { paper: '#1e1e1e', desk: '#141414', edge: '#4a4a4a', grid: '#4d4d4d', select: '#8ea2c2', handle: '#262626' };
let palette = LIGHT;

export function isDark(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 < 128;
}

/** Whether ink lands on a dark page: a chosen background wins over the theme. */
export function onDark(paper: Paper | undefined, dark: boolean): boolean {
  return paper?.color ? isDark(paper.color) : dark;
}

/** The default black ink reads as light grey on a dark page. Stored colours never change. */
export function inkFor(color: string, dark: boolean): string {
  return dark && color === INK_COLORS[0] ? '#dadada' : color;
}

type Stroke = Extract<SceneObject, { type: 'stroke' }>;

/** Pencil ink follows pressure, in small steps so neighbouring points can share a path. */
function inkWidth(stroke: Stroke, p: number | undefined): number {
  if (p === undefined) return stroke.width;
  return Math.max(0.5, (stroke.width * Math.round((0.45 + p * 0.9) * 20)) / 20);
}

/** The stroke as smooth paths, one per run of equal width. */
function inkPaths(stroke: Stroke): Ink[] {
  // Strokes are mutated in place while drawing (points appended), so the cached
  // paths are only valid for the point count they were built from.
  const cached = pathCache.get(stroke);
  if (cached && cached.count === stroke.points.length) return cached.ink;
  const pts = stroke.points;
  const ink: Ink[] = [];
  let { x, y } = pts[0];
  if (pts.length === 1) {
    const path = new Path2D();
    path.moveTo(x, y);
    path.lineTo(x + 0.01, y + 0.01);
    ink.push({ width: inkWidth(stroke, pts[0].p), path });
  }
  for (let i = 1; i < pts.length; i++) {
    const width = inkWidth(stroke, pts[i].p);
    let run = ink[ink.length - 1];
    if (run?.width !== width) {
      run = { width, path: new Path2D() };
      run.path.moveTo(x, y);
      ink.push(run);
    }
    const last = i === pts.length - 1;
    x = last ? pts[i].x : (pts[i].x + pts[i + 1].x) / 2;
    y = last ? pts[i].y : (pts[i].y + pts[i + 1].y) / 2;
    if (last) run.path.lineTo(x, y);
    else run.path.quadraticCurveTo(pts[i].x, pts[i].y, x, y);
  }
  pathCache.set(stroke, { count: pts.length, ink });
  return ink;
}

function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  ctx.strokeStyle = inkFor(stroke.color, palette === DARK);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { width, path } of inkPaths(stroke)) {
    ctx.lineWidth = width;
    ctx.stroke(path);
  }
}

function drawShape(ctx: CanvasRenderingContext2D, shape: Extract<SceneObject, { type: 'shape' }>) {
  ctx.lineWidth = shape.strokeWidth;
  ctx.strokeStyle = inkFor(shape.stroke, palette === DARK);
  if (shape.shape === 'rect') {
    if (shape.fill !== 'none') {
      ctx.fillStyle = shape.fill;
      ctx.fillRect(shape.x, shape.y, shape.w, shape.h);
    }
    ctx.strokeRect(shape.x, shape.y, shape.w, shape.h);
    return;
  }
  if (shape.shape === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(
      shape.x + shape.w / 2,
      shape.y + shape.h / 2,
      Math.abs(shape.w / 2),
      Math.abs(shape.h / 2),
      0,
      0,
      Math.PI * 2,
    );
    if (shape.fill !== 'none') {
      ctx.fillStyle = shape.fill;
      ctx.fill();
    }
    ctx.stroke();
    return;
  }
  const x2 = shape.x + shape.w;
  const y2 = shape.y + shape.h;
  ctx.beginPath();
  ctx.moveTo(shape.x, shape.y);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  const angle = Math.atan2(y2 - shape.y, x2 - shape.x);
  const head = Math.max(10, shape.strokeWidth * 3.5);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 7), y2 - head * Math.sin(angle - Math.PI / 7));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 7), y2 - head * Math.sin(angle + Math.PI / 7));
  ctx.stroke();
}

function drawText(ctx: CanvasRenderingContext2D, text: Extract<SceneObject, { type: 'text' }>) {
  ctx.fillStyle = inkFor(text.color, palette === DARK);
  ctx.font = fontFor(text.fontSize, text.fontFamily);
  ctx.textBaseline = 'top';
  const lines = text.text.split('\n');
  lines.forEach((line, i) => {
    ctx.fillText(line, text.x, text.y + i * text.fontSize * TEXT_LINE_HEIGHT);
  });
}

function drawImageObject(
  ctx: CanvasRenderingContext2D,
  image: Extract<SceneObject, { type: 'image' }>,
  onImageLoad?: () => void,
) {
  const img = getImage(image.assetId, onImageLoad);
  if (img) {
    ctx.drawImage(img, image.x, image.y, image.w, image.h);
    return;
  }
  ctx.fillStyle = '#ece8df';
  ctx.fillRect(image.x, image.y, image.w, image.h);
  ctx.strokeStyle = '#cfc9bc';
  ctx.lineWidth = 1;
  ctx.strokeRect(image.x, image.y, image.w, image.h);
  ctx.fillStyle = '#8f887b';
  ctx.font = '13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Loading image…', image.x + image.w / 2, image.y + image.h / 2);
  ctx.textAlign = 'start';
}

function drawObject(ctx: CanvasRenderingContext2D, obj: SceneObject, onImageLoad?: () => void) {
  switch (obj.type) {
    case 'stroke':
      drawStroke(ctx, obj);
      break;
    case 'shape':
      drawShape(ctx, obj);
      break;
    case 'text':
      drawText(ctx, obj);
      break;
    case 'image':
      drawImageObject(ctx, obj, onImageLoad);
      break;
  }
}

/** Dots or lines over the part of `view` that is on `page`, or over all of it without one. */
function drawGrid(ctx: CanvasRenderingContext2D, camera: Camera, view: Bounds, lines: boolean, page?: Bounds) {
  let step = 26;
  while (step * camera.zoom < 18) step *= 2;
  while (step * camera.zoom > 64) step /= 2;
  const area = page ?? view;
  const left = Math.max(area.x, view.x);
  const top = Math.max(area.y, view.y);
  const right = Math.min(area.x + area.w, view.x + view.w);
  const bottom = Math.min(area.y + area.h, view.y + view.h);
  if (left >= right || top >= bottom) return;
  // Each page starts its own grid, one step in from the edge.
  const ox = page?.x ?? 0;
  const oy = page?.y ?? 0;
  const startX = ox + (Math.floor((left - ox) / step) + 1) * step;
  const startY = oy + (Math.floor((top - oy) / step) + 1) * step;
  const sx = (x: number) => Math.round(x * camera.zoom + camera.x);
  const sy = (y: number) => Math.round(y * camera.zoom + camera.y);
  const size = Math.max(1, Math.round(camera.zoom * 0.85));
  if (lines) {
    for (let x = startX; x < right; x += step) ctx.fillRect(sx(x), sy(top), size, sy(bottom) - sy(top));
    for (let y = startY; y < bottom; y += step) ctx.fillRect(sx(left), sy(y), sx(right) - sx(left), size);
    return;
  }
  const dot = Math.max(1, Math.round(camera.zoom * 1.7));
  for (let x = startX; x < right; x += step) {
    for (let y = startY; y < bottom; y += step) ctx.fillRect(sx(x), sy(y), dot, dot);
  }
}

export function drawSelection(ctx: CanvasRenderingContext2D, object: SceneObject, camera: Camera) {
  const b = object.bbox;
  const x = b.x * camera.zoom + camera.x;
  const y = b.y * camera.zoom + camera.y;
  const w = b.w * camera.zoom;
  const h = b.h * camera.zoom;
  ctx.save();
  ctx.strokeStyle = palette.select;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
  ctx.setLineDash([]);
  if (object.type === 'shape' || object.type === 'image') {
    ctx.fillStyle = palette.handle;
    for (const [hx, hy] of [
      [x, y],
      [x + w, y],
      [x, y + h],
      [x + w, y + h],
    ]) {
      ctx.beginPath();
      ctx.rect(hx - 4.5, hy - 4.5, 9, 9);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function renderScene(
  ctx: CanvasRenderingContext2D,
  objects: SceneObject[],
  camera: Camera,
  opts: RenderOptions,
) {
  const { width, height, dpr } = opts;
  palette = onDark(opts.paper, Boolean(opts.dark)) ? DARK : LIGHT;
  const background = opts.paper?.color ?? palette.paper;
  const pattern = opts.paper?.pattern ?? (opts.pages ? 'plain' : 'dots');
  if (opts.backdrop) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(opts.backdrop, 0, 0);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!opts.backdrop) {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = opts.pages ? (opts.dark ? DARK : LIGHT).desk : background;
    ctx.fillRect(0, 0, width, height);
  }

  const view = {
    x: -camera.x / camera.zoom,
    y: -camera.y / camera.zoom,
    w: width / camera.zoom,
    h: height / camera.zoom,
  };

  ctx.save();
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);
  if (opts.pages) {
    const sheets = new Path2D();
    for (let i = 0; i < opts.pages; i++) {
      const page = pageRect(i);
      sheets.rect(page.x, page.y, page.w, page.h);
    }
    if (!opts.backdrop) {
      ctx.fillStyle = background;
      ctx.fill(sheets);
      ctx.strokeStyle = palette.edge;
      ctx.lineWidth = 1 / camera.zoom;
      ctx.stroke(sheets);
    }
    ctx.clip(sheets);
  }
  if (!opts.backdrop && opts.showGrid !== false && pattern !== 'plain') {
    ctx.save();
    // In screen pixels, so dots and lines stay sharp.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The dark theme's grey is too faint on a chosen dark background.
    ctx.fillStyle = opts.paper?.grid ?? (opts.paper?.color && palette === DARK ? '#6f6f6f' : palette.grid);
    const lines = pattern === 'grid';
    if (!opts.pages) drawGrid(ctx, camera, view, lines);
    for (let i = 0; i < (opts.pages ?? 0); i++) drawGrid(ctx, camera, view, lines, pageRect(i));
    ctx.restore();
  }
  for (const obj of objects) {
    if (obj.id === opts.editingId) continue;
    if (!boundsIntersect(obj.bbox, view)) continue;
    drawObject(ctx, obj, opts.onImageLoad);
  }
  if (opts.draft) drawObject(ctx, opts.draft, opts.onImageLoad);
  ctx.restore();

  for (const obj of opts.selected) drawSelection(ctx, obj, camera);
  if (opts.marquee) {
    const m = opts.marquee;
    ctx.save();
    ctx.strokeStyle = palette.select;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(m.x * camera.zoom + camera.x, m.y * camera.zoom + camera.y, m.w * camera.zoom, m.h * camera.zoom);
    ctx.restore();
  }
}
