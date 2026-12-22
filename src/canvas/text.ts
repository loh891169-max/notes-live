import type { SceneObject } from '../db/types';

let measureCtx: CanvasRenderingContext2D | null = null;

function ctx(): CanvasRenderingContext2D {
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d')!;
  }
  return measureCtx;
}

export const TEXT_LINE_HEIGHT = 1.3;
/** Bundled with the app (see main.tsx), so every device draws the same font. */
export const TEXT_FONT = "'Instrument Sans Variable', system-ui, sans-serif";

export function measureText(text: string, fontSize: number, fontFamily = TEXT_FONT) {
  const c = ctx();
  c.font = fontFor(fontSize, fontFamily);
  const lines = text.split('\n');
  let width = 0;
  for (const line of lines) width = Math.max(width, c.measureText(line).width);
  return {
    w: Math.max(width, fontSize * 0.5),
    h: Math.max(lines.length, 1) * fontSize * TEXT_LINE_HEIGHT,
  };
}

export function fontFor(fontSize: number, fontFamily: string): string {
  return `${fontSize}px ${fontFamily}`;
}

/** Text boxes saved with an older font, switched to TEXT_FONT and measured again. Measure after the font has loaded. */
export function withTextFont(objects: SceneObject[]): SceneObject[] {
  if (!objects.some((o) => o.type === 'text' && o.fontFamily !== TEXT_FONT)) return objects;
  return objects.map((o) => {
    if (o.type !== 'text' || o.fontFamily === TEXT_FONT) return o;
    const { w, h } = measureText(o.text, o.fontSize);
    return { ...o, fontFamily: TEXT_FONT, w, h, bbox: { x: o.x, y: o.y, w, h } };
  });
}
