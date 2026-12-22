import { afterEach, expect, it, vi } from 'vitest';
import { pageRect, setPageSize } from '../canvas/pages';
import { renderScene } from '../canvas/renderer';
import { PAGE_SIZES, type PageSize } from '../db/types';

afterEach(() => {
  setPageSize('a4');
  vi.unstubAllGlobals();
});

it.each(Object.keys(PAGE_SIZES) as PageSize[])('dots are centred on every %s page', (size) => {
  vi.stubGlobal('Path2D', class { rect() {} });
  setPageSize(size);
  const dots: { x: number; y: number }[] = [];
  const ctx = new Proxy({} as CanvasRenderingContext2D, {
    get: (_, key) => (key === 'arc' ? (x: number, y: number) => dots.push({ x, y }) : () => {}),
    set: () => true,
  });
  // At 200% the half-pixel margins land on whole pixels, so rounding cannot hide an offset.
  const zoom = 2;
  renderScene(ctx, [], { x: 0, y: 0, zoom }, { width: 4000, height: 8000, dpr: 1, selected: [], pages: 2, paper: { pattern: 'dots' } });
  for (const { x, y, w, h } of [pageRect(0), pageRect(1)]) {
    const on = dots.filter((d) => d.y > y * zoom && d.y < (y + h) * zoom);
    const xs = on.map((d) => d.x);
    const ys = on.map((d) => d.y);
    const left = Math.min(...xs) - x * zoom;
    const top = Math.min(...ys) - y * zoom;
    expect(left).toBe((x + w) * zoom - Math.max(...xs));
    expect(top).toBe((y + h) * zoom - Math.max(...ys));
    expect(Math.min(left, top)).toBeGreaterThanOrEqual(13 * zoom);
  }
});
