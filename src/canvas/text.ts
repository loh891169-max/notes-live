let measureCtx: CanvasRenderingContext2D | null = null;

function ctx(): CanvasRenderingContext2D {
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d')!;
  }
  return measureCtx;
}

export const TEXT_LINE_HEIGHT = 1.3;

export function measureText(text: string, fontSize: number, fontFamily = 'Inter, system-ui, sans-serif') {
  const c = ctx();
  c.font = `${fontSize}px ${fontFamily}`;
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
