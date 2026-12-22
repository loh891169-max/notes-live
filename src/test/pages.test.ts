import { describe, expect, it } from 'vitest';
import { PAGE_GAP, PAGE_H, PAGE_W, clampToPage, offsetOntoPage, pageIndexAt, pageCamera, pageMiddleOnScreen, pageRect, refitCamera, setPageSize } from '../canvas/pages';

describe('A4 pages', () => {
  it('stays whole and centred when the screen turns or is shared', () => {
    const [wide, tall, slim] = [{ w: 1194, h: 778 }, { w: 834, h: 1138 }, { w: 320, h: 1138 }];
    for (const to of [tall, slim]) {
      const cam = refitCamera(pageCamera(0, wide.w), wide, to, false);
      expect(cam.zoom).toBeCloseTo(pageCamera(0, to.w).zoom);
      expect(cam.x).toBeCloseTo(pageCamera(0, to.w).x);
      expect(cam.y).toBeCloseTo(76);
    }
    // Zoomed to fill the wide screen: still whole on the tall one.
    const filled = refitCamera(pageCamera(0, wide.w, 1.45), wide, tall, false);
    expect(filled.x).toBeGreaterThanOrEqual(0);
    expect(filled.x + PAGE_W * filled.zoom).toBeLessThanOrEqual(tall.w);
    // Without pages the middle stays, at the same zoom.
    expect(refitCamera({ x: 597, y: 389, zoom: 2 }, wide, slim, true)).toEqual({ x: 160, y: 569, zoom: 2 });
  });

  it('centres on the part of the first page that is on screen', () => {
    const view = { left: 0, top: 50, right: 1000, bottom: 750 }; // canvas below a 50px top bar
    // Whole page fits at half zoom: its own middle.
    expect(pageMiddleOnScreen(0, { x: 100, y: 0, zoom: 0.5 }, view)).toEqual({ x: 100 + PAGE_W / 4, y: 50 + PAGE_H / 4 });
    // Page runs off the bottom: the middle of the visible part.
    expect(pageMiddleOnScreen(0, { x: 103, y: 76, zoom: 1 }, view)).toEqual({ x: 500, y: (126 + 750) / 2 });
  });

  it('finds the page under a point and rejects the desk and gaps', () => {
    expect(pageIndexAt({ x: 10, y: 10 }, 2)).toBe(0);
    expect(pageIndexAt({ x: 10, y: pageRect(1).y + 1 }, 2)).toBe(1);
    expect(pageIndexAt({ x: -1, y: 10 }, 2)).toBe(-1);
    expect(pageIndexAt({ x: 10, y: PAGE_H + PAGE_GAP / 2 }, 2)).toBe(-1);
    expect(pageIndexAt({ x: 10, y: pageRect(1).y + 1 }, 1)).toBe(-1);
  });

  it('clamps a point to its page', () => {
    expect(clampToPage({ x: 5000, y: 5000 }, 0)).toEqual({ x: PAGE_W, y: PAGE_H });
  });

  it('pulls a box back onto the nearest page', () => {
    expect(offsetOntoPage({ x: 900, y: 10, w: 100, h: 50 }, 2)).toEqual({ x: PAGE_W - 1000, y: 0 });
    expect(offsetOntoPage({ x: 10, y: PAGE_H - 4, w: 100, h: 50 }, 2)).toEqual({ x: 0, y: pageRect(1).y - (PAGE_H - 4) });
    expect(offsetOntoPage({ x: 10, y: 10, w: 100, h: 50 }, 1)).toEqual({ x: 0, y: 0 });
  });
});

describe('setPageSize', () => {
  it('sizes pages for the open notebook, and falls back to A4', () => {
    setPageSize('slide');
    expect(pageRect(1)).toEqual({ x: 0, y: 720 + PAGE_GAP, w: 1280, h: 720 });
    setPageSize('nonsense' as never);
    expect(pageRect(0)).toEqual({ x: 0, y: 0, w: 794, h: 1123 });
  });
});
