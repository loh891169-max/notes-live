import { describe, expect, it } from 'vitest';
import { parseRemote, remotePath, toBase64 } from '../lib/github';

describe('notebook file names', () => {
  it('round-trips title and id', () => {
    const path = remotePath('Maths -- week 1/2?', 'abcd1234-ef');
    const name = path.split('/')[1];
    expect(parseRemote({ name, path, sha: 's' })).toMatchObject({ title: 'Maths -- week 1 2', id: 'abcd1234-ef' });
  });

  it('never cuts an emoji in half, which could not go in a web address', () => {
    expect(() => encodeURIComponent(remotePath(`${'a'.repeat(59)}😀`, 'abcd1234-ef'))).not.toThrow();
  });

  it('ignores other files', () => {
    expect(parseRemote({ name: 'README.md', path: 'notebooks/README.md', sha: 's' })).toBeNull();
  });
});

describe('toBase64', () => {
  it('encodes non-Latin text and large input', () => {
    const text = 'café 漢字 '.repeat(20000);
    const bytes = Uint8Array.from(atob(toBase64(text)), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe(text);
  });
});
