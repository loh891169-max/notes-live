// IndexedDB persistence. Vector strokes + text are the source of truth;
// rasters are derived only (never stored). Three object stores:
//   notebooks: id -> NotebookMeta
//   pages:     id -> PageMeta (indexed by notebookId)
//   contents:  pageId -> PageContent
//
// All reads/writes are transactional; content saves happen on stroke/text
// commit (small payloads, no debounce needed).

import type {
  BackupFile,
  NotebookMeta,
  PageContent,
  PageMeta,
  Stroke,
  TextItem
} from '../core/page-model';
import { emptyContent, uid } from '../core/page-model';

const DB_NAME = 'local-notes';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('notebooks')) {
          db.createObjectStore('notebooks', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('pages')) {
          const store = db.createObjectStore('pages', { keyPath: 'id' });
          store.createIndex('notebookId', 'notebookId', { unique: false });
        }
        if (!db.objectStoreNames.contains('contents')) {
          db.createObjectStore('contents', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  fn: (t: IDBTransaction) => IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(stores, mode);
        const req = fn(t);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

function getAll<T>(store: string): Promise<T[]> {
  return tx(store, 'readonly', (t) => t.objectStore(store).getAll() as IDBRequest<T[]>);
}

function get<T>(store: string, key: string): Promise<T | undefined> {
  return tx(store, 'readonly', (t) => t.objectStore(store).get(key) as IDBRequest<T>);
}

function put(store: string, value: unknown): Promise<unknown> {
  return tx(store, 'readwrite', (t) => t.objectStore(store).put(value));
}

function del(store: string, key: string): Promise<unknown> {
  return tx(store, 'readwrite', (t) => t.objectStore(store).delete(key));
}

// ---------- Notebooks ----------

export async function loadNotebooks(): Promise<NotebookMeta[]> {
  const all = await getAll<NotebookMeta>('notebooks');
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createNotebook(name: string): Promise<NotebookMeta> {
  const nb: NotebookMeta = { id: uid(), name, pageIds: [], createdAt: Date.now() };
  const page = await addPage(nb.id);
  nb.pageIds.push(page.id);
  await put('notebooks', nb);
  return nb;
}

export async function renameNotebook(id: string, name: string): Promise<void> {
  const nb = await get<NotebookMeta>('notebooks', id);
  if (!nb) throw new Error(`Notebook ${id} not found`);
  nb.name = name;
  await put('notebooks', nb);
}

export async function deleteNotebook(id: string): Promise<void> {
  const nb = await get<NotebookMeta>('notebooks', id);
  if (!nb) return;
  for (const pageId of nb.pageIds) {
    await del('pages', pageId);
    await del('contents', pageId);
  }
  await del('notebooks', id);
}

// ---------- Pages ----------

export async function loadPages(notebookId: string): Promise<PageMeta[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction('pages', 'readonly');
    const idx = t.objectStore('pages').index('notebookId');
    const req = idx.getAll(notebookId) as IDBRequest<PageMeta[]>;
    req.onsuccess = () => resolve(req.result.sort((a, b) => a.index - b.index));
    req.onerror = () => reject(req.error);
  });
}

export async function addPage(notebookId: string): Promise<PageMeta> {
  const pages = await loadPages(notebookId);
  const page: PageMeta = {
    id: uid(),
    notebookId,
    index: pages.length ? Math.max(...pages.map((p) => p.index)) + 1 : 0
  };
  await put('pages', page);
  await put('contents', { id: page.id, ...emptyContent() });
  const nb = await get<NotebookMeta>('notebooks', notebookId);
  if (nb) {
    nb.pageIds.push(page.id);
    await put('notebooks', nb);
  }
  return page;
}

export async function deletePage(pageId: string): Promise<void> {
  const page = await get<PageMeta>('pages', pageId);
  if (!page) return;
  await del('pages', pageId);
  await del('contents', pageId);
  const nb = await get<NotebookMeta>('notebooks', page.notebookId);
  if (nb) {
    nb.pageIds = nb.pageIds.filter((id) => id !== pageId);
    // Reindex remaining pages so page order stays contiguous.
    const remaining = (await loadPages(nb.id)).map((p, i) => ({ ...p, index: i }));
    for (const p of remaining) await put('pages', p);
    await put('notebooks', nb);
  }
}

// ---------- Content ----------

export async function loadContent(pageId: string): Promise<PageContent> {
  const rec = await get<PageContent & { id: string }>('contents', pageId);
  if (!rec) return emptyContent();
  return { strokes: rec.strokes ?? [], texts: rec.texts ?? [] };
}

export async function saveContent(pageId: string, content: PageContent): Promise<void> {
  await put('contents', { id: pageId, ...content });
}

// ---------- Backup / restore ----------

export async function exportBackup(): Promise<BackupFile> {
  const notebooks = await loadNotebooks();
  const pages = await getAll<PageMeta>('pages');
  const contentRecs = await getAll<(PageContent & { id: string })>('contents');
  const contents: Record<string, PageContent> = {};
  for (const rec of contentRecs) {
    contents[rec.id] = { strokes: rec.strokes ?? [], texts: rec.texts ?? [] };
  }
  return {
    format: 'local-notes',
    version: 1,
    exportedAt: new Date().toISOString(),
    notebooks,
    pages,
    contents
  };
}

/** Import a backup, merging under fresh ids. Returns number of notebooks added. */
export async function importBackup(file: BackupFile): Promise<number> {
  if (file.format !== 'local-notes' || file.version !== 1) {
    throw new Error('Unrecognized backup format');
  }
  const idMap = new Map<string, string>();
  let added = 0;
  for (const nb of file.notebooks) {
    const newId = uid();
    idMap.set(nb.id, newId);
    const newPages: string[] = [];
    const oldPages = file.pages
      .filter((p) => p.notebookId === nb.id)
      .sort((a, b) => a.index - b.index);
    for (const p of oldPages) {
      const newPageId = uid();
      idMap.set(p.id, newPageId);
      newPages.push(newPageId);
      await put('pages', { id: newPageId, notebookId: newId, index: newPages.length - 1 });
      const c = file.contents[p.id];
      await put('contents', { id: newPageId, ...(c ?? emptyContent()) });
    }
    await put('notebooks', { id: newId, name: `${nb.name} (imported)`, pageIds: newPages, createdAt: Date.now() });
    added++;
  }
  return added;
}

// Stroke/text helpers used by the editor (kept here so types stay in sync).
export type { Stroke, TextItem };
