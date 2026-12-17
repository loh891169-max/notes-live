import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './state/theme';
import './styles.css';

if (navigator.storage?.persist) {
  navigator.storage.persist().catch(() => undefined);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
