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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
