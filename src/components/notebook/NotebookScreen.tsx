import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteAssets, getNotebook, loadScene, saveCamera, saveNotebook } from '../../db/db';
import { hasChanges } from '../../db/rev';
import { UNTITLED, type NotebookRecord, type SceneObject } from '../../db/types';
import { applyDrafts, clearDrafts, takeDrafts } from '../../lib/drafts';
import { navigateToLibrary, navigateToNotebook, readRoute } from '../../lib/router';
import { requestPersistence } from '../../lib/sync';
import { useEditor } from '../../state/editor';
import { renderThumbnail } from '../../canvas/thumbnail';
import { TEXT_FONT, withTextFont } from '../../canvas/text';
import { imageIds, resetImageCache } from '../../canvas/images';
import { CanvasStage } from './CanvasStage';
import { Toolbar } from './Toolbar';
import { ToolOptions } from './ToolOptions';
import { ZoomControls } from './ZoomControls';
import { TopBar } from './TopBar';
import { ReferenceWindow } from './ReferenceWindow';
import { Icon } from '../Icon';

type Phase = 'loading' | 'ready' | 'missing' | 'failed';

const LEAVE_UNSAVED = 'This notebook could not be saved. Leave and lose the unsaved changes?';

export function NotebookScreen({ notebookId }: { notebookId: string }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [reference, setReference] = useState(false);
  const notebookRef = useRef<NotebookRecord | null>(null);
  const readyRef = useRef(false);

  const revRef = useRef(0);
  /** The objects as last read or written, so a save only writes what differs. */
  const storedRef = useRef<SceneObject[] | undefined>(undefined);
  const saved = useRef<ReturnType<typeof useEditor.getState> | null>(null);
  /** What the stored preview shows. */
  const thumbnailOf = useRef<Pick<ReturnType<typeof useEditor.getState>, 'objects' | 'paper'> | null>(null);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const again = useRef<{ thumbnail?: boolean } | null>(null);

  const write = useCallback(async (opts?: { thumbnail?: boolean }) => {
    const st = useEditor.getState();
    if (!st.notebookId) return true;
    // Once another tab has won, this one must not write again.
    if (st.status === 'conflict') return false;
    const newThumbnail =
      opts?.thumbnail && (st.objects !== thumbnailOf.current?.objects || st.paper !== thumbnailOf.current?.paper);
    // Saving content makes other tabs with this notebook stop saving, so only do it when needed.
    const content = newThumbnail || hasChanges(st, saved.current);
    if (!content && st.camera === saved.current?.camera) return true;
    st.setStatus('saving');
    const camera = { ...st.camera, view: st.viewport };
    const now = Date.now();
    let thumbnail = notebookRef.current?.thumbnail;
    let thumbnailDark = notebookRef.current?.thumbnailDark;
    if (newThumbnail) {
      try {
        // Nothing drawn: leave the plain cover showing.
        const empty = st.objects.length === 0;
        thumbnail = empty ? undefined : renderThumbnail(st.objects, st.layout, false, st.paper);
        thumbnailDark = empty ? undefined : renderThumbnail(st.objects, st.layout, true, st.paper);
      } catch (err) {
        console.error('Thumbnail failed', err);
      }
    }
    const record: NotebookRecord = {
      id: st.notebookId,
      title: st.title.trim() || UNTITLED,
      color: st.notebookColor,
      createdAt: notebookRef.current?.createdAt ?? now,
      updatedAt: now,
      thumbnail,
      thumbnailDark,
      objectCount: st.objects.length,
      layout: st.layout,
      paper: st.paper,
    };
    let title = st.title;
    try {
      if (content) {
        const written = await saveNotebook(
          { notebookId: st.notebookId, objects: st.objects, camera, updatedAt: now, pageCount: st.pageCount },
          record,
          revRef.current,
          storedRef.current,
          notebookRef.current,
        );
        revRef.current = written.rev;
        storedRef.current = st.objects;
        notebookRef.current = written.record;
        if (written.record.title !== record.title) title = written.record.title;
        // Text added while this was saving still needs its draft.
        if (useEditor.getState().objects === st.objects) clearDrafts(st.notebookId);
        // This change is not on GitHub yet.
        requestPersistence(true).catch(() => undefined);
      } else {
        await saveCamera(st.notebookId, camera, revRef.current);
      }
      saved.current = { ...st, title };
      // Renamed in another tab: show that name, unless this one was edited meanwhile.
      const open = useEditor.getState();
      if (title !== st.title && open.notebookId === st.notebookId && open.title === st.title) open.setTitle(title);
      if (newThumbnail) thumbnailOf.current = { objects: st.objects, paper: st.paper };
      st.markSaved();
      return true;
    } catch (err) {
      console.error('Could not save notebook', err);
      saved.current = null;
      const name = (err as Error).name;
      st.setStatus(name === 'ConflictError' ? 'conflict' : name === 'QuotaExceededError' ? 'full' : 'error');
      return false;
    }
  }, []);

  // One write at a time; changes made during a write are saved straight after it.
  const persist = useCallback(
    (opts?: { thumbnail?: boolean }): Promise<boolean> => {
      if (inFlight.current) {
        again.current = { thumbnail: opts?.thumbnail || again.current?.thumbnail };
        return inFlight.current;
      }
      const run = (async () => {
        let ok = await write(opts);
        while (again.current) {
          const next = again.current;
          again.current = null;
          ok = await write(next);
        }
        inFlight.current = null;
        return ok;
      })();
      inFlight.current = run;
      return run;
    },
    [write],
  );

  useEffect(() => {
    let alive = true;
    readyRef.current = false;
    setPhase('loading');
    resetImageCache();
    (async () => {
      try {
        const [notebook, scene] = await Promise.all([
          getNotebook(notebookId),
          loadScene(notebookId),
          // Old text boxes are measured again in this font below. Opening goes on if it fails.
          document.fonts.load(`16px ${TEXT_FONT}`).catch(() => {}),
        ]);
        if (!alive) return;
        if (!notebook) {
          setPhase('missing');
          return;
        }
        notebookRef.current = notebook;
        revRef.current = scene?.rev ?? 0;
        storedRef.current = scene?.objects;
        // Old text boxes switch font here, before the saved copy is noted, so opening alone is not an edit.
        useEditor.getState().openNotebook(notebook, scene && { ...scene, objects: withTextFont(scene.objects) });
        saved.current = useEditor.getState();
        thumbnailOf.current = { objects: saved.current.objects, paper: saved.current.paper };
        const objects = applyDrafts(saved.current.objects, takeDrafts(notebookId));
        // Otherwise they are cleared once the text put back is saved.
        if (objects === saved.current.objects) clearDrafts(notebookId);
        useEditor.setState({ objects });
        readyRef.current = true;
        setPhase('ready');
      } catch (err) {
        console.error(err);
        if (alive) setPhase('failed');
      }
    })();
    return () => {
      alive = false;
    };
  }, [notebookId]);

  useEffect(() => {
    if (phase !== 'ready') return;
    // The canvas has placed the first camera by now; that is not a change to save.
    if (saved.current) saved.current = { ...saved.current, camera: useEditor.getState().camera };
    // Text put back from a draft.
    if (hasChanges(useEditor.getState(), saved.current)) void persist();
    let timer: number | undefined;
    const unsubscribe = useEditor.subscribe((state, previous) => {
      if (!readyRef.current) return;
      const released = previous.interacting && !state.interacting && state.objects !== saved.current?.objects;
      const content =
        released ||
        (!state.interacting && state.objects !== previous.objects) ||
        state.pageCount !== previous.pageCount;
      const later = state.camera !== previous.camera || state.paper !== previous.paper || state.title !== previous.title;
      if (!content && (state.interacting || !later)) return;
      window.clearTimeout(timer);
      // Work is saved at once. Panning, zooming, the page look and the title wait: they change many times a second.
      if (content) void persist();
      else timer = window.setTimeout(() => void persist(), 600);
    });
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const { status } = useEditor.getState();
      if (status === 'saving' || status === 'error' || status === 'full') e.preventDefault();
      // After the check: this text has a draft, so it needs no warning.
      commitOpenText();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    // Swiping back skips goBack, so it asks here. Capture, to run before the router leaves.
    const onHashChange = (e: HashChangeEvent) => {
      const { status } = useEditor.getState();
      if (!readyRef.current || readRoute() === notebookId || !['error', 'full', 'conflict'].includes(status)) return;
      if (window.confirm(LEAVE_UNSAVED)) return;
      e.stopImmediatePropagation();
      navigateToNotebook(notebookId);
    };
    window.addEventListener('hashchange', onHashChange, true);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void persist({ thumbnail: true });
    };
    const onPageHide = () => void persist({ thumbnail: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('hashchange', onHashChange, true);
    };
  }, [phase, persist, notebookId]);

  useEffect(() => {
    return () => {
      if (readyRef.current) void persist({ thumbnail: true });
      readyRef.current = false;
      resetImageCache();
    };
  }, [persist]);

  async function goBack() {
    // Not every browser moves focus to a tapped button.
    commitOpenText();
    const ok = await persist({ thumbnail: true });
    if (!ok && !window.confirm(LEAVE_UNSAVED)) return;
    if (ok) await dropDeletedImages();
    else clearDrafts(notebookId);
    readyRef.current = false;
    resetImageCache();
    useEditor.getState().closeNotebook();
    navigateToLibrary();
  }

  if (phase === 'loading') {
    return (
      <div className="notebook-loading">
        <div className="spinner" />
        <span>Opening notebook…</span>
      </div>
    );
  }

  if (phase === 'missing') {
    return (
      <div className="notebook-missing">
        <Icon name="text" size={30} />
        <h1>Notebook not found</h1>
        <p>It may have been deleted from this browser.</p>
        <button className="btn primary" onClick={navigateToLibrary}>
          Back to notebooks
        </button>
      </div>
    );
  }

  if (phase === 'failed') {
    return (
      <div className="notebook-missing">
        <Icon name="text" size={30} />
        <h1>Could not open this notebook</h1>
        <p>Something went wrong while opening it. Nothing was deleted. Reload to try again.</p>
        <button className="btn primary" onClick={() => window.location.reload()}>
          Reload
        </button>
        <button className="btn ghost" onClick={navigateToLibrary}>
          Back to notebooks
        </button>
      </div>
    );
  }

  return (
    <div className="notebook-screen">
      <TopBar onBack={() => void goBack()} reference={reference} onReference={() => setReference(!reference)} />
      <div className="canvas-area">
        <CanvasStage />
        <ToolOptions />
        <Toolbar />
        <ZoomControls />
        <ReferenceWindow notebookId={notebookId} open={reference} onClose={() => setReference(false)} />
        <Notice />
      </div>
    </div>
  );
}

/**
 * Frees the storage of pictures deleted since the notebook was opened: leaving ends the undo that could bring them back.
 * shortcut: closing the app instead of going back leaves them stored until the notebook is deleted; clean up on opening if that adds up.
 */
async function dropDeletedImages() {
  const { objects, past, future } = useEditor.getState();
  const kept = imageIds(objects);
  const gone = [...imageIds([...past, ...future].flatMap((s) => s.objects))].filter((id) => !kept.has(id));
  if (gone.length) await deleteAssets(gone).catch((err) => console.error('Could not free deleted pictures', err));
}

/** The text editor keeps its text on blur. */
function commitOpenText() {
  (document.activeElement as HTMLElement | null)?.blur();
}

function Notice() {
  const notice = useEditor((s) => s.notice);
  const conflict = useEditor((s) => s.status === 'conflict');
  const full = useEditor((s) => s.status === 'full');
  const failed = useEditor((s) => s.status === 'error');
  const setNotice = useEditor((s) => s.setNotice);
  const text = conflict
    ? 'This notebook changed in another tab. Reload to get the newer version; changes made here are not saved.'
    : full
      ? 'Storage is full, so your latest changes are not saved. Free up space, then make any edit to retry.'
      : failed
        ? 'Your latest changes could not be saved. Make any edit to retry.'
        : notice;
  if (!text) return null;
  return (
    <div className="notice" role="alert">
      <span>{text}</span>
      {conflict ? (
        <button className="btn ghost" onClick={() => window.location.reload()}>
          Reload
        </button>
      ) : (
        !full &&
        !failed && (
          <button className="btn ghost" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        )
      )}
    </div>
  );
}
