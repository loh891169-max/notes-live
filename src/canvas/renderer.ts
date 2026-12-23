import { INK_COLORS, type Bounds, type Camera, type Paper, type SceneObject, type ShapeObject, type StrokeObject, type TextObject, type ImageObject } from '../db/types';
import { boundsOfObjects, boundsOfPoints } from './geometry';
import { getImage } from './images';
import { pageRect } from './pages';
import { fontFor, TEXT_LINE_HEIGHT } from './text';

export interface RenderOptions {
  width: number;
  height: number;
  dpr: number;
  selected: SceneObject[];
  draft?: SceneObject | null;
  onImageLoad?: () => void;
  showGrid?: boolean;
  dark?: boolean;
  paper?: Paper;
  /** Drag-to-select rectangle, in world units. */
  marquee?: { x: number; y: number; w: number; h: number };
  /** Set for A4 notebooks: draw this many pages and clip content to them. */
  pages?: number;
  /** Adds the objects to what is already drawn, without clearing it or drawing the page. */
  onTop?: boolean;
  /** Draws only this part of the screen, in CSS pixels. */
  region?: Bounds;
}

/** Points added to a stroke change only its last four pieces: the width looks three points ahead, the curve one more. */
const TAIL = 4;
/** `settled` is the path before those pieces and where it ends, so a stroke being drawn goes on from there. */
type Settled = { path: Path2D; next: number; x: number; y: number; rad: number };
const pathCache = new WeakMap<SceneObject, { count: number; path: Path2D; settled?: Settled }>();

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

/** Pencil ink follows pressure. */
function inkWidth(stroke: StrokeObject, p: number | undefined): number {
  if (p === undefined) return stroke.width;
  return Math.max(0.5, stroke.width * (0.45 + p * 0.9));
}

/**
 * The stroke as one shape to fill: curved edges beside the smoothed line, so it stays smooth at
 * any zoom, and short pieces rounded by discs at sharp turns. Filled once, so the width changes
 * smoothly and no edge is drawn twice.
 */
function inkPath(stroke: StrokeObject): Path2D {
  // Points are appended in place while drawing, so the cached path is only whole
  // for the point count it was built from.
  const cached = pathCache.get(stroke);
  if (cached && cached.count === stroke.points.length) return cached.path;
  const pts = stroke.points;
  let settled = cached && cached.count < pts.length ? cached.settled : undefined;
  const from = settled?.next ?? 0;
  // Pencil pressure is noisy sample to sample: average a few neighbours so the edge stays smooth.
  const radii = pts.slice(from).map((_, i) => {
    const near = pts.slice(Math.max(0, from + i - 3), from + i + 4).map((pt) => inkWidth(stroke, pt.p) / 2);
    return near.reduce((a, b) => a + b) / near.length;
  });
  const r = (i: number) => radii[i - from];
  const path = new Path2D(settled?.path);
  const disc = (x: number, y: number, rad: number) => {
    path.moveTo(x + rad, y);
    path.arc(x, y, rad, 0, Math.PI * 2);
  };
  let { x, y, rad } = settled ?? { x: pts[0].x, y: pts[0].y, rad: r(0) };
  if (!settled) disc(x, y, rad);
  for (let i = settled?.next ?? 1; i < pts.length; i++) {
    // Only once points were added, so finished strokes keep one path, not two.
    if (cached && i === pts.length - TAIL) settled = { path: new Path2D(path), next: i, x, y, rad };
    // The curve runs from the last midpoint to the next, bending through point i.
    const last = i === pts.length - 1;
    const [cx, cy] = [pts[i].x, pts[i].y];
    const ex = last ? cx : (cx + pts[i + 1].x) / 2;
    const ey = last ? cy : (cy + pts[i + 1].y) / 2;
    const er = last ? r(i) : (r(i) + r(i + 1)) / 2;
    const [ax, ay, bx, by] = [cx - x, cy - y, ex - cx, ey - cy];
    const [la, lb] = [Math.hypot(ax, ay), Math.hypot(bx, by)];
    const cos = (ax * bx + ay * by) / (la * lb);
    const sin = Math.abs(ax * by - ay * bx) / (la * lb);
    // The tightest bend in this piece: ink wider than that would fold over on the inside.
    const bend = (2 * Math.min(la, lb) ** 3 * ((1 + cos) / 2) ** 1.5) / (la * lb * sin);
    if (cos > 0 && Math.max(rad, er) < bend * 0.8) {
      // Both edges as curves beside the middle one, so the ink stays smooth at any zoom.
      const [n0x, n0y, n1x, n1y] = [-ay / la, ax / la, -by / lb, bx / lb];
      // An edge's control point is where its start and end tangents meet.
      const k = (rad + er) / 2 / (1 + cos);
      const [mx, my] = [(n0x + n1x) * k, (n0y + n1y) * k];
      // Wound like the pieces below, so the nonzero fill joins them.
      path.moveTo(x - n0x * rad, y - n0y * rad);
      path.quadraticCurveTo(cx - mx, cy - my, ex - n1x * er, ey - n1y * er);
      path.lineTo(ex + n1x * er, ey + n1y * er);
      path.quadraticCurveTo(cx + mx, cy + my, x + n0x * rad, y + n0y * rad);
      path.closePath();
      // No disc: the next curved piece starts with the same direction and width.
      [x, y, rad] = [ex, ey, er];
      continue;
    }
    // Sharp turns, and the straight last piece: short straight pieces, rounded by a disc at each.
    disc(x, y, rad);
    const steps = Math.min(32, Math.max(1, Math.ceil((Math.hypot(cx - x, cy - y) + Math.hypot(ex - cx, ey - cy)) / 0.5)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const nx = (1 - t) ** 2 * x + 2 * (1 - t) * t * cx + t * t * ex;
      const ny = (1 - t) ** 2 * y + 2 * (1 - t) * t * cy + t * t * ey;
      const nr = rad + (er - rad) / (steps - s + 1);
      const len = Math.hypot(nx - x, ny - y);
      if (len > 0) {
        // Wound the same way as arc(), so the nonzero fill joins them instead of cutting holes.
        const [ux, uy] = [-(ny - y) / len, (nx - x) / len];
        path.moveTo(x - ux * rad, y - uy * rad);
        path.lineTo(nx - ux * nr, ny - uy * nr);
        path.lineTo(nx + ux * nr, ny + uy * nr);
        path.lineTo(x + ux * rad, y + uy * rad);
        path.closePath();
      }
      disc(nx, ny, nr);
      [x, y, rad] = [nx, ny, nr];
    }
  }
  pathCache.set(stroke, { count: pts.length, path, settled });
  return path;
}

/** Below this many pixels wide, ink looks the same as a plain line, which draws many times faster. */
const THIN = 1.5;

/** `scale` is device pixels per world unit. */
function drawStroke(ctx: CanvasRenderingContext2D, stroke: StrokeObject, scale: number) {
  if (stroke.width * scale < THIN) return drawThinStroke(ctx, stroke, scale);
  ctx.fillStyle = inkFor(stroke.color, palette === DARK);
  ctx.fill(inkPath(stroke));
}

function drawThinStroke(ctx: CanvasRenderingContext2D, stroke: StrokeObject, scale: number) {
  const pts = stroke.points;
  let width = 0;
  for (const pt of pts) width += inkWidth(stroke, pt.p);
  ctx.strokeStyle = inkFor(stroke.color, palette === DARK);
  ctx.lineWidth = width / pts.length;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let { x, y } = pts[0];
  ctx.moveTo(x, y);
  for (let i = 1; i < pts.length - 1; i++) {
    // Points within a pixel of the last one add nothing.
    if (Math.abs(pts[i].x - x) + Math.abs(pts[i].y - y) < 1 / scale) continue;
    ({ x, y } = pts[i]);
    ctx.lineTo(x, y);
  }
  const end = pts[pts.length - 1];
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
}

/** From this many points on, filling the whole stroke in each frame costs more than keeping its picture. */
const LONG = 300;

/** The stroke being drawn, kept as a picture so each frame fills only around its new end: filling a long one whole is slow. */
const wet = { canvas: null as HTMLCanvasElement | null, stroke: null as StrokeObject | null, count: 0, look: '' };

function drawDraftStroke(ctx: CanvasRenderingContext2D, stroke: StrokeObject, { x, y, zoom }: Camera, dpr: number) {
  const { width, height } = ctx.canvas;
  const color = inkFor(stroke.color, palette === DARK);
  const look = [width, height, x, y, zoom, dpr, color].join();
  const canvas = (wet.canvas ??= document.createElement('canvas'));
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  let [x1, y1, x2, y2] = [0, 0, width, height];
  if (wet.stroke === stroke && wet.look === look && wet.count <= stroke.points.length) {
    const b = boundsOfPoints(stroke.points.slice(Math.max(0, wet.count - TAIL - 1)), stroke.width / 2 + overhang(stroke));
    // Whole pixels, and many more than ink's soft edge: WebKit draws a few pixels wrong in a tighter box.
    x1 = Math.floor((b.x * zoom + x) * dpr) - 64;
    y1 = Math.floor((b.y * zoom + y) * dpr) - 64;
    x2 = Math.ceil(((b.x + b.w) * zoom + x) * dpr) + 64;
    y2 = Math.ceil(((b.y + b.h) * zoom + y) * dpr) + 64;
  }
  const ink = canvas.getContext('2d')!;
  ink.save();
  ink.beginPath();
  ink.rect(x1, y1, x2 - x1, y2 - y1);
  ink.clip();
  ink.clearRect(x1, y1, x2 - x1, y2 - y1);
  ink.setTransform(zoom * dpr, 0, 0, zoom * dpr, x * dpr, y * dpr);
  ink.fillStyle = color;
  ink.fill(inkPath(stroke));
  ink.restore();
  Object.assign(wet, { stroke, count: stroke.points.length, look });
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();
}

const arrowHead = (shape: ShapeObject) => Math.max(10, shape.strokeWidth * 3.5);

/** How far an object may be drawn outside its bbox: pressed ink, arrow heads and tall letters. */
export function overhang(o: SceneObject): number {
  if (o.type === 'stroke') return o.width * 0.2;
  if (o.type === 'text') return o.fontSize * 0.3;
  return o.type === 'shape' && o.shape === 'arrow' ? arrowHead(o) : 0;
}

function touches(o: SceneObject, view: Bounds): boolean {
  const { x, y, w, h } = o.bbox;
  const pad = overhang(o);
  return x - pad <= view.x + view.w && x + w + pad >= view.x && y - pad <= view.y + view.h && y + h + pad >= view.y;
}

/** The part of the world that `region` of the screen shows. */
function worldBounds(region: Bounds, { x, y, zoom }: Camera): Bounds {
  return { x: (region.x - x) / zoom, y: (region.y - y) / zoom, w: region.w / zoom, h: region.h / zoom };
}

export function inView(objects: SceneObject[], camera: Camera, { width, height }: { width: number; height: number }): SceneObject[] {
  const view = worldBounds({ x: 0, y: 0, w: width, h: height }, camera);
  return objects.filter((o) => touches(o, view));
}

function drawShape(ctx: CanvasRenderingContext2D, shape: ShapeObject) {
  ctx.lineWidth = shape.strokeWidth;
  ctx.strokeStyle = inkFor(shape.stroke, palette === DARK);
  // Was left set by pen strokes drawn before; set here now strokes are filled.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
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
  const head = arrowHead(shape);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 7), y2 - head * Math.sin(angle - Math.PI / 7));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 7), y2 - head * Math.sin(angle + Math.PI / 7));
  ctx.stroke();
}

function drawText(ctx: CanvasRenderingContext2D, text: TextObject) {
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
  image: ImageObject,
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

function drawObject(ctx: CanvasRenderingContext2D, obj: SceneObject, scale: number, onImageLoad?: () => void) {
  switch (obj.type) {
    case 'stroke':
      drawStroke(ctx, obj, scale);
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
function drawGrid(ctx: CanvasRenderingContext2D, camera: Camera, dpr: number, view: Bounds, lines: boolean, page?: Bounds) {
  // Fixed spacing on the paper, so zooming in only spreads the dots; far out, skip some so they don't merge.
  let step = 26;
  while (step * camera.zoom < 10) step *= 2;
  const area = page ?? view;
  const left = Math.max(area.x, view.x);
  const top = Math.max(area.y, view.y);
  const right = Math.min(area.x + area.w, view.x + view.w);
  const bottom = Math.min(area.y + area.h, view.y + view.h);
  if (left >= right || top >= bottom) return;
  // Each page centres its own grid, with margins of half a step to a step so no dots hug the edge.
  const ox = page ? page.x + ((page.w % step) + step) / 2 : 0;
  const oy = page ? page.y + ((page.h % step) + step) / 2 : 0;
  const startX = ox + (Math.floor((left - ox) / step) + 1) * step;
  const startY = oy + (Math.floor((top - oy) / step) + 1) * step;
  // Whole device pixels, so the grid shifts with a pan exactly as the kept picture does.
  const sx = (x: number) => Math.round((x * camera.zoom + camera.x) * dpr) / dpr;
  const sy = (y: number) => Math.round((y * camera.zoom + camera.y) * dpr) / dpr;
  const size = Math.max(1, Math.round(camera.zoom * 0.85));
  if (lines) {
    for (let x = startX; x < right; x += step) ctx.fillRect(sx(x), sy(top), size, sy(bottom) - sy(top));
    for (let y = startY; y < bottom; y += step) ctx.fillRect(sx(left), sy(y), sx(right) - sx(left), size);
    return;
  }
  const r = Math.max(0.75, camera.zoom * 0.85);
  // Packed dots are tiny, so squares look the same, and there are thousands: circles took a whole frame.
  const packed = step * camera.zoom < 24;
  ctx.beginPath();
  for (let x = startX; x < right; x += step) {
    for (let y = startY; y < bottom; y += step) {
      if (packed) {
        ctx.fillRect(sx(x) - r, sy(y) - r, 2 * r, 2 * r);
      } else {
        ctx.moveTo(sx(x) + r, sy(y));
        ctx.arc(sx(x), sy(y), r, 0, Math.PI * 2);
      }
    }
  }
  ctx.fill();
}

function drawSelection(ctx: CanvasRenderingContext2D, b: Bounds, camera: Camera, handles: boolean) {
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
  if (handles) {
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
  const region = opts.region ?? { x: 0, y: 0, w: width, h: height };
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  if (opts.region) {
    ctx.beginPath();
    ctx.rect(region.x, region.y, region.w, region.h);
    ctx.clip();
  }
  if (!opts.onTop) {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = opts.pages ? (opts.dark ? DARK : LIGHT).desk : background;
    ctx.fillRect(0, 0, width, height);
  }

  const view = worldBounds(region, camera);
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);
  if (opts.pages) {
    const sheets = new Path2D();
    for (let i = 0; i < opts.pages; i++) {
      const page = pageRect(i);
      sheets.rect(page.x, page.y, page.w, page.h);
    }
    if (!opts.onTop) {
      ctx.fillStyle = background;
      ctx.fill(sheets);
      ctx.strokeStyle = palette.edge;
      ctx.lineWidth = 1 / camera.zoom;
      ctx.stroke(sheets);
    }
    ctx.clip(sheets);
  }
  if (!opts.onTop && opts.showGrid !== false && pattern !== 'plain') {
    ctx.save();
    // In screen pixels, so dots and lines stay sharp.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The dark theme's grey is too faint on a chosen dark background.
    ctx.fillStyle = opts.paper?.grid ?? (opts.paper?.color && palette === DARK ? '#6f6f6f' : palette.grid);
    const lines = pattern === 'grid';
    // A little more than the region, for dots that reach into it.
    const pad = 1 + 2 / camera.zoom;
    const around = { x: view.x - pad, y: view.y - pad, w: view.w + 2 * pad, h: view.h + 2 * pad };
    if (!opts.pages) drawGrid(ctx, camera, dpr, around, lines);
    for (let i = 0; i < (opts.pages ?? 0); i++) drawGrid(ctx, camera, dpr, around, lines, pageRect(i));
    ctx.restore();
  }
  const scale = camera.zoom * dpr;
  for (const obj of objects) if (touches(obj, view)) drawObject(ctx, obj, scale, opts.onImageLoad);
  const { draft } = opts;
  if (draft?.type === 'stroke' && draft.points.length >= LONG && draft.width * scale >= THIN) drawDraftStroke(ctx, draft, camera, dpr);
  else if (draft) drawObject(ctx, draft, scale, opts.onImageLoad);
  ctx.restore();

  const box = boundsOfObjects(opts.selected);
  if (opts.selected.length > 1) for (const obj of opts.selected) drawSelection(ctx, obj.bbox, camera, false);
  if (box) drawSelection(ctx, box, camera, true);
  if (opts.marquee) {
    const m = opts.marquee;
    ctx.save();
    ctx.strokeStyle = palette.select;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(m.x * camera.zoom + camera.x, m.y * camera.zoom + camera.y, m.w * camera.zoom, m.h * camera.zoom);
    ctx.restore();
  }
}
