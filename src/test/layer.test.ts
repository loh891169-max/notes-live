import { describe, expect, it } from 'vitest';
import { changedObjects, snapCamera } from '../canvas/layer';
import type { SceneObject } from '../db/types';

const object = (id: string) => ({ id }) as SceneObject;
const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(object);

describe('changedObjects', () => {
  it('finds what was added, removed or replaced, anywhere in the list', () => {
    const b2 = object('b');
    expect(changedObjects([a, b], [a, b, c])).toEqual([c]);
    expect(changedObjects([a, b, c], [a, c])).toEqual([b]);
    expect(changedObjects([a, b, c], [a, b2, d, c])).toEqual([b, b2, d]);
    expect(changedObjects([a, b], [])).toEqual([a, b]);
    expect(changedObjects([a, b], [a, b])).toEqual([]);
  });
});

describe('snapCamera', () => {
  it('moves by whole device pixels only', () => {
    expect(snapCamera({ x: 10.3, y: -4.8, zoom: 1.7 }, 2)).toEqual({ x: 10.5, y: -5, zoom: 1.7 });
  });
});
