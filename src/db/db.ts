import { openDB, type DBSchema, type IDBPDatabase, type IDBPObjectStore } from 'idb';
import { nextRev } from './rev';
import type { AssetRecord, Camera, NotebookRecord, SceneData, SceneObject } from './types';

/** Objects have their own store, so a save only writes the ones that changed. */
interface StoredScene extends Omit<SceneData, 'objects'> {
  /** Object ids, bottom to top. */
  order?: string[];
  /** Scenes not saved since version 1 still hold their objects here. */
  objects?: SceneObject[];
}

interface NotesDB extends DBSchema {
  notebooks: {
    key: string;
    value: NotebookRecord;
    indexes: { 'by-updated': number };
  };
  scenes: {
    key: string;
    value: StoredScene;
  };
  objects: {
    /** Notebook id, object id. */
    key: [string, string];
    value: SceneObject;
  };
  assets: {
    key: string;
    value: AssetRecord;
    indexes: { 'by-notebook': string };
  };
}

const DB_NAME = 'notes-live';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<NotesDB>> | null = null;

function getDB(): Promise<IDBPDatabase<NotesDB>> {
  if (!dbPromise) {
    dbPromise = openDB<NotesDB>(DB_NAME, DB_VERSION, {
      upgrade(db, from) {
        if (from < 1) {
          const notebooks = db.createObjectStore('notebooks', { keyPath: 'id' });
          notebooks.createIndex('by-updated', 'updatedAt');
          db.createObjectStore('scenes', { keyPath: 'notebookId' });
          const assets = db.createObjectStore('assets', { keyPath: 'id' });
          assets.createIndex('by-notebook', 'notebookId');
        }
        db.createObjectStore('objects');
      },
      blocked() {
        window.alert('Notes Live was updated. Close its other tabs to go on.');
      },
      // iPadOS can drop the connection of an app left in the background: open a new one next time.
      terminated() {
        dbPromise = null;
      },
    });
    dbPromise.catch(() => (dbPromise = null));
  }
  return dbPromise;
}

const objectsOf = (notebookId: string) => IDBKeyRange.bound([notebookId], [notebookId, []]);

/** Makes the stored objects match `objects`. `stored` is what is there now; without it, all are written. */
function writeObjects(
  store: IDBPObjectStore<NotesDB, any, 'objects', 'readwrite'>,
  notebookId: string,
  objects: SceneObject[],
  stored?: SceneObject[],
): Promise<unknown>[] {
  const before = new Set(stored);
  const ids = new Set(objects.map((o) => o.id));
  return [
    ...(stored
      ? stored.filter((o) => !ids.has(o.id)).map((o) => store.delete([notebookId, o.id]))
      : [store.delete(objectsOf(notebookId))]),
    ...objects.filter((o) => !before.has(o)).map((o) => store.put(o, [notebookId, o.id])),
  ];
}

export async function listNotebooks(): Promise<NotebookRecord[]> {
  const db = await getDB();
  const all = await db.getAllFromIndex('notebooks', 'by-updated');
  return all.reverse();
}

export async function getNotebook(id: string): Promise<NotebookRecord | undefined> {
  const db = await getDB();
  return db.get('notebooks', id);
}

export async function putNotebook(record: NotebookRecord): Promise<void> {
  const db = await getDB();
  await db.put('notebooks', record);
}

/** Changes some fields of the stored record, whatever else was saved since it was read. Undefined if it is gone. */
export async function updateNotebook(id: string, change: Partial<NotebookRecord>): Promise<NotebookRecord | undefined> {
  const db = await getDB();
  const tx = db.transaction('notebooks', 'readwrite');
  const stored = await tx.store.get(id);
  const updated = stored && { ...stored, ...change };
  if (updated) await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function deleteNotebook(id: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['notebooks', 'scenes', 'objects', 'assets'], 'readwrite');
  await tx.objectStore('notebooks').delete(id);
  await tx.objectStore('objects').delete(objectsOf(id));
  await tx.objectStore('scenes').delete(id);
  const assetKeys = await tx.objectStore('assets').index('by-notebook').getAllKeys(id);
  for (const key of assetKeys) await tx.objectStore('assets').delete(key);
  await tx.done;
}

export async function loadScene(notebookId: string): Promise<SceneData | undefined> {
  const db = await getDB();
  const tx = db.transaction(['scenes', 'objects']);
  const [stored, all] = await Promise.all([
    tx.objectStore('scenes').get(notebookId),
    tx.objectStore('objects').getAll(objectsOf(notebookId)),
  ]);
  if (!stored) return undefined;
  const { order, objects = [], ...scene } = stored;
  const byId = new Map(all.map((o) => [o.id, o]));
  return { ...scene, objects: order ? order.flatMap((id) => byId.get(id) ?? []) : objects };
}

/**
 * Writes scene and notebook together if the stored revision is still `base`. Returns the new one, and the record as written.
 * `stored` is the objects this tab last read or wrote, which that revision holds: only what differs is written.
 * `last` is the record this tab last read or wrote.
 */
export async function saveNotebook(
  scene: SceneData,
  record: NotebookRecord,
  base: number,
  stored?: SceneObject[],
  last?: NotebookRecord | null,
): Promise<{ rev: number; record: NotebookRecord }> {
  const db = await getDB();
  const tx = db.transaction(['scenes', 'objects', 'notebooks'], 'readwrite');
  const before = await tx.objectStore('scenes').get(scene.notebookId);
  const rev = nextRev(before, base);
  // The library can edit the cover in another tab without a new revision: keep that, unless the title was changed here.
  const now = await tx.objectStore('notebooks').get(record.id);
  if (now) record = { ...record, color: now.color, title: record.title === last?.title ? now.title : record.title };
  const { objects, ...rest } = scene;
  await Promise.all([
    ...writeObjects(tx.objectStore('objects'), scene.notebookId, objects, before?.order && stored),
    tx.objectStore('scenes').put({ ...rest, order: objects.map((o) => o.id), rev }),
    tx.objectStore('notebooks').put(record),
    tx.done,
  ]);
  return { rev, record };
}

/** Stores where the user was looking. Keeps the revision, so other tabs can go on saving. */
export async function saveCamera(notebookId: string, camera: Camera, base: number): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('scenes', 'readwrite');
  const scene = await tx.store.get(notebookId);
  // Throws if this tab is out of date.
  nextRev(scene, base);
  if (scene) await tx.store.put({ ...scene, camera });
  await tx.done;
}

export async function putAsset(asset: AssetRecord): Promise<void> {
  const db = await getDB();
  await db.put('assets', asset);
}

export async function getAsset(id: string): Promise<AssetRecord | undefined> {
  const db = await getDB();
  return db.get('assets', id);
}

export async function deleteAssets(ids: string[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('assets', 'readwrite');
  await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
}

/** Writes a whole notebook over any local copy, in one transaction. */
export async function replaceNotebook(record: NotebookRecord, scene: SceneData, assets: AssetRecord[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['notebooks', 'scenes', 'objects', 'assets'], 'readwrite');
  // A newer rev makes any tab that has this notebook open stop saving over it.
  const rev = ((await tx.objectStore('scenes').get(record.id))?.rev ?? 0) + 1;
  const store = tx.objectStore('assets');
  for (const key of await store.index('by-notebook').getAllKeys(record.id)) await store.delete(key);
  for (const asset of assets) await store.put(asset);
  const { objects, ...rest } = scene;
  await Promise.all(writeObjects(tx.objectStore('objects'), record.id, objects));
  await tx.objectStore('scenes').put({ ...rest, order: objects.map((o) => o.id), notebookId: record.id, rev });
  await tx.objectStore('notebooks').put(record);
  await tx.done;
}
