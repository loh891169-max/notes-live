import { getNotebook, listNotebooks, loadScene, replaceNotebook } from '../db/db';
import type { NotebookRecord, SceneData } from '../db/types';
import { buildBackup, emptyScene, toAsset, validateBackup, type Backup } from './backup';
import { checkRepo, listFiles, readFile, remotePath, removeFile, writeFile, type GitHubSettings, type RemoteFile } from './github';

const SETTINGS = 'notes-live-github';
const SYNCED = 'notes-live-sync';

/** What this device last exchanged with GitHub, per notebook. */
type Synced = Record<string, { sha: string; hash: string }>;

export function loadSettings(): GitHubSettings | null {
  return JSON.parse(localStorage.getItem(SETTINGS) ?? 'null');
}

export async function connect(settings: GitHubSettings): Promise<void> {
  await checkRepo(settings);
  localStorage.setItem(SETTINGS, JSON.stringify(settings));
}

export function disconnect(): void {
  localStorage.removeItem(SETTINGS);
  localStorage.removeItem(SYNCED);
}

const synced = (): Synced => JSON.parse(localStorage.getItem(SYNCED) ?? '{}');
const remember = (id: string, sha: string, hash: string) =>
  localStorage.setItem(SYNCED, JSON.stringify({ ...synced(), [id]: { sha, hash } }));

/** Fingerprint of what the user would miss. Panning and zooming don't count. */
export async function contentHash(notebook: NotebookRecord, scene?: SceneData): Promise<string> {
  const content: unknown[] = [notebook.title, notebook.color, notebook.layout ?? 'infinite', scene?.pageCount ?? 1, scene?.objects ?? []];
  // Only when set, so notebooks synced before this existed keep their fingerprint.
  if (notebook.paper) content.push([notebook.paper.pattern, notebook.paper.color, notebook.paper.grid]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(content)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function localHash(id: string): Promise<string | null> {
  const [notebook, scene] = await Promise.all([getNotebook(id), loadScene(id)]);
  return notebook ? contentHash(notebook, scene) : null;
}

/** True if some notebook has changes that GitHub does not have. Without GitHub, that is every notebook. Also used by e2e/storage.spec.ts. */
export async function hasUnpushed(): Promise<boolean> {
  const last = synced();
  for (const { id } of await listNotebooks()) if (!last[id] || (await localHash(id)) !== last[id].hash) return true;
  return false;
}

let asked = false;

/** While notes exist only on this device, asks the browser not to clear them when space runs low. Once per visit. `changed` when a save just made that true, which saves reading every notebook. */
export async function requestPersistence(changed = false): Promise<void> {
  if (asked || !navigator.storage?.persist) return;
  asked = true;
  if (await navigator.storage.persisted()) return;
  if (changed || (await hasUnpushed())) await navigator.storage.persist();
  // Nothing to lose yet: ask once there is.
  else asked = false;
}

export type Status = 'new' | 'newer' | 'current' | 'edited';

export async function listRemote(settings: GitHubSettings): Promise<Array<RemoteFile & { status: Status }>> {
  await checkRepo(settings);
  const files = await listFiles(settings);
  return Promise.all(
    files.map(async (file) => {
      const local = await localHash(file.id);
      const last = synced()[file.id];
      const status: Status =
        local === null ? 'new' : last?.sha !== file.sha ? 'newer' : last.hash !== local ? 'edited' : 'current';
      return { ...file, status };
    }),
  );
}

/** Returns false if the user chose not to overwrite. */
export async function upload(settings: GitHubSettings, id: string, confirm: (q: string) => boolean): Promise<boolean> {
  await checkRepo(settings);
  const backup = await buildBackup(id);
  // More than one if removing the old name failed after a rename.
  const remote = (await listFiles(settings)).filter((f) => f.id === id);
  if (
    remote.some((f) => f.sha !== synced()[id]?.sha) &&
    !confirm(`The GitHub copy of "${backup.notebook.title}" was changed by another device. Replace it with this one?`)
  ) {
    return false;
  }
  const path = remotePath(backup.notebook.title, id);
  const sha = await writeFile(settings, path, JSON.stringify(backup), remote.find((f) => f.path === path)?.sha);
  remember(id, sha, await contentHash(backup.notebook, backup.scene));
  // Renamed since the last upload: drop the file under the old name.
  for (const old of remote) if (old.path !== path) await removeFile(settings, old.path, old.sha);
  return true;
}

/** Brings a notebook from GitHub, keeping its id. Returns false if the user chose to keep the local one. */
export async function download(settings: GitHubSettings, file: RemoteFile, confirm: (q: string) => boolean): Promise<boolean> {
  const backup: Backup = validateBackup(JSON.parse(await readFile(settings, file.path)));
  if (backup.notebook.id !== file.id) throw new Error('That file does not match its name');
  // After the slow part, so work done in another tab meanwhile is noticed.
  const local = await localHash(file.id);
  if (
    local !== null &&
    local !== synced()[file.id]?.hash &&
    !confirm(`"${file.title}" on this device has changes that are not on GitHub. Replace them with the GitHub copy?`)
  ) {
    return false;
  }
  const scene = backup.scene ?? emptyScene(backup.notebook);
  await replaceNotebook(backup.notebook, scene, backup.assets.map((a) => toAsset(a, file.id)));
  remember(file.id, file.sha, await contentHash(backup.notebook, scene));
  return true;
}
