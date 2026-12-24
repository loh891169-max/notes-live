import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { exportNotebook, importNotebook } from '../lib/backup';
import { deleteNotebook, listNotebooks, putNotebook, updateNotebook } from '../db/db';
import { defaultPattern, NOTEBOOK_COLORS, PAGE_SIZES, UNTITLED, type Layout, type NotebookRecord, type PageSize, type Paper } from '../db/types';
import { clearDrafts, takeDrafts } from '../lib/drafts';
import { newId } from '../lib/id';
import { isEnter } from '../lib/keys';
import { navigateToNotebook } from '../lib/router';
import { timeAgo } from '../lib/time';
import { Icon } from './Icon';
import { GitHubDialog } from './GitHubDialog';
import { loadSettings, upload } from '../lib/sync';
import { useTheme } from '../state/theme';
import { Modal } from './Modal';
import { PaperFields } from './PaperFields';
import { ThemeToggle } from './ThemeToggle';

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
  // A ref, as state may lag behind a quick second tap.
  const uploading = useRef(false);

  async function sendToGitHub(notebook: NotebookRecord) {
    const settings = loadSettings();
    if (!settings) return setGithub(true);
    if (uploading.current) return;
    uploading.current = true;
    setError(null);
    setMessage(`Uploading "${notebook.title}"…`);
    try {
      const sent = await upload(settings, notebook.id, (q) => window.confirm(q));
      const done = sent ? `Uploaded "${notebook.title}" to GitHub.` : null;
      setMessage(done);
      setTimeout(() => setMessage((now) => (now === done ? null : now)), 5000);
    } catch (err) {
      console.error(err);
      setMessage(null);
      setError(`Could not upload "${notebook.title}". ${(err as Error).message}`);
    } finally {
      uploading.current = false;
    }
  }

  async function openBackup(file: File) {
    try {
      await importNotebook(file);
      setNotebooks(await listNotebooks());
      setError(null);
    } catch (err) {
      console.error(err);
      const full = (err as Error).name === 'QuotaExceededError';
      setError(
        `Could not import "${file.name}". ${full ? 'Storage is full: free up space, then try again.' : 'Choose a .notes.json file exported from Notes Live.'}`,
      );
    }
  }

  /** Closes the dialog and says so if `work` fails, such as when storage is full. */
  async function attempt(what: string, work: Promise<void>) {
    setError(null);
    try {
      await work;
    } catch (err) {
      console.error(err);
      setDialog(null);
      setError(`Could not ${what}. Free up storage if it is full, then try again.`);
    }
  }

  async function createNotebook(title: string, color: string, layout: Layout, paper: Paper) {
    const record: NotebookRecord = {
      id: newId(),
      title: title.trim() || UNTITLED,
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
    const updated = await updateNotebook(notebook.id, { title: title.trim() || UNTITLED, color, updatedAt: Date.now() });
    // Gone if another tab deleted it.
    setNotebooks((items) => items?.flatMap((n) => (n.id === notebook.id ? (updated ?? []) : n)) ?? null);
    setDialog(null);
  }

  async function removeNotebook(notebook: NotebookRecord) {
    await deleteNotebook(notebook.id);
    // clearDrafts only removes drafts this tab has taken.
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
          {/* Also while loading, so the header does not shift when the notebooks arrive. */}
          {notebooks?.length !== 0 && (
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

        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}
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
              Draw and write on an endless canvas or on fixed-size pages. Your work is saved in this browser.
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
                onExport={() => void attempt(`export "${notebook.title}"`, exportNotebook(notebook.id))}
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
          onSubmit={(title, color, layout, paper) => void attempt('create the notebook', createNotebook(title, color, layout, paper))}
        />
      )}

      {dialog?.kind === 'rename' && (
        <NotebookDialog
          title="Edit notebook"
          action="Save changes"
          initialTitle={dialog.notebook.title}
          initialColor={dialog.notebook.color}
          onCancel={() => setDialog(null)}
          onSubmit={(title, color) => void attempt('save the changes', renameNotebook(dialog.notebook, title, color))}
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
              <button className="btn danger" onClick={() => void attempt('delete the notebook', removeNotebook(dialog.notebook))}>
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
          {notebook.layout && notebook.layout !== 'infinite' ? `${PAGE_SIZES[notebook.layout]?.name ?? 'Pages'} · ` : ''}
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
  const nameRef = useRef<HTMLInputElement>(null);
  // Not autoFocus, which Preact leaves to the browser. A layout effect runs before Modal picks something to focus.
  useLayoutEffect(() => nameRef.current?.focus(), []);
  const [color, setColor] = useState(initialColor);
  const [layout, setLayout] = useState<Layout>('infinite');
  const [look, setLook] = useState<Partial<Paper>>({});
  // Until a pattern is picked, each layout starts with the page it always had.
  const paper = { ...look, pattern: look.pattern ?? defaultPattern(layout) };
  // Each outcome closes the dialog, so a quick second tap must not submit again.
  const submitted = useRef(false);
  const submit = () => {
    if (submitted.current) return;
    submitted.current = true;
    onSubmit(name, color, layout, paper);
  };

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
          ref={nameRef}
          value={name}
          placeholder={UNTITLED}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => isEnter(e) && submit()}
        />
      </label>
      {isNew && (
        <div className="field">
          <span>Layout</span>
          <div className="layouts">
            <button
              type="button"
              className={`btn ${layout === 'infinite' ? 'primary' : 'ghost'}`}
              onClick={() => setLayout('infinite')}
              aria-pressed={layout === 'infinite'}
            >
              Infinite canvas
            </button>
            <button
              type="button"
              className={`btn ${layout !== 'infinite' ? 'primary' : 'ghost'}`}
              onClick={() => layout === 'infinite' && setLayout('a4')}
              aria-pressed={layout !== 'infinite'}
            >
              Fixed size
            </button>
            {layout !== 'infinite' && (
              <select aria-label="Page size" value={layout} onChange={(e) => setLayout(e.target.value as PageSize)}>
                {Object.entries(PAGE_SIZES).map(([key, { name, w, h }]) => (
                  <option key={key} value={key}>
                    {name} ({w} × {h})
                  </option>
                ))}
              </select>
            )}
          </div>
          <p className="layout-hint">
            {layout !== 'infinite'
              ? `Fixed ${PAGE_SIZES[layout].name} pages; add more as you go.`
              : 'One endless page you can pan and zoom.'}{' '}
            This can't be changed later.
          </p>
        </div>
      )}
      {isNew && <PaperFields paper={paper} onChange={(change) => setLook({ ...look, ...change })} />}
      <div className="field">
        <span>Cover</span>
        <div className="swatches">
          {NOTEBOOK_COLORS.map((c, i) => (
            <button
              key={c}
              className={`swatch ${color === c ? 'selected' : ''}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
              aria-label={`${COVER_NAMES[i]} cover`}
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
