import { describe, expect, it } from 'vitest';
import { PAGE_GAP, PAGE_H, PAGE_W, clampToPage, offsetOntoPage, pageIndexAt, pageRect } from '../canvas/pages';

describe('A4 pages', () => {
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
