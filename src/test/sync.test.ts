import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotebookRecord, SceneData } from '../db/types';
import { connect, download, listRemote, loadSettings, upload } from '../lib/sync';

const ID = 'notebook-1';
const settings = { token: 't', repo: 'me/notes' };

/** This device's notebooks, and GitHub's files by path. */
const local = vi.hoisted(() => ({ notebook: undefined as any, scene: undefined as any }));
vi.mock('../db/db', () => ({
  getNotebook: async () => local.notebook,
  listNotebooks: async () => (local.notebook ? [local.notebook] : []),
  loadScene: async () => local.scene,
  getAsset: async () => undefined,
  replaceNotebook: async (notebook: NotebookRecord, scene: SceneData) => Object.assign(local, { notebook, scene }),
}));

let files: Map<string, { sha: string; text: string }>;
let failDelete: boolean;
let isPrivate: boolean;
/** Runs while a file is being fetched. */
let whileReading: () => void;
let shas: number;

const reply = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

/** Follows GitHub's rules: replacing or deleting a file needs its current sha. */
async function github(url: string, init: RequestInit): Promise<Response> {
  const path = decodeURIComponent(new URL(url).pathname).replace('/repos/me/notes', '');
  if (path === '') return reply(200, { private: isPrivate, permissions: { push: true } });
  if (path === '/contents/notebooks') {
    return reply(200, [...files].map(([p, f]) => ({ path: p, name: p.split('/')[1], sha: f.sha })));
  }
  const name = path.replace('/contents/', '');
  const file = files.get(name);
  if (init.method === 'PUT') {
    const { content, sha } = JSON.parse(init.body as string);
    if (sha !== file?.sha) return reply(file && !sha ? 422 : 409, {});
    files.set(name, { sha: `sha${++shas}`, text: new TextDecoder().decode(Uint8Array.from(atob(content), (c) => c.charCodeAt(0))) });
    return reply(200, { content: { sha: `sha${shas}` } });
  }
  if (init.method === 'DELETE') {
    if (failDelete) throw new TypeError('offline');
    files.delete(name);
    return reply(200, {});
  }
  whileReading();
  return file ? reply(200, file.text) : reply(404, {});
}

const yes = () => true;
const no = vi.fn(() => false);
const titles = () => [...files.values()].map((f) => JSON.parse(f.text).notebook.title);

beforeEach(() => {
  files = new Map();
  failDelete = false;
  isPrivate = true;
  whileReading = () => {};
  shas = 0;
  no.mockClear();
  local.notebook = { id: ID, title: 'Maths', color: '#c96f5c', createdAt: 1, updatedAt: 1, objectCount: 0 };
  local.scene = { notebookId: ID, objects: [], camera: { x: 0, y: 0, zoom: 1 }, updatedAt: 1, rev: 1 };
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => stored.set(k, v),
  });
  vi.stubGlobal('fetch', github);
});
afterEach(() => vi.unstubAllGlobals());

describe('a public repository', () => {
  beforeEach(() => {
    isPrivate = false;
  });

  it('is not connected to', async () => {
    await expect(connect(settings)).rejects.toThrow('public');
    expect(loadSettings()).toBeNull();
  });

  it('gets no notebook, such as when it was made public after connecting', async () => {
    await expect(upload(settings, ID, yes)).rejects.toThrow('public');
    expect(files.size).toBe(0);
  });
});

describe('upload', () => {
  it('moves the file when the notebook is renamed', async () => {
    await upload(settings, ID, no);
    local.notebook.title = 'Physics';
    expect(await upload(settings, ID, no)).toBe(true);
    expect(titles()).toEqual(['Physics']);
    expect(no).not.toHaveBeenCalled();
  });

  it('recovers when the old file could not be removed after a rename', async () => {
    await upload(settings, ID, no);
    local.notebook.title = 'Physics';
    failDelete = true;
    await expect(upload(settings, ID, yes)).rejects.toThrow();
    failDelete = false;
    expect(await upload(settings, ID, yes)).toBe(true);
    expect(titles()).toEqual(['Physics']);
  });

  it('asks before replacing work from another device', async () => {
    await upload(settings, ID, no);
    const [path, file] = [...files][0];
    files.set(path, { ...file, sha: 'other' });
    expect(await upload(settings, ID, no)).toBe(false);
    expect(files.get(path)!.sha).toBe('other');
  });
});

describe('download', () => {
  it('asks before replacing changes that are not on GitHub', async () => {
    await upload(settings, ID, no);
    const [file] = await listRemote(settings);
    expect(file.status).toBe('current');
    local.notebook = { ...local.notebook, title: 'Edited here' };
    expect((await listRemote(settings))[0].status).toBe('edited');
    expect(await download(settings, file, no)).toBe(false);
    expect(local.notebook.title).toBe('Edited here');
    expect(await download(settings, file, yes)).toBe(true);
    expect(local.notebook.title).toBe('Maths');
    expect((await listRemote(settings))[0].status).toBe('current');
  });

  it('asks when the notebook is changed in another tab while the file is fetched', async () => {
    await upload(settings, ID, no);
    const [file] = await listRemote(settings);
    whileReading = () => (local.notebook = { ...local.notebook, title: 'Edited meanwhile' });
    expect(await download(settings, file, no)).toBe(false);
    expect(local.notebook.title).toBe('Edited meanwhile');
  });
});
