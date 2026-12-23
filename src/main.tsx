import { options } from 'preact';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './state/theme';
import '@fontsource-variable/instrument-sans';
import './styles.css';
import { requestPersistence } from './lib/sync';

requestPersistence().catch(() => undefined);
// TEMPORARY: pointer log for iPad testing.
if (location.search.includes('debug')) void import('./lib/debugPointers').then((m) => m.showPointerLog());

// Preact runs effects a frame late. Run them at once, so the canvas, shortcuts and autosave are ready before any input.
options.requestAnimationFrame = queueMicrotask;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
