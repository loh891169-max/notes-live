import { describe, expect, it } from 'vitest';
import { recognizeShape } from '../canvas/shapes';
import type { StrokePoint } from '../db/types';

// Repeatable wobble, like a steady hand.
let seed = 1;
const wobble = (amount: number) => {
  seed = (seed * 16807) % 2147483647;
  return ((seed / 2147483647) * 2 - 1) * amount;
};

function path(corners: [number, number][], step = 4, noise = 2): StrokePoint[] {
  const points: StrokePoint[] = [];
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = corners[i - 1];
    const [bx, by] = corners[i];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / step);
    for (let k = 0; k < n; k++) points.push({ x: ax + ((bx - ax) * k) / n + wobble(noise), y: ay + ((by - ay) * k) / n + wobble(noise), p: 0.5 });
  }
  return points;
}

function oval(rx: number, ry: number, noise = 2, turn = 1): StrokePoint[] {
  return Array.from({ length: 80 }, (_, i) => {
    const a = (i / 79) * Math.PI * 2 * turn;
    return { x: 100 + Math.cos(a) * rx + wobble(noise), y: 100 + Math.sin(a) * ry + wobble(noise) };
  });
}

describe('recognizeShape', () => {
  it('straightens a wobbly line to its two ends', () => {
    const out = recognizeShape(path([[0, 0], [200, 30]]))!;
    expect(out).toHaveLength(2);
    expect(out[0].p).toBeCloseTo(0.5);
  });

  it('turns a rough square into an even square', () => {
    const out = recognizeShape(path([[0, 0], [100, 4], [104, 96], [2, 100], [0, 3]]))!;
    expect(out).toHaveLength(8);
    expect(out[1].x - out[0].x).toBeCloseTo(out[3].y - out[1].y);
  });

  it('keeps a long rectangle long', () => {
    const out = recognizeShape(path([[0, 0], [200, 0], [200, 80], [0, 80], [0, 2]]))!;
    expect(out).toHaveLength(8);
    expect(out[1].x - out[0].x).toBeGreaterThan(190);
    expect(out[3].y - out[1].y).toBeLessThan(90);
  });

  it('turns a rough circle into a round one', () => {
    const out = recognizeShape(oval(60, 55))!;
    expect(out.length).toBeGreaterThan(10);
    const r = out.map((q) => Math.hypot(q.x - 100, q.y - 100));
    expect(Math.max(...r) - Math.min(...r)).toBeLessThan(3);
  });

  it('leaves scribbles, open curves and zigzags alone', () => {
    expect(recognizeShape(path([[0, 0], [50, 80], [100, 0], [150, 80], [200, 0]]))).toBeNull();
    expect(recognizeShape(oval(60, 60, 2, 0.6))).toBeNull();
    expect(recognizeShape(path([[0, 0], [100, 0], [50, 100], [0, 0]]))).toBeNull();
    expect(recognizeShape(path([[0, 0], [200, 0], [100, 2], [200, 4]]))).toBeNull();
  });
});

/** A hand's slow drift plus quick jitter, `drift` and `jitter` in units, laid over a clean path. */
function shaky(points: StrokePoint[], drift: number, jitter: number): StrokePoint[] {
  const phase = wobble(Math.PI);
  return points.map((q, i) => ({
    ...q,
    x: q.x + Math.sin(i * 0.11 + phase) * drift + Math.sin(i * 0.37) * drift * 0.4 + wobble(jitter),
    y: q.y + Math.cos(i * 0.13 + phase) * drift + Math.sin(i * 0.29 + 1) * drift * 0.4 + wobble(jitter),
  }));
}

/** A loop that overshoots its start by `overshoot` radians, with a radius that swells and shrinks `lobes` times. */
function loop(r: number, swell: number, overshoot = 0, lobes = 2): StrokePoint[] {
  return Array.from({ length: 120 }, (_, i) => {
    const a = (i / 119) * (Math.PI * 2 + overshoot);
    const radius = r * (1 + swell * Math.sin(a * lobes + 0.5));
    return { x: 100 + Math.cos(a) * radius, y: 100 + Math.sin(a) * radius };
  });
}

/** Runs `check` on 25 different shakes, so one lucky wobble cannot pass a test. */
function eachShake(check: () => void) {
  for (let n = 1; n <= 25; n++) {
    seed = n * 7919;
    check();
  }
}

describe('recognizeShape on shaky hands', () => {
  it('straightens a line that bows and jitters', () =>
    eachShake(() => expect(recognizeShape(shaky(path([[0, 0], [300, 20]], 3, 0), 4, 3))).toHaveLength(2)));

  it('rounds a circle whose radius drifts and whose end overshoots the start', () =>
    eachShake(() => {
      const out = recognizeShape(shaky(loop(70, 0.06, 0.35), 3, 2.5))!;
      expect(out?.length).toBeGreaterThan(10);
      const r = out.map((q) => Math.hypot(q.x - 100, q.y - 100));
      expect(Math.max(...r) - Math.min(...r)).toBeLessThan(10);
    }));

  it('squares a square with bowed sides, jitter and an open corner', () =>
    eachShake(() => expect(recognizeShape(shaky(path([[0, 0], [120, 6], [116, 124], [-4, 118], [4, 10]], 3, 0), 4, 3))).toHaveLength(8)));

  it('tells a long thin rectangle from a long thin oval', () =>
    eachShake(() => {
      expect(recognizeShape(shaky(path([[0, 0], [240, 0], [240, 40], [0, 40], [0, 3]], 3, 0), 3, 2))).toHaveLength(8);
      expect(recognizeShape(shaky(oval(120, 20, 0), 2, 1.5))).toHaveLength(65);
    }));

  it('leaves strokes alone once they wiggle too much', () =>
    eachShake(() => {
      expect(recognizeShape(shaky(path([[0, 0], [300, 0]], 3, 0), 30, 4))).toBeNull();
      expect(recognizeShape(shaky(loop(70, 0.25, 0, 3), 8, 4))).toBeNull();
      expect(recognizeShape(shaky(path([[0, 0], [120, 0], [60, 110], [0, 0]], 3, 0), 3, 3))).toBeNull();
    }));
});

describe('recognizeShape on right-angled outlines', () => {
  const outlines: Record<string, [number, number][]> = {
    L: [[0, 0], [60, 0], [60, 100], [140, 100], [140, 160], [0, 160]],
    T: [[0, 0], [160, 0], [160, 50], [105, 50], [105, 160], [55, 160], [55, 50], [0, 50]],
    U: [[0, 0], [45, 0], [45, 90], [115, 90], [115, 0], [160, 0], [160, 140], [0, 140]],
    plus: [[55, 0], [105, 0], [105, 55], [160, 55], [160, 105], [105, 105], [105, 160], [55, 160], [55, 105], [0, 105], [0, 55], [55, 55]],
    'notched rectangle': [[0, 0], [150, 0], [150, 40], [190, 40], [190, 150], [0, 150]],
  };

  it.each(Object.keys(outlines))('squares up a shaky %s from wherever it is started', (name) =>
    eachShake(() => {
      const corners = outlines[name];
      const k = seed % corners.length;
      const [a, b] = [corners[k], corners[(k + 1) % corners.length]];
      // Starts and ends in the middle of a side.
      const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const out = recognizeShape(shaky(path([mid, ...corners.slice(k + 1), ...corners.slice(0, k + 1), mid], 3, 0), 2, 1.5))!;
      expect(out).toHaveLength(corners.length * 2);
      for (let i = 0; i < out.length; i += 2) expect(out[i].x === out[i + 1].x || out[i].y === out[i + 1].y).toBe(true);
      for (const [x, y] of corners) expect(Math.min(...out.map((q) => Math.hypot(q.x - x, q.y - y)))).toBeLessThan(10);
    }));

  it('lines up the two tops of a U', () => {
    const out = recognizeShape(path([[0, 0], [45, 0], [45, 90], [115, 90], [115, 6], [160, 6], [160, 140], [0, 140], [0, 0]]))!;
    expect(new Set(out.map((q) => q.y)).size).toBe(3);
  });

  it('does not turn slopes and curves into steps', () =>
    eachShake(() => {
      expect(recognizeShape(shaky(path([[0, 0], [140, 140], [0, 140], [0, 0]], 3, 0), 2, 1.5))).toBeNull();
      expect(recognizeShape(shaky(path([[0, 40], [80, 40], [80, 0], [150, 65], [80, 130], [80, 90], [0, 90], [0, 40]], 3, 0), 2, 1.5))).toBeNull();
      expect(recognizeShape(shaky(loop(70, 0.25, 0, 3), 2, 1.5))).toBeNull();
    }));
});
