import { useEffect, useState } from 'react';

export function readRoute(): string | null {
  const hash = window.location.hash;
  if (hash.startsWith('#/n/')) {
    const id = decodeURIComponent(hash.slice(4));
    return id || null;
  }
  return null;
}

export function navigateToNotebook(id: string) {
  window.location.hash = `#/n/${encodeURIComponent(id)}`;
}

export function navigateToLibrary() {
  if (window.location.hash === '#/' || window.location.hash === '') {
    window.location.hash = '#/';
  } else {
    window.location.hash = '#/';
  }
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
