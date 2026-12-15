// Entry point. Registers the service worker, requests persistent storage on
// first run (PWA), and boots the notebook list.

import { listNotebooksView } from './ui/notebooks';

async function boot(): Promise<void> {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('./sw.js');
    } catch (err) {
      console.warn('Service worker registration failed:', err);
    }
  }
  if (navigator.storage?.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      // Non-fatal.
    }
  }
  await listNotebooksView(document.getElementById('app')!);
}

void boot();
