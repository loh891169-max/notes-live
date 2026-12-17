import { describe, expect, it } from 'vitest';
import { PAGE_GAP, PAGE_H, removePage } from '../canvas/pages';
import type { SceneObject } from '../db/types';
import { remapBackup } from '../lib/backup';
import { buildPdf } from '../lib/pdf';

const image = (id: string, y: number): SceneObject => ({
  id, type: 'image', x: 0, y, w: 10, h: 10, assetId: 'a1', bbox: { x: 0, y, w: 10, h: 10 },
});

describe('removePage', () => {
  it('drops that page and moves later pages up', () => {
    const step = PAGE_H + PAGE_GAP;
    const left = removePage([image('a', 5), image('b', step + 5), image('c', 2 * step + 5)], 1);
    expect(left.map((o) => [o.id, o.bbox.y])).toEqual([['a', 5], ['c', step + 5]]);
  });
});

describe('remapBackup', () => {
  const backup = {
    format: 'notes-live',
    version: 1,
    notebook: { id: 'notebook-1', title: 't', thumbnail: 'https://example.com/x.png' },
    scene: { notebookId: 'notebook-1', objects: [image('i', 0)] },
    assets: [{ id: 'a1', mime: 'image/png', w: 1, h: 1, data: '' }],
  };

  it('gives the notebook and its images new ids', () => {
    let n = 0;
    const out = remapBackup(backup, () => `new${n++}`);
    expect(out.notebook.id).toBe('new0');
    expect(out.scene!.notebookId).toBe('new0');
    expect(out.assets[0].id).toBe('new1');
    expect(out.scene!.objects[0]).toMatchObject({ assetId: 'new1' });
    expect(out.notebook.thumbnail).toBeUndefined();
  });

  it('rejects other files', () => {
    expect(() => remapBackup({ format: 'else' })).toThrow();
    expect(() => remapBackup(null)).toThrow();
  });
});

describe('buildPdf', () => {
  it('writes one page per image with correct xref offsets', () => {
    const jpeg = new Uint8Array([1, 2, 3]);
    const text = new TextDecoder('latin1').decode(buildPdf([{ jpeg, w: 1, h: 1 }, { jpeg, w: 1, h: 1 }]));
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
    const offsets = [...text.matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
    offsets.forEach((at, i) => expect(text.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
});
