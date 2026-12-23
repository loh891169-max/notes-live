import { useEffect, useState } from 'react';

/** The open notebook's id, or null in the library. */
export function readRoute(): string | null {
  const hash = window.location.hash;
  if (hash.startsWith('#/n/')) {
    try {
      return decodeURIComponent(hash.slice(4)) || null;
    } catch {
      // A malformed address, such as #/n/%.
      return null;
    }
  }
  return null;
}

export function navigateToNotebook(id: string) {
  window.location.hash = `#/n/${encodeURIComponent(id)}`;
}

export function navigateToLibrary() {
  window.location.hash = '#/';
}

export function useHashRoute(): string | null {
  const [notebookId, setNotebookId] = useState(() => readRoute());
  useEffect(() => {
    const onChange = () => setNotebookId(readRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return notebookId;
}
