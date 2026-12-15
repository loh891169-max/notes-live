// Canvas rasterization of page content (shared by editor + PDF export).
// All coordinates are page points; callers pre-scale the context.

import { getStroke } from 'perfect-freehand';
import type { PageContent, Stroke, TextItem } from './page-model';

export const PEN_STYLE = {
  size: 2.4, // pt nib size (pen = thin)
  thinning: 0.55,
  smoothing: 0.45,
  streamline: 0.25,
  last: true
};

export const HIGHLIGHTER_STYLE = {
  size: 16, // pt — wide flat marker
  thinning: 0,
  smoothing: 0.5,
  streamline: 0.2,
  simulatePressure: false,
  last: true
};

export const HIGHLIGHTER_ALPHA = 0.35;

function outlineFor(stroke: Stroke): number[][] {
  const pts = stroke.points.map((pt) => [pt.x, pt.y, pt.p]);
  if (pts.length === 1) {
    // Dots: perfect-freehand needs >=2 points; emit a small square.
    const [x, y] = pts[0];
    const s = stroke.tool === 'pen' ? PEN_STYLE.size : HIGHLIGHTER_STYLE.size;
    return [[x - s / 2, y - s / 2], [x + s / 2, y - s / 2], [x + s / 2, y + s / 2], [x - s / 2, y + s / 2]];
  }
  return getStroke(pts as [number, number, number][], stroke.tool === 'pen' ? PEN_STYLE : HIGHLIGHTER_STYLE);
}

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke): void {
  const outline = outlineFor(stroke);
  if (!outline.length) return;
  ctx.save();
  if (stroke.tool === 'highlighter') {
    ctx.globalAlpha = HIGHLIGHTER_ALPHA;
    ctx.globalCompositeOperation = 'multiply'; // marker look on white paper
  }
  ctx.fillStyle = stroke.color;
  ctx.beginPath();
  // perfect-freehand returns a quadratic-curve outline via move/quad commands
  const [first, ...rest] = outline;
  ctx.moveTo(first[0], first[1]);
  for (const seg of rest) ctx.lineTo(seg[0], seg[1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export function drawTextItem(ctx: CanvasRenderingContext2D, item: TextItem): void {
  ctx.save();
  ctx.fillStyle = item.color;
  ctx.font = `${item.size}px ${FONT_STACK}`;
  ctx.textBaseline = 'top';
  const lineHeight = item.size * 1.35;
  const lines = item.text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], item.x, item.y + i * lineHeight);
  }
  ctx.restore();
}

export function renderPageContent(ctx: CanvasRenderingContext2D, content: PageContent): void {
  for (const s of content.strokes) drawStroke(ctx, s);
  for (const t of content.texts) drawTextItem(ctx, t);
}
