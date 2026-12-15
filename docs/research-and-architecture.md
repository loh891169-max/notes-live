# Local Notes Web App — Research & Architecture Plan

Target: iPad-first note-taking web app. Strict A4 pages, notebooks with their own
pages, pen / highlighter / text tools, PDF export, fully local storage, Apple Pencil
drawing with finger-ignored palm rejection.

Status: **complete.** Both delegated research tracks finished (A: iPad Pencil
input → §4.1, B: storage + PDF export → §4.2); findings consolidated and the
decision checklist closed in §5. Ready to build.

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

## 3. Architecture (final)

```
src/
  main.ts            — bootstrap
  core/
    page-model.ts    — notebook/page data model, A4 constants (595×842 units)
    strokes.ts       — stroke types, perfect-freehand rendering
    renderer.ts      — two-layer canvas renderer, DPR handling
    tools/           — pen.ts, highlighter.ts, text.ts
    input.ts         — pointer event handling, pen-only gating
    pdf-export.ts    — PDF generation: pdf-lib, per-page 150 DPI raster,
                       share({files}) on iOS / <a download> fallback
  storage/
    db.ts            — IndexedDB persistence (vector strokes = source of
                       truth; OPFS gated behind feature check, optional later)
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

### 4.1 Agent A — iPad Apple Pencil input (REPORT RECEIVED)

**Pointer Events are the authoritative input model on iPadOS.**

- `pointerType` is reliable: fingers → `"touch"`, Apple Pencil → `"pen"`.
  Filter at `pointerdown` with `e.pointerType !== 'pen'` → ignore. This is the
  core pen-vs-finger mechanism.
- Use pointer events only (`pointerdown/move/up/cancel`); ignore `touchstart`.
  Always handle `pointercancel` (system gestures) to end strokes cleanly.
- Feature-detect (`window.PointerEvent`, `'pressure' in window`), never UA-sniff.

**Palm rejection recipe:**

- `touch-action: none` on the drawing surface (stops scroll/pan/zoom +
  `pointercancel` storms while palm drags); `overscroll-behavior: none` on
  html/body (Safari 16+); `-webkit-touch-callout: none; user-select: none` on
  canvas to kill long-press callouts.
- Track the single drawing pen by `pointerId` (`activePenId`), ignore
  `pointermove` from other ids; `setPointerCapture()` on pen-down.
- `preventDefault()` on `gesturestart/change/end` as belt-and-braces vs pinch zoom.

**Apple Pencil feature matrix in Safari (iPadOS):**

| Feature | API | Notes |
|---|---|---|
| Pressure | `PointerEvent.pressure` (0–1) | All Pencil models. Finger = fixed 1.0 → never infer pencil-ness from pressure |
| Tilt | `tiltX/tiltY` (−90..90°) | Pencil 2 era |
| Barrel button | `button === 2` | Pencil 2 double-tap → map to tool switch / eraser |
| Eraser end | `buttons & 32` | Support inconsistent in Safari — feature-test on device, provide UI eraser fallback |
| Hover | pen `pointermove` w/ `buttons === 0` | Safari 16.1+ (iPadOS 16.1+), ~12 mm; Pencil 2 + M1-era iPads |
| Smooth sampling | `getCoalescedEvents()` | Use in `pointermove` with feature detection |
| Twist | `twist` | USB-C Pencil only; Safari support unverified |

**Safari canvas quirks:**

- **Hard limit: max canvas area 16,777,216 px (4096²).** Exceeding → blank
  canvas. A4 @ 2× DPR ≈ 3308×4678 ≈ 15.5M px — near the cap. Cap
  `dpr = Math.min(devicePixelRatio, 2)`. For >4096 px output, render in tiles
  ≤4000² and stitch.
- Near-cap canvases make full redraws costly → incremental stroke rendering +
  offscreen committed-bitmap + small live overlay; keep vector data as source
  of truth.
- `100vh` is wrong on iOS → use `100dvh` (+ fallback). Safe areas:
  `viewport-fit=cover` + `env(safe-area-inset-*)`.
- Stage Manager / multitasking windows resize arbitrarily → `ResizeObserver`,
  never assume fixed tablet size.
- Persist on `pointercancel` + `blur` (app switch) to avoid data loss.

**PWA on iPad:**

- No `beforeinstallprompt` on iOS — manual Share → Add to Home Screen. iOS 26
  (Sep 2025) made any website installable as a web app.
- Standalone PWAs get separate storage container; iOS evicts data of apps
  unused ~7 days. Mitigations: IndexedDB (more robust than localStorage),
  `navigator.storage.persist()` on first run (Safari largely grants installed
  PWAs), `navigator.storage.estimate()` pressure warning, user-visible export.
- Need `manifest.webmanifest` (`display: standalone`) + service worker for offline.

**Sources (key):** MDN Pointer Events; webkit.org/blog/13399 (Safari 16.1:
hover, overscroll-behavior, dvh); paperjs/paper.js#476 (4096² limit);
MDN `PointerEvent.pressure`; patrickhlauke.github.io/touch.

### 4.2 Agent B — local storage & PDF export (REPORT RECEIVED)

**Storage backend: IndexedDB primary; standalone-PWA install is the eviction
defense.**

- localStorage: ~5 KB/origin quota, synchronous, wiped with site data — unusable
  for stroke data.
- IndexedDB: async, large (device-disk-scale) quota, robust against normal
  browser cleanup — chosen as primary store. Vector strokes are the source of
  truth (§3); any raster is a derived cache only.
- **ITP 7-day cap does not apply to installed PWAs.** iOS evicts data of
  websites/Safari-tabs unused ~7 days, but a `display: standalone` Add-to-Home-Screen
  app gets a separate storage container treated like an app's. Mitigation stack:
  instruct users to install as PWA; call `navigator.storage.persist()` on first
  run (Safari largely grants it to installed PWAs); `navigator.storage.estimate()`
  + user-visible export if pressure appears.
- OPFS: `createSyncAccessHandle()` is worker-only and unavailable in Private
  Browsing; not needed for v1 — gated behind a feature check, optional later
  optimization. FS Access API (`showOpenFilePicker` etc.) is unsupported on
  iOS entirely.

**Storage math (vector-first):** a point `{x,y,p}` serializes to ~20–30 bytes
JSON; a typical pen stroke is ~50–300 points → ~1–9 KB/stroke. A dense page
(~200 strokes) ≈ 0.2–2 MB; a 50-page notebook ≈ 10–100 MB — comfortably inside
IndexedDB quotas, and far smaller than raster-per-page (1240×1754 PNG ≈ 0.5–2
MB/page *before* compression gains, and not re-renderable at 300 DPI).

**PDF export: pdf-lib, rasterized per page at 150 DPI.**

- pdf-lib creates true A4 pages natively (`PDFDocument.addPage([595, 842])` —
  our internal coordinate space is already in points, 1:1 mapping); no unit
  conversion needed anywhere.
- Pipeline: per page → draw strokes/text to an offscreen canvas at 150 DPI
  (1240×1754 px; 300 DPI quality option = 2480×3508) → PNG/JPEG →
  `page.drawImage()` → embed. One page at a time to stay under iOS canvas
  limits (§4.1).
- `window.print()` rejected as primary path: iPadOS print rendering of complex
  canvases is broken/partial and offers no reliable file output.

**File delivery on iPadOS: Web Share API with files.**

- `navigator.share({ files: [pdfFile] })` works on iOS 14+; the share sheet
  offers Save to Files, AirDrop, Books, etc. Must be invoked inside the user's
  tap handler (user-activation requirement).
- **A resolved share promise ≠ saved file** — the user can dismiss the sheet;
  treat export as "handed off", never confirm "saved".
- `<a download>` fallback for non-iPad browsers.

**Import: `<input type="file">` primary.**

- FS Access API unavailable on iOS → `<input type="file" accept=".json">` is
  the reliable path (Files app / share-sheet "Open in…"). Feature-detect
  `showOpenFilePicker` where available (desktop) for nicety only.
- Import format: JSON dump of notebooks/pages/strokes (§3 data model) —
  forward-compatible with any future export format.

**Sources (key):** MDN IndexedDB API; MDN Web Share API (`navigator.share`
files); web.dev "Storage for the web / reliability" (ITP, persisted storage);
pdf-lib docs (github.com/Hopding/pdf-lib); MDN File System Access API
(browser-support note: unsupported on iOS Safari).

## 5. Decision checklist (CLOSED)

- [x] **Pencil/finger discrimination** — Pointer Events, gate on
      `pointerType === 'pen'` at `pointerdown`; `touch-action: none` +
      `overscroll-behavior: none`; single `activePenId` +
      `setPointerCapture`; handle `pointercancel`; `getCoalescedEvents()`
      where available (§4.1).
- [x] **Storage backend** — IndexedDB primary (vector strokes as source of
      truth); standalone-PWA install + `navigator.storage.persist()` as ITP
      eviction defense; OPFS optional later behind feature check (§4.2).
- [x] **PDF export** — pdf-lib, `addPage([595, 842])` (native A4 pt), per-page
      offscreen raster at 150 DPI (300 DPI quality option), delivered via
      `navigator.share({ files })` inside the tap handler; `<a download>`
      fallback; `window.print()` rejected (§4.2).
- [x] **Import** — `<input type="file">` (JSON notebook dump);
      `showOpenFilePicker` enhancement only where supported (§4.2).