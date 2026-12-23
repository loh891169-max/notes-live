import { describe, expect, it } from 'vitest';
import {
  boundsOfObjects,
  boundsOfPoints,
  hitObject,
  makeShape,
  pinchPicture,
  resizeObject,
  simplifyPoints,
  splitStroke,
  zoomAt,
} from '../canvas/geometry';
import type { StrokeObject, StrokePoint } from '../db/types';

let counter = 0;
const makeId = () => `test-${counter++}`;

function line(from: number, to: number, step = 5): StrokePoint[] {
  const points: StrokePoint[] = [];
  for (let x = from; x <= to; x += step) points.push({ x, y: 0 });
  return points;
}

function stroke(points: StrokePoint[], width = 2): StrokeObject {
  return {
    id: 'stroke-1',
    type: 'stroke',
    points,
    color: '#123456',
    width,
    bbox: boundsOfPoints(points, width / 2 + 1),
  };
}

describe('pinchPicture', () => {
  it('moves what is under the fingers with them, zoomed and turned', () => {
    const before = { x: 30, y: -20, zoom: 0.5, angle: 0.3 };
    const from = { x: 100, y: 80 };
    const to = { x: 140, y: 60 };
    const after = pinchPicture(before, from, to, 2, Math.PI / 2);
    expect(after.zoom).toBeCloseTo(1, 6);
    expect(after.angle).toBeCloseTo(0.3 + Math.PI / 2, 6);
    // The point of the picture that is on screen at `at`.
    const under = (v: typeof before, at: typeof from) => {
      const [dx, dy] = [(at.x - v.x) / v.zoom, (at.y - v.y) / v.zoom];
      return [dx * Math.cos(v.angle) + dy * Math.sin(v.angle), dy * Math.cos(v.angle) - dx * Math.sin(v.angle)];
    };
    const [x, y] = under(before, from);
    expect(under(after, to)[0]).toBeCloseTo(x, 6);
    expect(under(after, to)[1]).toBeCloseTo(y, 6);
  });
});

describe('zoomAt', () => {
  it('keeps the world point under the cursor fixed', () => {
    const cam = { x: 120, y: 40, zoom: 1.5 };
    const screen = { x: 300, y: 220 };
    const worldBefore = { x: (screen.x - cam.x) / cam.zoom, y: (screen.y - cam.y) / cam.zoom };
    const next = zoomAt(cam, screen, 2);
    const worldAfter = { x: (screen.x - next.x) / next.zoom, y: (screen.y - next.y) / next.zoom };
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 6);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 6);
    expect(next.zoom).toBeCloseTo(3, 6);
  });

  it('clamps zoom to limits', () => {
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, 100).zoom).toBe(8);
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, 0.001).zoom).toBe(0.05);
  });
});

describe('simplifyPoints', () => {
  it('removes collinear points from a straight line', () => {
    const points = line(0, 100, 1);
    const simplified = simplifyPoints(points, 1);
    expect(simplified.length).toBeLessThan(points.length);
    expect(simplified[0]).toEqual(points[0]);
    expect(simplified[simplified.length - 1]).toEqual(points[points.length - 1]);
  });

  it('keeps corners', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
    ];
    expect(simplifyPoints(points, 0.5)).toHaveLength(3);
  });

  it('keeps a change in pressure on a straight line', () => {
    const points = line(0, 100, 10).map((pt) => ({ ...pt, p: pt.x === 50 ? 0.9 : 0.2 }));
    expect(simplifyPoints(points, 0.5, 5).map((pt) => pt.x)).toContain(50);
    const even = points.map((pt) => ({ ...pt, p: 0.2 }));
    expect(simplifyPoints(even, 0.5, 5)).toHaveLength(2);
  });
});

describe('splitStroke (pixel eraser)', () => {
  it('keeps changes in pressure in the ink that is left', () => {
    const original = stroke(line(0, 100).map((pt) => ({ ...pt, p: pt.x === 50 ? 0.9 : 0.2 })));
    const [left] = splitStroke(original, [{ x: 100, y: 0 }], 4, makeId);
    expect(left.points.find((pt) => pt.x === 50)?.p).toBe(0.9);
  });

  it('splits a stroke into two pieces and keeps its style', () => {
    const original = stroke(line(0, 100));
    const pieces = splitStroke(original, [{ x: 50, y: 0 }], 4, makeId);
    expect(pieces).toHaveLength(2);
    expect(pieces[0].points[0].x).toBe(0);
    expect(pieces[1].points[pieces[1].points.length - 1].x).toBe(100);
    for (const piece of pieces) {
      expect(piece.color).toBe(original.color);
      expect(piece.width).toBe(original.width);
      expect(piece.id).not.toBe(original.id);
    }
    expect(pieces[0].points.every((p) => Math.abs(p.x - 50) > 0)).toBe(true);
  });

  it('cuts a long segment that has no stored point under the eraser', () => {
    const original = stroke([{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    const pieces = splitStroke(original, [{ x: 50, y: -10 }, { x: 50, y: 10 }], 4, makeId);
    expect(pieces).toHaveLength(2);
    // Only the swept area goes: the cut ends sit right next to the eraser.
    expect(pieces[0].points[pieces[0].points.length - 1].x).toBeGreaterThan(40);
    expect(pieces[1].points[0].x).toBeLessThan(60);
  });

  it('keeps the sharp corners of a snapped square, which are doubled points', () => {
    const corners = [[0, 0], [100, 0], [100, 0], [100, 100], [100, 100], [0, 100], [0, 100], [0, 0]];
    const pieces = splitStroke(stroke(corners.map(([x, y]) => ({ x, y }))), [{ x: 50, y: 0 }], 4, makeId);
    expect(pieces[1].points.slice(1).map((p) => [p.x, p.y])).toEqual(corners.slice(1));
  });

  it('makes several cuts in one swipe', () => {
    const original = stroke(line(0, 100));
    const path = [
      { x: 25, y: 0 },
      { x: 25, y: 50 },
      { x: 75, y: 50 },
      { x: 75, y: 0 },
    ];
    expect(splitStroke(original, path, 4, makeId)).toHaveLength(3);
  });

  it('returns the original stroke untouched when the eraser misses', () => {
    const original = stroke(line(0, 100));
    const pieces = splitStroke(original, [{ x: 50, y: 200 }], 4, makeId);
    expect(pieces).toHaveLength(1);
    expect(pieces[0]).toBe(original);
  });

  it('removes the stroke completely when the eraser covers it', () => {
    const original = stroke([{ x: 0, y: 0 }, { x: 1, y: 0 }], 20);
    const pieces = splitStroke(original, [{ x: 0, y: 0 }, { x: 1, y: 0 }], 40, makeId);
    expect(pieces).toHaveLength(0);
  });

  it('erases near the end of a stroke', () => {
    const original = stroke(line(0, 100));
    const pieces = splitStroke(original, [{ x: 99, y: 0 }], 6, makeId);
    expect(pieces.length).toBeLessThanOrEqual(1);
    if (pieces.length === 1) {
      expect(pieces[0].points[pieces[0].points.length - 1].x).toBeLessThan(95);
    }
  });
});

describe('resizeObject', () => {
  it('keeps an arrow pointing the same way', () => {
    // Drawn from bottom-left to top-right.
    const arrow = makeShape('a', 'arrow', 0, 100, 100, -100, '#000', 'none', 2);
    const next = resizeObject(arrow, 'ne', { x: 202, y: -52 });
    expect([next.x, next.y, next.w, next.h]).toEqual([0, 100, 200, -150]);
  });

  it('does not jump when a handle is dragged nowhere', () => {
    const rect = makeShape('r', 'rect', 10, 10, 50, 40, '#000', 'none', 4);
    const { x, y, w, h } = rect.bbox;
    expect(resizeObject(rect, 'se', { x: x + w, y: y + h })).toEqual(rect);
  });
});

describe('hit testing', () => {
  it('hits a stroke on its ink and misses outside the tolerance', () => {
    const s = stroke(line(0, 100));
    expect(hitObject(s, { x: 50, y: 0 }, 1)).toBe(true);
    expect(hitObject(s, { x: 50, y: 2 }, 0.5)).toBe(false);
    expect(hitObject(s, { x: 50, y: 2 }, 3)).toBe(true);
  });

  it('hits text anywhere in its box', () => {
    const text = {
      id: 't',
      type: 'text' as const,
      x: 10,
      y: 10,
      w: 100,
      h: 30,
      text: 'hello',
      fontSize: 20,
      color: '#000',
      fontFamily: 'sans-serif',
      bbox: { x: 10, y: 10, w: 100, h: 30 },
    };
    expect(hitObject(text, { x: 20, y: 20 }, 0)).toBe(true);
    expect(hitObject(text, { x: 200, y: 20 }, 0)).toBe(false);
  });
});

describe('bounds', () => {
  it('unions object bounds', () => {
    const a = stroke([{ x: 0, y: 0 }, { x: 10, y: 10 }]);
    const b = stroke([{ x: 50, y: 20 }, { x: 60, y: 30 }]);
    const bbox = boundsOfObjects([a, b]);
    expect(bbox).not.toBeNull();
    expect(bbox!.x).toBeLessThanOrEqual(0);
    expect(bbox!.x + bbox!.w).toBeGreaterThanOrEqual(60);
  });
});
