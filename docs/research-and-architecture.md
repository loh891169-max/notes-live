# Local Notes Web App — Research & Architecture Plan

Target: iPad-first note-taking web app. Strict A4 pages, notebooks with their own
pages, pen / highlighter / text tools, PDF export, fully local storage, Apple Pencil
drawing with finger-ignored palm rejection.

Status: **architecture locked in from own research; two delegated research tracks
in progress** (A: iPad Pencil input details, B: storage + PDF export specifics).
Their findings will be appended below the "Pending agent reports" sections.

---

## 1. Product requirements (confirmed)

- Strict A4 page layout for every note page.
- Notebooks, each with its own set of pages.
- Tools: pen, highlighter, text (type) tool.
- **Most important feature: export notes to PDF.**
- Notes stored **fully locally** on the device (no server dependency).
- Target device: iPad (Safari / iPadOS), Apple Pencil required for drawing.
- Finger contact must NOT draw (scroll/pan/pinch allowed with finger).
- Users can load/import notes from their own device.

## 2. Own research findings (architecture track)

### 2.1 Framework: Vanilla TypeScript + Vite

- The app is one canvas-centric editor + notebook/page management UI. No complex
  shared state trees. React/Vue add bundle weight and indirection with no payoff.
- Vite gives fast dev server + tiny production bundle; deployable to any static host.
- Only one external runtime dependency planned: `perfect-freehand`.

### 2.2 Stroke engine: Perfect Freehand

- `perfect-freehand` (steveruizok) — TypeScript library producing smooth,
  pressure-sensitive stroke polygons from pointer points + pressure. De-facto
  standard for stylus web drawing (used by tldraw/scribl-style apps).
- Pen: thin base width, pressure-modulated width.
- Highlighter: wide constant width, semi-transparent (`globalAlpha`) with
  `globalCompositeOperation = 'multiply'` blending.
- Both tools share one pipeline; tool config differs only.

### 2.3 Rendering approach: two-layer canvas

- **Committed layer**: rasterized finished strokes (fast redraw).
- **Live layer**: redraw only the in-progress stroke each frame (low latency).
- Canvas sized by `devicePixelRatio` for crispness; logical coordinate space is
  fixed (see A4 math) and mapped via CSS scale, independent of screen size.

### 2.4 Text tool pattern

- Invisible/overlay `<textarea>` positioned at tap point captures iPad keyboard
  input + caret; committed text is rendered to canvas via `fillText` and the
  textarea is hidden again. This is the standard canvas-text technique
  (Rive, Concepts, RenderSDK all document this pattern).

### 2.5 A4 geometry & DPI math

- A4 = 210 × 297 mm.
- PDF unit = points, 72 pt/inch → **595 × 842 pt** page size.
- Raster equivalents: 150 dpi → **1240 × 1754 px**; 300 dpi → **2480 × 3508 px**.
- **Decision:** internal page coordinate space = 595 × 842 units (1 unit = 1 PDF
  point, 1:1 with the PDF page). All strokes/text stored in this space. Export
  rasterizes at a chosen DPI (default 150, quality option 300) when producing PDF.
- Aspect ratio 210:297 ≈ 0.7071 drives on-screen page layout (letterboxed page
  centered on screen with margins).

### 2.6 Sources (own track)

- perfect-freehand: https://github.com/steveruizok/perfect-freehand
- Canvas text: https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Drawing_text
- Canvas text overlay pattern: https://rive.app/docs/runtimes/web/text-and-key-input ,
  https://docs.rendleysdk.com/user-interface/editing-text
- A4 sizes: https://www.sodapdf.com/document-doctor/print-page/paper-sizes-in-pixels/ ,
  https://gradiently.design/guide/a4-size-in-pixels

## 3. Architecture (draft, to be confirmed by agent reports)

```
src/
  main.ts            — bootstrap
  core/
    page-model.ts    — notebook/page data model, A4 constants (595×842 units)
    strokes.ts       — stroke types, perfect-freehand rendering
    renderer.ts      — two-layer canvas renderer, DPR handling
    tools/           — pen.ts, highlighter.ts, text.ts
    input.ts         — pointer event handling, pen-only gating
    pdf-export.ts    — PDF generation (TBD: pdf-lib vs print pipeline)
  storage/
    db.ts            — local persistence (TBD: IndexedDB vs OPFS)
    import-export.ts — file import/export
  ui/
    notebooks.ts     — notebook manager views
    editor.ts        — page editor shell, toolbar
index.html
styles.css
```

Data model (provisional):

```ts
type Point = { x: number; y: number; p: number };           // A4-unit space, p = pressure
type Stroke = { tool: 'pen'|'highlighter'; color: string; points: Point[] };
type TextItem = { x: number; y: number; text: string; size: number; color: string };
type Page = { id: string; strokes: Stroke[]; texts: TextItem[] };
type Notebook = { id: string; name: string; pages: Page[] };
```

Vector stroke data (not raster images) is the default choice: small storage,
editable, re-render at any DPI for export. Raster cache per page may be added
for fast scroll thumbnails.

## 4. Pending agent reports

### 4.1 Agent A — iPad Apple Pencil input (in progress)

Topics: Pointer Events `pointerType === 'pen'` reliability on iPadOS; palm
rejection (`touch-action`, gesture events, stray finger touches); Pencil
pressure/tilt/eraser/hover availability in Safari; Safari canvas quirks (size
limits, double-tap zoom, safe areas, dynamic viewport); PWA considerations.

### 4.2 Agent B — local storage & PDF export (in progress)

Topics: IndexedDB vs OPFS vs localStorage on iPadOS incl. ITP 7-day eviction and
installed-PWA treatment; PDF export via jsPDF/pdf-lib/native print + where files
land on iPadOS (Share sheet, `<a download>`, Files app); File System Access API
status on iOS; vector-vs-raster storage trade-offs.

## 5. Decision checklist (to close after agent reports)

- [ ] Pencil/finger discrimination API + palm-rejection hardening recipe
- [ ] Storage backend choice (and PWA install recommendation)
- [ ] PDF export mechanism (library vs print) + file save path on iPadOS
- [ ] Import mechanism (`<input type=file>` vs share-sheet)