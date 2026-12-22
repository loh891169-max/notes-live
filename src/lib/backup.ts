import { imageIds } from '../canvas/images';
import { getAsset, getNotebook, loadScene, replaceNotebook } from '../db/db';
import { PATTERNS, type AssetRecord, type NotebookRecord, type SceneData, type SceneObject } from '../db/types';
import { download, fileName } from './download';
import { newId } from './id';

export interface Backup {
  format: 'notes-live';
  version: 1;
  notebook: NotebookRecord;
  scene?: SceneData;
  assets: Array<{ id: string; mime: string; w: number; h: number; data: string }>;
}

const TYPES = ['stroke', 'text', 'shape', 'image'];

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[A-Za-z0-9-]{8,64}$/;

const isPoint = (p?: { x: number; y: number }) => Number.isFinite(p?.x) && Number.isFinite(p?.y);

/** Whether the canvas can draw it. One object it cannot draw would stop the whole page. */
function isDrawable(o?: SceneObject): boolean {
  if (!o || !TYPES.includes(o.type) || !isPoint(o.bbox) || !Number.isFinite(o.bbox.w) || !Number.isFinite(o.bbox.h)) return false;
  if (o.type === 'stroke') return Array.isArray(o.points) && o.points.length > 0 && o.points.every(isPoint);
  return o.type !== 'text' || typeof o.text === 'string';
}

/** Checks a file that came from outside and strips anything unsafe in it. */
export function validateBackup(input: unknown): Backup {
  const data = input as Backup;
  const objects = data?.scene?.objects ?? [];
  if (
    data?.format !== 'notes-live' ||
    data.version !== 1 ||
    typeof data.notebook?.title !== 'string' ||
    !ID.test(data.notebook.id) ||
    !Array.isArray(data.assets) ||
    !Array.isArray(objects) ||
    !objects.every(isDrawable)
  ) {
    throw new Error('Not a Notes Live backup file');
  }
  // Previews come from the file, so only accept inline images.
  const preview = (src?: string) => (src?.startsWith('data:image/') ? src : undefined);
  const hex = (color?: string) => (color && HEX.test(color) ? color : undefined);
  const { paper } = data.notebook;
  return {
    ...data,
    notebook: {
      ...data.notebook,
      // The colour goes into CSS, so it must be a plain hex value.
      color: hex(data.notebook.color) ?? '#c96f5c',
      paper:
        paper && PATTERNS.includes(paper.pattern)
          ? { pattern: paper.pattern, color: hex(paper.color), grid: hex(paper.grid) }
          : undefined,
      thumbnail: preview(data.notebook.thumbnail),
      thumbnailDark: preview(data.notebook.thumbnailDark),
    },
  };
}

/** Gives an imported notebook and its images fresh ids, so importing never overwrites anything. */
export function remapBackup(input: unknown, makeId: () => string = newId): Backup {
  const data = validateBackup(input);
  const id = makeId();
  const assetIds = new Map(data.assets.map((a) => [a.id, makeId()]));
  return {
    ...data,
    notebook: { ...data.notebook, id, updatedAt: Date.now() },
    scene: data.scene && {
      ...data.scene,
      notebookId: id,
      objects: data.scene.objects.map(
        (o): SceneObject => (o.type === 'image' ? { ...o, assetId: assetIds.get(o.assetId) ?? '' } : o),
      ),
    },
    assets: data.assets.map((a) => ({ ...a, id: assetIds.get(a.id)! })),
  };
}

export function toAsset(a: Backup['assets'][number], notebookId: string): AssetRecord {
  const bytes = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0));
  return { id: a.id, notebookId, blob: new Blob([bytes], { type: a.mime }), mime: a.mime, w: a.w, h: a.h };
}

export function emptyScene(notebook: NotebookRecord): SceneData {
  return { notebookId: notebook.id, objects: [], camera: { x: 0, y: 0, zoom: 1 }, updatedAt: notebook.updatedAt };
}

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

export async function buildBackup(id: string): Promise<Backup> {
  const [notebook, scene] = await Promise.all([getNotebook(id), loadScene(id)]);
  if (!notebook) throw new Error('Notebook not found');
  const assets: Backup['assets'] = [];
  for (const assetId of imageIds(scene?.objects ?? [])) {
    const asset = await getAsset(assetId);
    if (!asset) continue;
    const url = await toDataUrl(asset.blob);
    assets.push({ id: assetId, mime: asset.mime, w: asset.w, h: asset.h, data: url.slice(url.indexOf(',') + 1) });
  }
  return { format: 'notes-live', version: 1, notebook, scene, assets };
}

export async function exportNotebook(id: string): Promise<void> {
  const backup = await buildBackup(id);
  download(fileName(backup.notebook.title, 'notes.json'), JSON.stringify(backup), 'application/json');
}

export async function importNotebook(file: File): Promise<NotebookRecord> {
  const { notebook, scene, assets } = remapBackup(JSON.parse(await file.text()));
  await replaceNotebook(notebook, scene ?? emptyScene(notebook), assets.map((a) => toAsset(a, notebook.id)));
  return notebook;
}
