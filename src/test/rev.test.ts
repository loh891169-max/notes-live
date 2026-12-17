import { describe, expect, it } from 'vitest';
import { ConflictError, nextRev } from '../db/rev';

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
