// Editor view: one A4 page at a time, pen/highlighter/text/eraser tools, page
// navigation, and PDF export. All persistence goes through IndexedDB.

import { PAGE_WIDTH } from '../core/page-model';
import type { PageContent, PageMeta, Point, Stroke, TextItem } from '../core/page-model';
import { PageRenderer } from '../core/renderer';
import { PenInput } from '../core/input';
import { TextTool } from '../core/tools/text';
import { loadNotebooks, loadPages, loadContent, saveContent, addPage, deletePage } from '../storage/db';
import { exportNotebookPdf, shareOrDownload } from '../core/pdf-export';

type Tool = 'pen' | 'highlighter' | 'text' | 'eraser';

const COLORS = ['#1a1a1a', '#1e56d6', '#d63030', '#1e8e4e'];
const ERASE_RADIUS_PT = 14;

export async function openEditor(
  root: HTMLElement,
  onBack: () => void | Promise<void>,
  notebookId: string
): Promise<void> {
  const all = await loadNotebooks();
  const notebook = all.find((nb) => nb.id === notebookId);
  if (!notebook) {
    await onBack();
    return;
  }

  // ----- DOM skeleton -----------------------------------------------------
  root.innerHTML = '';
  const editor = document.createElement('div');
  editor.className = 'editor';

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';

  const backBtn = document.createElement('button');
  backBtn.className = 'tool-btn';
  backBtn.textContent = '‹';
  backBtn.title = 'Back to notebooks';

  const mkToolBtn = (label: string, title: string): HTMLButtonElement => {
    const b = document.createElement('button');
    b.className = 'tool-btn';
    b.textContent = label;
    b.title = title;
    return b;
  };
  const penBtn = mkToolBtn('✎', 'Pen (Apple Pencil)');
  const hlBtn = mkToolBtn('▨', 'Highlighter (Apple Pencil)');
  const txtBtn = mkToolBtn('T', 'Text (tap page to type)');
  const eraserBtn = mkToolBtn('⌫', 'Eraser (tap strokes to delete — any pointer)');

  const sep1 = document.createElement('div');
  sep1.className = 'toolbar-sep';

  const swatches: HTMLButtonElement[] = COLORS.map((c) => {
    const s = document.createElement('button');
    s.className = 'swatch';
    s.style.background = c;
    s.title = c;
    s.dataset.color = c;
    return s;
  });

  const spacer = document.createElement('div');
  spacer.className = 'spacer';

  const prevBtn = mkToolBtn('‹', 'Previous page');
  const indicator = document.createElement('span');
  indicator.className = 'page-indicator';
  const nextBtn = mkToolBtn('›', 'Next page');
  const addBtn = mkToolBtn('+', 'Add page');
  const delBtn = mkToolBtn('🗑', 'Delete page');

  const sep2 = document.createElement('div');
  sep2.className = 'toolbar-sep';

  const exportBtn = document.createElement('button');
  exportBtn.className = 'btn btn-primary';
  exportBtn.textContent = 'Export PDF';

  toolbar.append(
    backBtn, penBtn, hlBtn, txtBtn, eraserBtn, sep1,
    ...swatches, spacer,
    prevBtn, indicator, nextBtn, addBtn, delBtn, sep2, exportBtn
  );

  const paperOuter = document.createElement('div');
  paperOuter.className = 'paper-outer';
  const paper = document.createElement('div');
  paper.className = 'paper';
  paperOuter.appendChild(paper);

  editor.append(toolbar, paperOuter);
  root.appendChild(editor);

  // ----- State ------------------------------------------------------------
  let pages: PageMeta[] = [];
  let currentIndex = 0;
  let content: PageContent = { strokes: [], texts: [] };
  let tool: Tool = 'pen';
  let color = COLORS[0];
  let dirty = false;

  // ----- Renderer ---------------------------------------------------------
  const renderer = new PageRenderer(paper);
  renderer.resize();

  // ----- Text tool ---------------------------------------------------------
  const textTool = new TextTool({
    color,
    size: 16,
    onCommit: (item: TextItem) => {
      content.texts.push(item);
      renderer.setContent(content);
      scheduleSave();
    },
  });

  const pageToScreen = (x: number, y: number): { x: number; y: number } => {
    const rect = paper.getBoundingClientRect();
    const s = rect.width / PAGE_WIDTH;
    return { x: rect.left + x * s, y: rect.top + y * s };
  };

  // Finger tap places text only while the text tool is active.
  paper.addEventListener('pointerdown', (e) => {
    if (tool !== 'text') return;
    e.preventDefault();
    const { x, y } = renderer.clientToPage(e.clientX, e.clientY);
    textTool.begin(x, y, pageToScreen);
  });

  // ----- Pen input ---------------------------------------------------------
  let liveStroke: Stroke | null = null;

  function eraseAt(pt: Point): void {
    const r2 = ERASE_RADIUS_PT * ERASE_RADIUS_PT;
    // Remove the most recently drawn stroke touching the erased point.
    for (let i = content.strokes.length - 1; i >= 0; i--) {
      const s = content.strokes[i];
      if (s.points.some((p) => dist2(p, pt) <= r2)) {
        content.strokes.splice(i, 1);
        renderer.setContent(content);
        dirty = true;
        scheduleSave();
        break;
      }
    }
  }

  const penInput = new PenInput(paper, {
    toPage: (cx, cy) => {
      const { x, y } = renderer.clientToPage(cx, cy);
      return { x, y, p: 0.5 };
    },
    // The eraser tool works with any pointer (finger/mouse/pencil).
    allowsOther: () => tool === 'eraser',
    onStrokeStart: (pt) => {
      if (tool === 'text') return;
      textTool.commit();
      if (tool === 'eraser') {
        eraseAt(pt);
        return;
      }
      liveStroke = { tool, color, points: [pt] };
      renderer.setLiveStroke(liveStroke);
    },
    onStrokeMove: (pts) => {
      if (tool === 'eraser') {
        for (const p of pts) eraseAt(p);
        return;
      }
      if (!liveStroke) return;
      liveStroke.points.push(...pts);
      renderer.setLiveStroke(liveStroke);
    },
    onStrokeEnd: () => {
      if (!liveStroke) return;
      content.strokes.push(liveStroke);
      liveStroke = null;
      renderer.setContent(content);
      dirty = true;
      scheduleSave();
    },
    onEraser: (pt) => {
      if (tool === 'text') return;
      eraseAt(pt);
    },
  });

  // ----- Tool / color selection -------------------------------------------
  const setTool = (t: Tool): void => {
    tool = t;
    textTool.commit();
    penBtn.classList.toggle('active', t === 'pen');
    hlBtn.classList.toggle('active', t === 'highlighter');
    txtBtn.classList.toggle('active', t === 'text');
    eraserBtn.classList.toggle('active', t === 'eraser');
  };
  penBtn.addEventListener('click', () => setTool('pen'));
  hlBtn.addEventListener('click', () => setTool('highlighter'));
  txtBtn.addEventListener('click', () => setTool('text'));
  eraserBtn.addEventListener('click', () => setTool('eraser'));

  const setColor = (c: string): void => {
    color = c;
    textTool.setOptions({ color: c });
    for (const s of swatches) s.classList.toggle('active', s.dataset.color === c);
  };
  for (const s of swatches) {
    s.addEventListener('click', () => setColor(s.dataset.color!));
  }

  // ----- Page navigation ----------------------------------------------------
  async function showPage(index: number): Promise<void> {
    textTool.commit();
    await flushSave();
    currentIndex = Math.max(0, Math.min(index, pages.length - 1));
    content = await loadContent(pages[currentIndex].id);
    renderer.setContent(content);
    updateIndicator();
  }

  function updateIndicator(): void {
    indicator.textContent = pages.length
      ? `${currentIndex + 1} / ${pages.length}`
      : '0 / 0';
    prevBtn.disabled = currentIndex <= 0;
    nextBtn.disabled = currentIndex >= pages.length - 1;
    delBtn.disabled = pages.length === 0;
  }

  prevBtn.addEventListener('click', () => { void showPage(currentIndex - 1); });
  nextBtn.addEventListener('click', () => { void showPage(currentIndex + 1); });

  addBtn.addEventListener('click', async () => {
    textTool.commit();
    await flushSave();
    await addPage(notebook.id);
    pages = await loadPages(notebook.id);
    await showPage(pages.length - 1);
  });

  delBtn.addEventListener('click', async () => {
    if (pages.length === 0) return;
    const pm = pages[currentIndex];
    if (!window.confirm('Delete this page? This cannot be undone.')) return;
    textTool.commit();
    await flushSave();
    await deletePage(pm.id);
    pages = await loadPages(notebook.id);
    await showPage(Math.min(currentIndex, pages.length - 1));
  });

  backBtn.addEventListener('click', async () => {
    textTool.commit();
    await flushSave();
    await onBack();
  });

  // ----- PDF export -----------------------------------------------------------
  exportBtn.addEventListener('click', async () => {
    textTool.commit();
    await flushSave();
    exportBtn.disabled = true;
    exportBtn.textContent = 'Exporting…';
    try {
      const contents = new Map<string, PageContent>();
      const pagesMap = new Map<string, PageMeta>();
      for (const pm of pages) {
        pagesMap.set(pm.id, pm);
        contents.set(pm.id, await loadContent(pm.id));
      }
      const file = await exportNotebookPdf(notebook, pagesMap, contents, { dpi: 150 });
      await shareOrDownload(file);
    } catch (err) {
      console.error('PDF export failed', err);
      window.alert('PDF export failed.');
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = 'Export PDF';
    }
  });

  // ----- Saving -----------------------------------------------------------
  let saveTimer: number | null = null;
  let pending: Promise<void> | null = null;

  function scheduleSave(): void {
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => { void flushSave(); }, 600);
  }

  async function flushSave(): Promise<void> {
    if (saveTimer !== null) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!dirty || pages.length === 0) return;
    dirty = false;
    const pm = pages[currentIndex];
    const snapshot = content;
    pending = saveContent(pm.id, snapshot);
    await pending;
    pending = null;
  }

  window.addEventListener('beforeunload', () => { void flushSave(); });
  const onResize = (): void => renderer.resize();
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  // ----- Boot -------------------------------------------------------------
  pages = await loadPages(notebook.id);
  if (pages.length === 0) {
    await addPage(notebook.id);
    pages = await loadPages(notebook.id);
    currentIndex = 0;
    content = { strokes: [], texts: [] };
    renderer.setContent(content);
    updateIndicator();
  } else {
    await showPage(0);
  }
  setColor(COLORS[0]);
  setTool('pen');
  void penInput; // PenInput self-attaches; kept referenced for clarity.
}

function dist2(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}