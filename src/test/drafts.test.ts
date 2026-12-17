import { describe, expect, it } from 'vitest';
import type { TextObject } from '../db/types';
import { applyDrafts } from '../lib/drafts';

const text = (id: string, value: string): TextObject => ({
  id, type: 'text', x: 0, y: 0, w: 10, h: 10, text: value, fontSize: 24, color: '#000000', fontFamily: 'f',
  bbox: { x: 0, y: 0, w: 10, h: 10 },
});

describe('applyDrafts', () => {
  it('puts back new and edited text that was never saved', () => {
    const drafts = [
      { object: text('b', 'new'), before: null },
      { object: text('a', 'two'), before: 'one' },
      { object: text('a', 'three'), before: 'two' },
    ];
    expect(applyDrafts([text('a', 'one')], drafts)).toEqual([text('a', 'three'), text('b', 'new')]);
  });

  it('changes nothing when the text was saved, changed or deleted since', () => {
    const stored = [text('a', 'saved')];
    expect(applyDrafts(stored, [{ object: text('a', 'saved'), before: null }])).toBe(stored);
    expect(applyDrafts(stored, [{ object: text('a', 'mine'), before: 'older' }])).toBe(stored);
    expect(applyDrafts(stored, [{ object: text('gone', 'mine'), before: 'older' }])).toBe(stored);
  });
});
