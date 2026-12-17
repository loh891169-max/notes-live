import { useEffect, useRef, useState } from 'react';
import { exportNotebook, importNotebook } from '../lib/backup';
import { deleteNotebook, listNotebooks, putNotebook } from '../db/db';
import { isDark } from '../canvas/renderer';
import {
  GRID_COLORS,
  NOTEBOOK_COLORS,
  PAPER_COLORS,
  PATTERNS,
  type Layout,
  type NotebookRecord,
  type Paper,
  type Pattern,
} from '../db/types';
import { clearDrafts, takeDrafts } from '../lib/drafts';
import { newId } from '../lib/id';
import { navigateToNotebook } from '../lib/router';
import { timeAgo } from '../lib/time';
import { Icon } from '../components/Icon';
import { GitHubDialog } from './GitHubDialog';
import { loadSettings, upload } from '../lib/sync';
import { useTheme } from '../state/theme';
import { Modal } from '../components/Modal';
import { ThemeToggle } from '../components/ThemeToggle';

const PATTERN_NAMES = { plain: 'Plain', dots: 'Dot grid', grid: 'Full grid' };
const COVER_NAMES = ['Terracotta', 'Mustard', 'Sage', 'Teal', 'Lavender', 'Rose', 'Slate', 'Tan'];

type DialogState =
  | { kind: 'create' }
  | { kind: 'rename'; notebook: NotebookRecord }
  | { kind: 'delete'; notebook: NotebookRecord }
  | null;

export function LibraryScreen() {
  const [notebooks, setNotebooks] = useState<NotebookRecord[] | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listNotebooks()
      .then((items) => alive && setNotebooks(items))
      .catch((err) => {
        if (alive) {
          setError('Could not read local storage. Check that private browsing is not blocking IndexedDB.');
          console.error(err);
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  const picker = useRef<HTMLInputElement>(null);
  const [github, setGithub] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function sendToGitHub(notebook: NotebookRecord) {
    const settings = loadSettings();
    if (!settings) return setGithub(true);
    setError(null);
    setMessage(`Uploading "${notebook.title}"…`);
    try {
      const sent = await upload(settings, notebook.id, (q) => window.confirm(q));
      setMessage(sent ? `Uploaded "${notebook.title}" to GitHub.` : null);
    } catch (err) {
      console.error(err);
      setMessage(null);
      setError(`Could not upload "${notebook.title}". ${(err as Error).message}`);
    }
  }

  async function openBackup(file: File) {
    try {
      await importNotebook(file);
      setNotebooks(await listNotebooks());
      setError(null);
    } catch (err) {
      console.error(err);
      setError(`Could not import "${file.name}". Choose a .notes.json file exported from Notes Live.`);
    }
  }

  async function createNotebook(title: string, color: string, layout: Layout, paper: Paper) {
    const record: NotebookRecord = {
      id: newId(),
      title: title.trim() || 'Untitled notebook',
      color,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      objectCount: 0,
      layout,
      paper,
    };
    await putNotebook(record);
    navigateToNotebook(record.id);
  }

  async function renameNotebook(notebook: NotebookRecord, title: string, color: string) {
    const updated = { ...notebook, title: title.trim() || 'Untitled notebook', color, updatedAt: Date.now() };
    await putNotebook(updated);
    setNotebooks((items) => items?.map((n) => (n.id === updated.id ? updated : n)) ?? null);
    setDialog(null);
  }

  async function removeNotebook(notebook: NotebookRecord) {
    await deleteNotebook(notebook.id);
    takeDrafts(notebook.id);
    clearDrafts(notebook.id);
    setNotebooks((items) => items?.filter((n) => n.id !== notebook.id) ?? null);
    setDialog(null);
  }

  return (
    <div className="library">
      <header className="library-head">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="pen" size={19} />
          </span>
          <div>
            <span className="brand-name">Notes Live</span>
            <span className="brand-sub">Notebooks kept in this browser</span>
          </div>
        </div>
        <div className="head-actions">
          <ThemeToggle />
          <button className="btn ghost" onClick={() => setGithub(true)}>
            GitHub
          </button>
          <button className="btn ghost" onClick={() => picker.current?.click()} title="Open a notebook backup file">
            Import
          </button>
          <input
            ref={picker}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void openBackup(file);
            }}
          />
          {notebooks && notebooks.length > 0 && (
            <button className="btn primary" onClick={() => setDialog({ kind: 'create' })}>
              <Icon name="plus" size={16} />
              New notebook
            </button>
          )}
        </div>
      </header>

      <main className="library-main">
        <div className="section-row">
          <h1>Your notebooks</h1>
          {notebooks && notebooks.length > 0 && (
            <span className="count">
              {notebooks.length} notebook{notebooks.length === 1 ? '' : 's'}
            </span>
          )}
        </div>

        {error && <div className="error-banner">{error}</div>}
        {message && (
          <div className="sync-message" role="status">
            {message}
          </div>
        )}

        {notebooks === null && !error && <div className="loading">Opening your shelf…</div>}

        {notebooks && notebooks.length === 0 && (
          <div className="empty">
            <div className="empty-art">
              <span className="empty-card card-a" />
              <span className="empty-card card-b" />
              <span className="empty-card card-c" />
            </div>
            <h2>An empty shelf</h2>
            <p>
              Draw and write on an endless canvas or on A4 pages. Your work is saved in this browser.
            </p>
            <button className="btn primary" onClick={() => setDialog({ kind: 'create' })}>
              <Icon name="plus" size={16} />
              Create your first notebook
            </button>
          </div>
        )}

        {notebooks && notebooks.length > 0 && (
          <div className="notebook-grid">
            {notebooks.map((notebook) => (
              <NotebookCard
                key={notebook.id}
                notebook={notebook}
                onOpen={() => navigateToNotebook(notebook.id)}
                onRename={() => setDialog({ kind: 'rename', notebook })}
                onDelete={() => setDialog({ kind: 'delete', notebook })}
                onUpload={() => void sendToGitHub(notebook)}
                onExport={() =>
                  void exportNotebook(notebook.id).catch((err) => {
                    console.error(err);
                    setError(`Could not export "${notebook.title}". Try again.`);
                  })
                }
              />
            ))}
          </div>
        )}
      </main>

      <footer className="library-foot">
        Stored locally in your browser · no account, no cloud
      </footer>

      {github && (
        <GitHubDialog
          onClose={() => setGithub(false)}
          onReceived={() => void listNotebooks().then(setNotebooks)}
        />
      )}

      {dialog?.kind === 'create' && (
        <NotebookDialog
          title="New notebook"
          action="Create notebook"
          initialTitle=""
          initialColor={NOTEBOOK_COLORS[notebooks?.length ? notebooks.length % NOTEBOOK_COLORS.length : 0]}
          onCancel={() => setDialog(null)}
          isNew
          onSubmit={(title, color, layout, paper) => void createNotebook(title, color, layout, paper)}
        />
      )}

      {dialog?.kind === 'rename' && (
        <NotebookDialog
          title="Edit notebook"
          action="Save changes"
          initialTitle={dialog.notebook.title}
          initialColor={dialog.notebook.color}
          onCancel={() => setDialog(null)}
          onSubmit={(title, color) => void renameNotebook(dialog.notebook, title, color)}
        />
      )}

      {dialog?.kind === 'delete' && (
        <Modal
          title="Delete notebook?"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button className="btn danger" onClick={() => void removeNotebook(dialog.notebook)}>
                Delete forever
              </button>
            </>
          }
        >
          <p className="modal-text">
            “{dialog.notebook.title}” and everything inside it will be removed from this browser.
            This cannot be undone.
          </p>
        </Modal>
      )}
    </div>
  );
}

function NotebookCard({
  notebook,
  onOpen,
  onRename,
  onDelete,
  onExport,
  onUpload,
}: {
  notebook: NotebookRecord;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
  onExport: () => void;
  onUpload: () => void;
}) {
  const dark = useTheme((s) => s.dark);
  // Notebooks saved before dark previews existed only have the light one.
  const preview = (dark && notebook.thumbnailDark) || notebook.thumbnail;
  return (
    <div className="notebook-card" style={{ ['--cover' as string]: notebook.color }}>
      <button className="cover" onClick={onOpen} aria-label={`Open ${notebook.title}`}>
        {preview ? (
          <img src={preview} alt="" draggable={false} />
        ) : (
          <span className="cover-placeholder">
            <span className="cover-initial">{notebook.title.slice(0, 1).toUpperCase()}</span>
          </span>
        )}
        <span className="cover-spine" />
      </button>
      <div className="card-meta">
        <button className="card-title" onClick={onOpen} title={notebook.title}>
          {notebook.title}
        </button>
        <span className="card-sub">
          {notebook.layout === 'a4' ? 'A4 · ' : ''}
          {timeAgo(notebook.updatedAt)}
          {notebook.objectCount > 0 && ` · ${notebook.objectCount} item${notebook.objectCount === 1 ? '' : 's'}`}
        </span>
      </div>
      <div className="card-actions">
        <button className="icon-btn" onClick={onUpload} title="Upload to GitHub" aria-label={`Upload ${notebook.title} to GitHub`}>
          <Icon name="upload" size={15} />
        </button>
        <button className="icon-btn" onClick={onExport} title="Export a backup file" aria-label={`Export ${notebook.title}`}>
          <Icon name="download" size={15} />
        </button>
        <button className="icon-btn" onClick={onRename} title="Edit notebook" aria-label={`Edit notebook ${notebook.title}`}>
          <Icon name="edit" size={15} />
        </button>
        <button className="icon-btn" onClick={onDelete} title="Delete notebook" aria-label={`Delete notebook ${notebook.title}`}>
          <Icon name="trash" size={15} />
        </button>
      </div>
    </div>
  );
}

function ColorField({
  label,
  colors,
  value,
  onChange,
}: {
  label: string;
  colors: ReadonlyArray<readonly [name: string, hex: string]>;
  /** Undefined follows light or dark mode. */
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const custom = value !== undefined && !colors.some(([, hex]) => hex === value);
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="swatches">
        <button
          type="button"
          className={`btn small ghost ${value === undefined ? 'active' : ''}`}
          onClick={() => onChange(undefined)}
          aria-pressed={value === undefined}
          title="Follows light or dark mode"
        >
          Auto
        </button>
        {colors.map(([name, hex]) => (
          <button
            key={hex}
            type="button"
            className={`swatch ${value === hex ? 'selected' : ''}`}
            style={{ background: hex, color: isDark(hex) ? '#fff' : '#1f1f1d' }}
            onClick={() => onChange(hex)}
            aria-label={name}
            aria-pressed={value === hex}
          >
            {value === hex && <Icon name="check" size={13} />}
          </button>
        ))}
        <input
          type="color"
          className={`swatch ${custom ? 'selected' : ''}`}
          value={value ?? colors[0][1]}
          onChange={(e) => onChange(e.target.value)}
          title="Custom color"
          aria-label={`Custom ${label.toLowerCase()}`}
        />
      </div>
    </div>
  );
}

function NotebookDialog({
  title,
  action,
  initialTitle,
  initialColor,
  isNew,
  onCancel,
  onSubmit,
}: {
  title: string;
  action: string;
  initialTitle: string;
  initialColor: string;
  isNew?: boolean;
  onCancel: () => void;
  onSubmit: (title: string, color: string, layout: Layout, paper: Paper) => void;
}) {
  const [name, setName] = useState(initialTitle);
  const [color, setColor] = useState(initialColor);
  const [layout, setLayout] = useState<Layout>('infinite');
  const [chosen, setPattern] = useState<Pattern | null>(null);
  const [background, setBackground] = useState<string>();
  const [grid, setGrid] = useState<string>();
  // Until one is picked, each layout starts with the page it always had.
  const pattern = chosen ?? (layout === 'a4' ? 'plain' : 'dots');
  const submit = () =>
    onSubmit(name, color, layout, { pattern, color: background, grid: pattern === 'plain' ? undefined : grid });

  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit}>
            {action}
          </button>
        </>
      }
    >
      <label className="field">
        <span>Name</span>
        <input
          autoFocus
          value={name}
          placeholder="Untitled notebook"
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
      </label>
      {isNew && (
        <div className="field">
          <span>Layout</span>
          <div className="layouts">
            {(['infinite', 'a4'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={`btn ${layout === value ? 'primary' : 'ghost'}`}
                onClick={() => setLayout(value)}
                aria-pressed={layout === value}
              >
                {value === 'infinite' ? 'Infinite canvas' : 'A4 pages'}
              </button>
            ))}
          </div>
          <p className="layout-hint">
            {layout === 'a4' ? 'Fixed A4 pages; add more as you go.' : 'One endless page you can pan and zoom.'} This
            can't be changed later.
          </p>
        </div>
      )}
      {isNew && (
        <>
          <div className="field">
            <span>Page</span>
            <div className="layouts">
              {PATTERNS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`btn ${pattern === value ? 'primary' : 'ghost'}`}
                  onClick={() => setPattern(value)}
                  aria-pressed={pattern === value}
                >
                  {PATTERN_NAMES[value]}
                </button>
              ))}
            </div>
          </div>
          <ColorField label="Background" colors={PAPER_COLORS} value={background} onChange={setBackground} />
          {pattern !== 'plain' && (
            <ColorField label="Grid color" colors={GRID_COLORS} value={grid} onChange={setGrid} />
          )}
        </>
      )}
      <div className="field">
        <span>Cover</span>
        <div className="swatches">
          {NOTEBOOK_COLORS.map((c) => (
            <button
              key={c}
              className={`swatch ${color === c ? 'selected' : ''}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
              aria-label={`${COVER_NAMES[NOTEBOOK_COLORS.indexOf(c)]} cover`}
              aria-pressed={color === c}
              type="button"
            >
              {color === c && <Icon name="check" size={13} />}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
