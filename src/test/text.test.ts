import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SceneObject, TextObject } from '../db/types';
import { TEXT_FONT, withTextFont } from '../canvas/text';

const box = (fontFamily: string): TextObject => ({
  id: fontFamily,
  type: 'text',
  x: 5,
  y: 7,
  w: 1,
  h: 1,
  text: 'ab\nabcd',
  fontSize: 10,
  color: '#000',
  fontFamily,
  bbox: { x: 5, y: 7, w: 1, h: 1 },
});

describe('text font', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('switches old text boxes to the current font and measures them again', () => {
    // 10px a letter, so the widest line sets the width.
    const getContext = () => ({ font: '', measureText: (s: string) => ({ width: s.length * 10 }) });
    vi.stubGlobal('document', { createElement: () => ({ getContext }) });
    const current = box(TEXT_FONT);
    const [old, kept] = withTextFont([box('Inter, system-ui, sans-serif'), current]) as TextObject[];
    expect(old).toMatchObject({ fontFamily: TEXT_FONT, w: 40, h: 26, bbox: { x: 5, y: 7, w: 40, h: 26 } });
    expect(kept).toBe(current);
  });

  it('returns the same list when nothing needs changing', () => {
    const objects: SceneObject[] = [box(TEXT_FONT)];
    expect(withTextFont(objects)).toBe(objects);
  });
});
