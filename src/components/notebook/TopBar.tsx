import { useEffect, useRef, useState } from 'react';
import { exportPdf } from '../../canvas/exportPdf';
import { HelpDialog } from '../HelpDialog';
import { isEnter } from '../../lib/keys';
import { useEditor } from '../../state/editor';
import { Icon } from '../Icon';
import { ThemeToggle } from '../ThemeToggle';
import { PageDialog } from './PageDialog';

interface TopBarProps {
  onBack: () => void;
  reference: boolean;
  onReference: () => void;
}

export function TopBar({ onBack, reference, onReference }: TopBarProps) {
  const title = useEditor((s) => s.title);
  const setTitle = useEditor((s) => s.setTitle);
  const color = useEditor((s) => s.notebookColor);
  const live = useEditor((s) => s.status);
  const [status, setStatus] = useState(live);
  const isA4 = useEditor((s) => s.layout !== 'infinite');
  const before = useRef(title);
  const [help, setHelp] = useState(false);
  const [page, setPage] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const show = () => setHelp(true);
    window.addEventListener('show-help', show);
    return () => window.removeEventListener('show-help', show);
  }, []);

  // Every stroke saves, mostly within milliseconds: only a slow save shows, or the label would flicker while drawing.
  useEffect(() => {
    if (live !== 'saving') return setStatus(live);
    const timer = window.setTimeout(() => setStatus(live), 400);
    return () => window.clearTimeout(timer);
  }, [live]);

  async function savePdf() {
    const st = useEditor.getState();
    setBusy(true);
    try {
      await exportPdf(st.title, st.objects, st.pageCount, st.paper);
    } catch (err) {
      console.error(err);
      st.setNotice('Could not create the PDF. Try again.');
    }
    setBusy(false);
  }

  const statusText = {
    idle: 'Saved on this device',
    saving: 'Saving…',
    saved: 'Saved locally',
    error: 'Not saved',
    full: 'Not saved: storage is full',
    conflict: 'Not saved: changed in another tab',
  }[status];

  return (
    <header className="notebook-topbar">
      <button className="back-btn" onClick={onBack} aria-label="Back to notebooks" title="Back to notebooks">
        <Icon name="back" size={18} />
        <span>Notebooks</span>
      </button>
      <span className="notebook-sep" />
      <span className="notebook-dot" style={{ background: color }} aria-hidden="true" />
      <input
        className="notebook-title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onFocus={() => (before.current = title)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setTitle(before.current);
          if (isEnter(e) || e.key === 'Escape') (e.target as HTMLInputElement).blur();
        }}
        maxLength={80}
        aria-label="Notebook title"
        spellCheck={false}
      />
      <div className={`save-status ${status}`} role="status">
        <span className="status-dot" />
        {statusText}
      </div>
      {isA4 && (
        <button className="btn ghost small" onClick={() => void savePdf()} disabled={busy} title="Download all pages as a PDF">
          {busy ? 'Exporting…' : 'PDF'}
        </button>
      )}
      <button className="icon-btn" onClick={onReference} aria-label="Reference picture" aria-pressed={reference} title="Reference picture">
        <Icon name="reference" size={18} />
      </button>
      <button className="icon-btn" onClick={() => setPage(true)} aria-label="Page and colors" title="Page and colors">
        <Icon name="palette" size={18} />
      </button>
      <button className="icon-btn" onClick={() => setHelp(true)} aria-label="Keyboard shortcuts" title="Shortcuts (?)">
        ?
      </button>
      <ThemeToggle />
      {page && <PageDialog onClose={() => setPage(false)} />}
      {help && <HelpDialog onClose={() => setHelp(false)} />}
    </header>
  );
}
