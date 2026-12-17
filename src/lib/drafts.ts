import type { SceneObject, TextObject } from '../db/types';

/** Finished text whose save may be cut off by the page closing. `before` is null for new text. */
export interface Draft {
  object: TextObject;
  before: string | null;
}

const key = (notebookId: string) => `notes-live-draft:${notebookId}`;

/** Text ids this tab answers for, so it never clears another tab's drafts. */
const mine = new Set<string>();

const read = (notebookId: string): Draft[] => JSON.parse(localStorage.getItem(key(notebookId)) ?? '[]');

/** Synchronous, unlike the real save, so it is done before the page can go away. */
export function keepDraft(notebookId: string, draft: Draft): void {
  mine.add(draft.object.id);
  try {
    localStorage.setItem(key(notebookId), JSON.stringify([...read(notebookId), draft]));
  } catch (err) {
    // Only the safety copy failed; the normal save still runs.
    console.error('Could not keep a draft', err);
  }
}

export function clearDrafts(notebookId: string): void {
  const left = read(notebookId).filter((d) => !mine.has(d.object.id));
  if (left.length) localStorage.setItem(key(notebookId), JSON.stringify(left));
  else localStorage.removeItem(key(notebookId));
}

/** Takes over the drafts left for a notebook, to be cleared by this tab's next save. */
export function takeDrafts(notebookId: string): Draft[] {
  const drafts = read(notebookId);
  for (const d of drafts) mine.add(d.object.id);
  return drafts;
}

/** Puts back text whose save never landed. Returns the same array if all of it did. */
export function applyDrafts(objects: SceneObject[], drafts: Draft[]): SceneObject[] {
  return drafts.reduce((all, { object, before }) => {
    const stored = all.find((o) => o.id === object.id);
    if (!stored) return before === null ? [...all, object] : all;
    // Any other text means it was saved, or changed since in another tab.
    if (stored.type !== 'text' || stored.text !== before) return all;
    return all.map((o) => (o === stored ? object : o));
  }, objects);
}
