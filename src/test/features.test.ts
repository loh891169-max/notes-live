import { describe, expect, it } from 'vitest';
import { recolorStrokes } from '../canvas/ink';
import { onDark } from '../canvas/renderer';
import { PAGE_GAP, PAGE_H, removePage } from '../canvas/pages';
import type { SceneObject } from '../db/types';
import { remapBackup } from '../lib/backup';
import { buildPdf } from '../lib/pdf';
import { contentHash } from '../lib/sync';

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

  it('keeps the page look but drops values that are not plain colours', () => {
    const paper = (value: unknown) => remapBackup({ ...backup, notebook: { ...backup.notebook, paper: value } }).notebook.paper;
    expect(paper({ pattern: 'grid', color: '#112233', grid: 'url(x)' })).toEqual({ pattern: 'grid', color: '#112233' });
    expect(paper({ pattern: 'other' })).toBeUndefined();
    expect(paper(undefined)).toBeUndefined();
  });

  it('rejects other files', () => {
    expect(() => remapBackup({ format: 'else' })).toThrow();
    expect(() => remapBackup(null)).toThrow();
  });

  it('rejects damaged objects, which would stop the page from drawing', () => {
    const bbox = { x: 0, y: 0, w: 1, h: 1 };
    const load = (object: unknown) => () => remapBackup({ ...backup, scene: { ...backup.scene, objects: [object] } });
    expect(load({ id: 's', type: 'stroke', points: [{ x: 0, y: 0 }], bbox })).not.toThrow();
    expect(load({ id: 's', type: 'stroke', points: [], bbox })).toThrow();
    expect(load({ id: 's', type: 'stroke', points: [null], bbox })).toThrow();
    expect(load({ id: 's', type: 'stroke', points: [{ x: 0, y: 0 }], bbox: { x: 0 } })).toThrow();
    expect(load({ id: 't', type: 'text', bbox })).toThrow();
  });
});

describe('recolorStrokes', () => {
  const bbox = { x: 0, y: 0, w: 1, h: 1 };
  const objects = [
    { id: 'p', type: 'stroke', points: [], color: '#111111', width: 1, bbox },
    { id: 'q', type: 'stroke', points: [], color: '#222222', width: 1, bbox },
    { id: 's', type: 'shape', shape: 'rect', ...bbox, stroke: '#111111', fill: 'none', strokeWidth: 1, bbox },
    { id: 't', type: 'text', ...bbox, text: 'x', fontSize: 1, color: '#111111', fontFamily: '', bbox },
    image('i', 0),
  ] as SceneObject[];
  const colors = (list: SceneObject[]) => list.map((o) => (o.type === 'shape' ? o.stroke : 'color' in o ? o.color : null));

  it('changes one colour, or every colour, on lines and shapes only', () => {
    expect(colors(recolorStrokes(objects, '#111111', '#ff0000'))).toEqual(['#ff0000', '#222222', '#ff0000', '#111111', null]);
    expect(colors(recolorStrokes(objects, 'all', '#ff0000'))).toEqual(['#ff0000', '#ff0000', '#ff0000', '#111111', null]);
    expect(colors(objects)[0]).toBe('#111111');
  });
});

describe('paper', () => {
  it('picks ink for the page, not the theme, once a background is chosen', () => {
    expect(onDark({ pattern: 'plain', color: '#1c2740' }, false)).toBe(true);
    expect(onDark({ pattern: 'plain', color: '#fbf3dc' }, true)).toBe(false);
    expect(onDark({ pattern: 'plain' }, true)).toBe(true);
    expect(onDark(undefined, false)).toBe(false);
  });

  it('counts as a change to sync, and leaves older notebooks alone', async () => {
    const old = { id: 'notebook-1', title: 't', color: '#c96f5c', createdAt: 1, updatedAt: 1, objectCount: 0 };
    // Fingerprint from before paper existed.
    const before = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('["t","#c96f5c","infinite",1,[]]'));
    const hex = Array.from(new Uint8Array(before), (b) => b.toString(16).padStart(2, '0')).join('');
    expect(await contentHash(old)).toBe(hex);
    expect(await contentHash({ ...old, paper: { pattern: 'grid' } })).not.toBe(hex);
  });
});

describe('buildPdf', () => {
  it('writes one page per image with correct xref offsets', () => {
    const jpeg = new Uint8Array([1, 2, 3]);
    const text = new TextDecoder('latin1').decode(buildPdf([{ jpeg, w: 1, h: 1 }, { jpeg, w: 1, h: 1 }], 595, 842));
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
    const offsets = [...text.matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
    offsets.forEach((at, i) => expect(text.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
});
