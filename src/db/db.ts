import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { nextRev } from './rev';
import type { AssetRecord, Camera, NotebookRecord, SceneData } from './types';

interface NotesDB extends DBSchema {
  notebooks: {
    key: string;
    value: NotebookRecord;
    indexes: { 'by-updated': number };
  };
  scenes: {
    key: string;
    value: SceneData;
  };
  assets: {
    key: string;
    value: AssetRecord;
    indexes: { 'by-notebook': string };
  };
}

const DB_NAME = 'notes-live';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<NotesDB>> | null = null;

function getDB(): Promise<IDBPDatabase<NotesDB>> {
  if (!dbPromise) {
    dbPromise = openDB<NotesDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const notebooks = db.createObjectStore('notebooks', { keyPath: 'id' });
        notebooks.createIndex('by-updated', 'updatedAt');
        db.createObjectStore('scenes', { keyPath: 'notebookId' });
        const assets = db.createObjectStore('assets', { keyPath: 'id' });
        assets.createIndex('by-notebook', 'notebookId');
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
  const tx = db.transaction(['notebooks', 'scenes', 'assets'], 'readwrite');
  await tx.objectStore('notebooks').delete(id);
  await tx.objectStore('scenes').delete(id);
  const assetKeys = await tx.objectStore('assets').index('by-notebook').getAllKeys(id);
  for (const key of assetKeys) await tx.objectStore('assets').delete(key);
  await tx.done;
}

export async function loadScene(notebookId: string): Promise<SceneData | undefined> {
  const db = await getDB();
  return db.get('scenes', notebookId);
}

/** Writes scene and notebook together if the stored revision is still `base`. Returns the new one. */
export async function saveNotebook(scene: SceneData, record: NotebookRecord, base: number): Promise<number> {
  const db = await getDB();
  const tx = db.transaction(['scenes', 'notebooks'], 'readwrite');
  const rev = nextRev(await tx.objectStore('scenes').get(scene.notebookId), base);
  await Promise.all([
    tx.objectStore('scenes').put({ ...scene, rev }),
    tx.objectStore('notebooks').put(record),
    tx.done,
  ]);
  return rev;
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
  const tx = db.transaction(['notebooks', 'scenes', 'assets'], 'readwrite');
  // A newer rev makes any tab that has this notebook open stop saving over it.
  const rev = ((await tx.objectStore('scenes').get(record.id))?.rev ?? 0) + 1;
  const store = tx.objectStore('assets');
  for (const key of await store.index('by-notebook').getAllKeys(record.id)) await store.delete(key);
  for (const asset of assets) await store.put(asset);
  await tx.objectStore('scenes').put({ ...scene, notebookId: record.id, rev });
  await tx.objectStore('notebooks').put(record);
  await tx.done;
}
