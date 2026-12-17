import { describe, expect, it } from 'vitest';
import { ConflictError, hasChanges, nextRev } from '../db/rev';

describe('hasChanges', () => {
  const saved = { objects: [], pageCount: 1, title: 't' };

  it('is false when nothing stored differs', () => {
    expect(hasChanges({ ...saved }, saved)).toBe(false);
  });

  it('is true for each stored change, and after a failed save', () => {
    expect(hasChanges({ ...saved, objects: [] }, saved)).toBe(true);
    expect(hasChanges({ ...saved, pageCount: 2 }, saved)).toBe(true);
    expect(hasChanges({ ...saved, title: 'u' }, saved)).toBe(true);
    expect(hasChanges({ ...saved, paper: { pattern: 'grid' } }, saved)).toBe(true);
    expect(hasChanges(saved, null)).toBe(true);
  });
});

describe('nextRev', () => {
  it('advances when nothing else wrote', () => {
    expect(nextRev(undefined, 0)).toBe(1);
    expect(nextRev({}, 0)).toBe(1);
    expect(nextRev({ rev: 4 }, 4)).toBe(5);
  });

  it('refuses a stale or deleted notebook', () => {
    expect(() => nextRev({ rev: 5 }, 4)).toThrow(ConflictError);
    expect(() => nextRev(undefined, 3)).toThrow(ConflictError);
  });
});
