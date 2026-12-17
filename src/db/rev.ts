import type { Paper, SceneData } from './types';

type Stored = Pick<SceneData, 'objects' | 'pageCount'> & { title: string; paper?: Paper };

/** Whether `now` has content that is not stored. Panning and zooming don't count. `saved` is null after a failed save. */
export function hasChanges(now: Stored, saved: Stored | null): boolean {
  return (
    !saved ||
    now.objects !== saved.objects ||
    now.pageCount !== saved.pageCount ||
    now.title !== saved.title ||
    now.paper !== saved.paper
  );
}

export class ConflictError extends Error {
  name = 'ConflictError';
}

/** The revision to write, or a throw if someone else wrote since `base` was read. */
export function nextRev(stored: { rev?: number } | undefined, base: number): number {
  const current = stored ? (stored.rev ?? 0) : undefined;
  // A missing record with a non-zero base means it was deleted elsewhere.
  if (current === undefined ? base !== 0 : current !== base) {
    throw new ConflictError('This notebook changed in another tab');
  }
  return base + 1;
}
