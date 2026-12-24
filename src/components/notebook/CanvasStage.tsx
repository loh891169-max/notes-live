import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Camera, SceneObject, ShapeObject, StrokeObject, StrokePoint, TextObject, Vec } from '../../db/types';
import { useEditor } from '../../state/editor';
import { useTheme } from '../../state/theme';
import {
  boundsIntersect,
  boundsOfObjects,
  boundsOfPoints,
  clamp,
  eraserHits,
  expandBounds,
  hitTopmost,
  type Handle,
  handleCorners,
  makeShape,
  normalizeBounds,
  pointInBounds,
  resizeObject,
  scaleObject,
  screenToWorld,
  shiftObject,
  simplifyPoints,
  splitStroke,
  worldToScreen,
  zoomAt,
} from '../../canvas/geometry';
import { clampToPage, offsetOntoPage, pageCamera, pageIndexAt, pageRect, refitCamera } from '../../canvas/pages';
import { keepOnPage, selectedObjects } from '../../canvas/actions';
import { getImage, imageIds } from '../../canvas/images';
import { createLayer, snapCamera } from '../../canvas/layer';
import { onDark, renderScene } from '../../canvas/renderer';
import { measureText, TEXT_FONT } from '../../canvas/text';
import { recognizeShape } from '../../canvas/shapes';
import { keepDraft } from '../../lib/drafts';
import { newId } from '../../lib/id';
import { insertImage } from '../../lib/insertImage';
import { TextEditor, type EditingText } from './TextEditor';
import { useShortcuts } from './useShortcuts';

/** A touch this close to the pencil in time is the writing hand, not a finger. */
const PALM_MS = 500;
/** Up to PALM_MS after the pencil, one touch does nothing alone but a second finger makes a pinch. */
const AFTER_PEN_MS = 100;
/** Holding the pen this long at the end of a stroke snaps it to a clean shape. */
const HOLD_MS = 500;
/** Two pencil taps this close in time and place (screen px) switch between pen and eraser. Dots of a colon are further apart. */
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_PX = 8;
/** A second landing sooner than this is the pencil bouncing. */
const BOUNCE_MS = 50;
/** Fingers that all lift this soon, each within this many screen px of where it landed, are a tap: two undo, three redo. */
const FINGER_TAP_MS = 350;
const FINGER_TAP_PX = 10;

type Gesture =
  | { kind: 'pan'; start: Vec; camera: Camera }
  | { kind: 'draw'; stroke: StrokeObject; at: number; tip?: Vec; raw?: StrokeObject }
  | { kind: 'shape'; shape: ShapeObject; start: Vec }
  | { kind: 'erase-object'; last: Vec; pushed: boolean }
  | { kind: 'erase-pixel'; last: Vec; pushed: boolean }
  | { kind: 'marquee'; start: Vec; end: Vec; keep: string[] }
  /** `tap` is what to select if it lifts without moving. */
  | { kind: 'move'; start: Vec; originals: SceneObject[]; pushed: boolean; tap?: string[] }
  /** `grab` is from the pointer to the corner it holds. */
  | { kind: 'resize'; handle: Handle; originals: SceneObject[]; grab: Vec; pushed: boolean };

export function CanvasStage() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const eraserCursorRef = useRef<HTMLDivElement>(null);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  /** The last camera made for a new canvas size, and what it was made from. */
  const refit = useRef<{ camera: Camera; view: { w: number; h: number }; result: Camera } | null>(null);
  const frame = useRef(0);
  const gesture = useRef<Gesture | null>(null);
  const draft = useRef<SceneObject | null>(null);
  const pointers = useRef(new Map<number, Vec & { type: string }>());
  const penAt = useRef(-Infinity);
  /** Where the pen last came to rest while drawing, and the timer that snaps the stroke if it stays. */
  const hold = useRef<{ at: Vec; timer: number }>({ at: { x: 0, y: 0 }, timer: 0 });
  /** A tool was picked since the pencil last touched the page, so its hovering is only it leaving. */
  const picked = useRef(false);
  /** The pencil's last landing, until it moves: whether it is the second of two taps, and the page before the first. */
  const tap = useRef<(Vec & { at: number; second: boolean; before: Pick<ReturnType<typeof useEditor.getState>, 'objects' | 'past' | 'future'> }) | null>(null);
  /** The eraser mode a double tap goes back to. */
  const lastEraser = useRef<'eraser-object' | 'eraser-pixel'>('eraser-object');
  /** Ignored touches that are still on the screen. */
  const palms = useRef(new Set<number>());
  /** When the first finger landed, and the page at that moment. `down` is where each finger still down landed; `fingers` counts them all. */
  const touchStart = useRef<
    | (Pick<ReturnType<typeof useEditor.getState>, 'camera' | 'objects' | 'past' | 'future'> & {
        at: number;
        down: Map<number, Vec>;
        fingers: number;
        moved: boolean;
      })
    | null
  >(null);
  const pinch = useRef<{ dist: number; center: Vec; camera: Camera } | null>(null);
  const editingRef = useRef<EditingText | null>(null);
  const drawRef = useRef<() => void>(() => undefined);
  const layer = useRef<ReturnType<typeof createLayer> | null>(null);

  const tool = useEditor((s) => s.tool);
  const [editing, setEditing] = useState<EditingText | null>(null);
  const { spaceDown, spaceActive } = useShortcuts();
  const isBlank = useEditor((s) => s.objects.length === 0);
  const isA4 = useEditor((s) => s.layout !== 'infinite');
  const paper = useEditor((s) => s.paper);
  const darkTheme = useTheme((s) => s.dark);

  // Picking a tool means the hand left the page, so the next touch is a finger.
  useEffect(
    () =>
      useEditor.subscribe((s, prev) => {
        if (s.tool === prev.tool) return;
        penAt.current = -Infinity;
        picked.current = true;
        tap.current = null;
        if (prev.tool === 'eraser-object' || prev.tool === 'eraser-pixel') lastEraser.current = prev.tool;
      }),
    [],
  );

  const schedule = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      drawRef.current();
    });
  }, []);

  const drawNow = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.current.w === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const st = useEditor.getState();
    const { dark } = useTheme.getState();
    const look = {
      width: size.current.w,
      height: size.current.h,
      dpr: size.current.dpr,
      dark,
      paper: st.paper,
      pages: st.layout !== 'infinite' ? st.pageCount : undefined,
    };
    const camera = snapCamera(st.camera, look.dpr);
    const editingId = editingRef.current?.id;
    const objects = editingId ? st.objects.filter((o) => o.id !== editingId) : st.objects;
    layer.current ??= createLayer(schedule);
    layer.current.paint(ctx, objects, camera, look);
    renderScene(ctx, [], camera, {
      ...look,
      onTop: true,
      selected: selectedObjects(),
      draft: draft.current,
      marquee:
        gesture.current?.kind === 'marquee'
          ? normalizeBounds(gesture.current.start.x, gesture.current.start.y, gesture.current.end.x, gesture.current.end.y)
          : undefined,
    });
  }, [schedule]);

  useEffect(() => {
    drawRef.current = drawNow;
  }, [drawNow]);

  useEffect(() => useEditor.subscribe(() => schedule()), [schedule]);
  useEffect(() => useTheme.subscribe(() => schedule()), [schedule]);

  useEffect(() => {
    // iPadOS may drop the pictures canvases hold while the app is in the background.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') layer.current?.reset();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      layer.current?.stop();
    };
  }, []);

  // Also the pictures out of view: the preview in the library shows them all.
  useEffect(() => {
    for (const id of imageIds(useEditor.getState().objects)) getImage(id, schedule);
  }, [schedule]);

  // Canvas sizing + initial camera placement.
  useEffect(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !canvas) return;
    const resize = () => {
      const rect = wrapper.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const old = size.current;
      // Setting the same size again would still clear the canvas.
      if (!rect.width || (rect.width === old.w && rect.height === old.h && dpr === old.dpr)) return;
      size.current = { w: rect.width, h: rect.height, dpr };
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      // A pan or pinch still going would put the page back where it began. Drawing goes on.
      pinch.current = null;
      if (gesture.current?.kind === 'pan') gesture.current = null;
      const st = useEditor.getState();
      // Until the user moves the page, always fit from the same camera, so turning back restores it exactly.
      const from = refit.current?.result === st.camera ? refit.current : { camera: st.camera, view: st.viewport };
      st.setViewport(rect.width, rect.height);
      if (!st.cameraInitialized) {
        st.setCamera(
          st.layout !== 'infinite' ? pageCamera(0, rect.width) : { x: rect.width / 2, y: rect.height / 2, zoom: 1 },
        );
      } else if (from.view.w) {
        const result = refitCamera(from.camera, from.view, { w: rect.width, h: rect.height }, st.layout === 'infinite');
        refit.current = { ...from, result };
        st.setCamera(result);
      }
      // In this frame: resizing cleared the canvas, so waiting for the next would flash.
      drawRef.current();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(wrapper);
    resize();
    return () => observer.disconnect();
  }, []);

  // iPadOS takes pencil touches the page leaves alone (Scribble handwriting, double tap), and the pencil's
  // next touches then never reach the page, not even a touchstart. Pointer events still come when cancelled.
  useEffect(() => {
    const area = canvasRef.current?.closest<HTMLElement>('.canvas-area');
    if (!area) return;
    let several = false;
    const onTouch = (e: TouchEvent) => {
      const pen = Array.from(e.changedTouches).find((t) => (t as Touch & { touchType?: string }).touchType === 'stylus');
      const target = e.target as Element;
      if (!pen && target === canvasRef.current) {
        // Keeps away the iPadOS undo and redo bar. One finger is left alone, for its double click.
        if (e.type === 'touchstart') several = e.targetTouches.length > 1;
        if (several) e.preventDefault();
        return;
      }
      // Sliders still drag, and handwriting into the text box is wanted.
      if (!pen || target.closest('input, textarea')) return;
      e.preventDefault();
      // That also cancels the click, so the pencil presses buttons here.
      const button = target.closest('button');
      if (e.type === 'touchend' && button && document.elementFromPoint(pen.clientX, pen.clientY)?.closest('button') === button) button.click();
    };
    const types = ['touchstart', 'touchmove', 'touchend'] as const;
    for (const type of types) area.addEventListener(type, onTouch, { passive: false });
    return () => types.forEach((type) => area.removeEventListener(type, onTouch));
  }, []);

  // Wheel: zoom with ctrl/cmd (trackpad pinch), pan otherwise.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const st = useEditor.getState();
      if (e.ctrlKey || e.metaKey) {
        st.setCamera(zoomAt(st.camera, screen, Math.exp(-e.deltaY * 0.0018)));
      } else {
        st.setCamera({ ...st.camera, x: st.camera.x - e.deltaX, y: st.camera.y - e.deltaY });
      }
      schedule();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [schedule]);

  // Paste images anywhere in the notebook.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
      if (!file) return;
      const st = useEditor.getState();
      if (!st.notebookId) return;
      e.preventDefault();
      const center = screenToWorld({ x: st.viewport.w / 2, y: st.viewport.h / 2 }, st.camera);
      void insertImage(file, center);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const screenPoint = (e: { clientX: number; clientY: number }): Vec => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const updateEraserCursor = useCallback((screen: Vec | null) => {
    const el = eraserCursorRef.current;
    if (!el) return;
    const st = useEditor.getState();
    const isEraser = st.tool === 'eraser-object' || st.tool === 'eraser-pixel';
    if (!isEraser || !screen) {
      el.style.opacity = '0';
      return;
    }
    const d = st.eraserSize;
    el.style.opacity = '1';
    el.style.width = `${d}px`;
    el.style.height = `${d}px`;
    el.style.transform = `translate(${screen.x - d / 2}px, ${screen.y - d / 2}px)`;
    el.dataset.mode = st.tool;
  }, []);

  const beginEditing = (next: EditingText | null) => {
    editingRef.current = next;
    setEditing(next);
    schedule();
  };

  /** Opens the text under a world point for editing. False if there is none. */
  const editTextAt = (world: Vec): boolean => {
    const st = useEditor.getState();
    const hit = hitTopmost(st.objects.filter((o) => o.type === 'text'), world, 6 / st.camera.zoom);
    if (hit?.type !== 'text') return false;
    const { id, x, y, text, fontSize, color, fontFamily } = hit;
    beginEditing({ id, x, y, text, fontSize, color, fontFamily });
    return true;
  };

  const commitEditing = (value: string) => {
    const ed = editingRef.current;
    if (!ed) return;
    beginEditing(null);
    const st = useEditor.getState();
    const text = value.trim();
    if (text === ed.text) return;
    if (!text) {
      if (ed.id) {
        const remaining = st.objects.filter((o) => o.id !== ed.id);
        st.commitObjects(remaining);
        st.setSelection([]);
      }
      return;
    }
    const measured = measureText(text, ed.fontSize, ed.fontFamily);
    let { x, y } = ed;
    if (st.layout !== 'infinite') {
      const offset = offsetOntoPage({ x, y, w: measured.w, h: measured.h }, st.pageCount);
      x += offset.x;
      y += offset.y;
    }
    if (ed.id) {
      const existing = st.objects.find((o) => o.id === ed.id);
      if (existing && existing.type === 'text') {
        const updated: TextObject = {
          ...existing,
          text,
          x,
          y,
          w: measured.w,
          h: measured.h,
          bbox: { x, y, w: measured.w, h: measured.h },
        };
        if (st.notebookId) keepDraft(st.notebookId, { object: updated, before: existing.text });
        st.commitObjects(st.objects.map((o) => (o.id === ed.id ? updated : o)));
      }
      return;
    }
    const added: TextObject = {
      id: newId(),
      type: 'text',
      x,
      y,
      w: measured.w,
      h: measured.h,
      text,
      fontSize: ed.fontSize,
      color: ed.color,
      fontFamily: ed.fontFamily,
      bbox: { x, y, w: measured.w, h: measured.h },
    };
    if (st.notebookId) keepDraft(st.notebookId, { object: added, before: null });
    st.addObject(added);
  };

  /** What a press at `screen` takes hold of on the selection: a corner, or anywhere in its box to move it. */
  function selectionGrab(screen: Vec, cam: Camera): Handle | 'move' | null {
    const b = boundsOfObjects(selectedObjects());
    if (!b) return null;
    const tl = worldToScreen(b, cam);
    const br = worldToScreen({ x: b.x + b.w, y: b.y + b.h }, cam);
    const near = (outward: number, side: number) => outward <= 12 && outward >= -Math.min(12, side / 3);
    // Corners reach less far into a small box, so it can still be moved.
    const x = near(tl.x - screen.x, br.x - tl.x) ? 'w' : near(screen.x - br.x, br.x - tl.x) ? 'e' : null;
    const y = near(tl.y - screen.y, br.y - tl.y) ? 'n' : near(screen.y - br.y, br.y - tl.y) ? 's' : null;
    if (x && y) return `${y}${x}`;
    return pointInBounds(screen, expandBounds(normalizeBounds(tl.x, tl.y, br.x, br.y), 5)) ? 'move' : null;
  }

  /** A selection dragged by one corner. A lone shape or picture takes any shape; the rest keeps its proportions. */
  function resized({ handle, originals }: Extract<Gesture, { kind: 'resize' }>, to: Vec): SceneObject[] {
    const { layout, pageCount, camera } = useEditor.getState();
    const [only] = originals;
    if (originals.length === 1 && (only.type === 'shape' || only.type === 'image')) {
      return [resizeObject(only, handle, onStartPage({ x: only.x, y: only.y }, to))];
    }
    const b = boundsOfObjects(originals)!;
    const { held, fixed } = handleCorners(b, handle);
    const [dx, dy] = [held.x - fixed.x, held.y - fixed.y];
    const page = layout === 'infinite' ? -1 : pageIndexAt({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, pageCount);
    let most = Infinity;
    if (page !== -1) {
      const p = pageRect(page);
      const roomX = dx < 0 ? fixed.x - p.x : p.x + p.w - fixed.x;
      const roomY = dy < 0 ? fixed.y - p.y : p.y + p.h - fixed.y;
      most = Math.max(1, Math.min(roomX / b.w, roomY / b.h));
    }
    const least = Math.min(1, 16 / camera.zoom / Math.max(b.w, b.h));
    // How far along the box's diagonal the pointer is.
    const k = clamp(((to.x - fixed.x) * dx + (to.y - fixed.y) * dy) / (dx * dx + dy * dy), least, most);
    return originals.map((o) => scaleObject(o, fixed, k));
  }

  /** The first change of an erase saves an undo step; the rest of the drag joins it. */
  const recordEraseOnce = () => {
    const g = gesture.current;
    if (g && (g.kind === 'erase-object' || g.kind === 'erase-pixel') && !g.pushed) {
      useEditor.getState().beginHistory();
      g.pushed = true;
    }
  };

  const eraseObjectsAt = (path: Vec[], radius: number) => {
    const st = useEditor.getState();
    const swept = boundsOfPoints(path, radius);
    const remaining = st.objects.filter((o) => !boundsIntersect(o.bbox, swept) || !path.some((pt) => eraserHits(o, pt, radius)));
    if (remaining.length === st.objects.length) return;
    recordEraseOnce();
    st.setObjectsLive(remaining);
    st.setSelection([]);
  };

  const erasePixelsAt = (path: Vec[], radius: number) => {
    const st = useEditor.getState();
    const next: SceneObject[] = [];
    let changed = false;
    const swept = boundsOfPoints(path, radius);
    for (const obj of st.objects) {
      if (obj.type === 'stroke') {
        if (!boundsIntersect(obj.bbox, expandBounds(swept, obj.width))) {
          next.push(obj);
          continue;
        }
        const pieces = splitStroke(obj, path, radius, newId);
        if (pieces.length === 1 && pieces[0] === obj) next.push(obj);
        else {
          changed = true;
          next.push(...pieces);
        }
      } else {
        next.push(obj);
      }
    }
    if (!changed) return;
    recordEraseOnce();
    st.setObjectsLive(next);
    st.setSelection([]);
  };

  /** Undoes what a palm did, with no redo to bring it back. */
  const revert = () => {
    useEditor.getState().undo();
    useEditor.setState({ future: [] });
  };

  /** Drops what a touch had started, putting back anything it moved or erased. */
  const cancelGesture = () => {
    const g = gesture.current;
    if (g && 'pushed' in g && g.pushed) revert();
    draft.current = null;
    gesture.current = null;
    pinch.current = null;
    if (useEditor.getState().interacting) useEditor.setState({ interacting: false });
  };

  function onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas || e.button === 2) return;
    // Keep focus on the DOM text overlay we are about to open instead of the canvas.
    e.preventDefault();
    // Palm rejection: ignore touches while the pencil is down or has just been near,
    // and any that join an ignored one still resting on the screen...
    if (e.pointerType === 'touch' && e.isPrimary) {
      // Primary means no other touch is down, so a lift was missed. A finger still counted would make this one a pinch.
      palms.current.clear();
      touchStart.current?.down.clear();
      for (const [id, p] of pointers.current) {
        if (p.type !== 'touch') continue;
        pointers.current.delete(id);
        gesture.current = pinch.current = draft.current = null;
        useEditor.setState({ interacting: false });
      }
    }
    if (e.pointerType === 'pen') {
      // There is one pencil, so the last stroke is over. When it bounces, that lift can come after this landing, or never.
      for (const [id, p] of pointers.current) {
        if (p.type !== 'pen') continue;
        pointers.current.delete(id);
        endGesture();
      }
    }
    const held = Array.from(pointers.current.values());
    if (e.pointerType === 'touch') {
      if (palms.current.size || held.some((p) => p.type === 'pen') || e.timeStamp - penAt.current < AFTER_PEN_MS) {
        palms.current.add(e.pointerId);
        return;
      }
    }
    // preventDefault also stops the browser moving focus, so do it here: this
    // commits open text and frees the keyboard from the title, slider or a button.
    const focused = document.activeElement as HTMLElement | null;
    const typing = focused?.matches('textarea, input:not([type=range])');
    if (focused && focused !== document.body) focused.blur();
    const { camera, objects, past, future, touchDraw, setTouchDraw, setCamera } = useEditor.getState();
    if (e.pointerType === 'touch') {
      const start = touchStart.current;
      if (start?.down.size) {
        start.down.set(e.pointerId, screenPoint(e));
        start.fingers++;
      } else if (held.length === 0) {
        const down = new Map([[e.pointerId, screenPoint(e)]]);
        // Right after the pencil it may be the palm, which must not undo.
        const moved = e.timeStamp - penAt.current < PALM_MS;
        touchStart.current = { at: e.timeStamp, camera, objects, past, future, down, fingers: 1, moved };
      }
    }
    // That click only finished the typing.
    if (typing) return;
    if (e.pointerType === 'pen') {
      penAt.current = e.timeStamp;
      picked.current = false;
      if (touchDraw === null) setTouchDraw(false);
      // ...and drop a palm that landed first, with whatever it started.
      if (held.some((p) => p.type === 'touch')) {
        for (const [id, p] of pointers.current) {
          if (p.type !== 'touch') continue;
          pointers.current.delete(id);
          palms.current.add(id);
        }
        cancelGesture();
      }
      const palm = touchStart.current;
      touchStart.current = null;
      if (palm && e.timeStamp - palm.at < PALM_MS) {
        // It may have lifted already and left a mark.
        const { past, objects: now } = useEditor.getState();
        if (now !== palm.objects && past[past.length - 1]?.objects === palm.objects) revert();
        setCamera(palm.camera);
      }
    }
    const st = useEditor.getState();
    const screen = screenPoint(e);
    pointers.current.set(e.pointerId, { ...screen, type: e.pointerType });
    canvas.setPointerCapture(e.pointerId);
    if (e.pointerType === 'pen') {
      const last = tap.current;
      const near = last && Math.hypot(screen.x - last.x, screen.y - last.y) <= DOUBLE_TAP_PX;
      const gap = last ? e.timeStamp - last.at : Infinity;
      if (!near || gap >= BOUNCE_MS) {
        const second = Boolean(near && !last.second && gap < DOUBLE_TAP_MS);
        tap.current = { ...screen, at: e.timeStamp, second, before: second && last ? last.before : { objects: st.objects, past: st.past, future: st.future } };
      }
    }

    const touches = Array.from(pointers.current.values()).filter((p) => p.type === 'touch');
    if (e.pointerType === 'touch' && touches.length === 2) {
      cancelGesture();
      const [a, b] = Array.from(pointers.current.values());
      pinch.current = {
        dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        camera: st.camera,
      };
      schedule();
      return;
    }
    if (pointers.current.size > 1) return;
    // Likely the writing hand: it may only join a second finger in a pinch.
    if (e.pointerType === 'touch' && e.timeStamp - penAt.current < PALM_MS) return;

    const grabbed = st.tool === 'select' ? selectionGrab(screen, st.camera) : null;
    const fingerPans = e.pointerType === 'touch' && st.touchDraw === false;
    // Unless fingers draw, one finger moves the page, or the selection when it is on it.
    if (e.button === 1 || st.tool === 'hand' || spaceDown.current || (fingerPans && !grabbed)) {
      gesture.current = { kind: 'pan', start: screen, camera: st.camera };
      return;
    }

    const world = screenToWorld(screen, st.camera);
    const eraserRadius = st.eraserSize / 2 / st.camera.zoom;

    const creates = st.tool === 'pen' || st.tool === 'text' || st.tool === 'shape';
    if (creates && st.layout !== 'infinite' && pageIndexAt(world, st.pageCount) === -1) return;

    switch (st.tool) {
      case 'select': {
        if (grabbed && grabbed !== 'move') {
          const chosen = selectedObjects();
          const { held } = handleCorners(boundsOfObjects(chosen)!, grabbed);
          useEditor.setState({ interacting: true });
          gesture.current = { kind: 'resize', handle: grabbed, originals: chosen, grab: { x: held.x - world.x, y: held.y - world.y }, pushed: false };
          return;
        }
        const hit = hitTopmost(st.objects, world, 5 / st.camera.zoom);
        // Anywhere in the selection's box drags it, so thin ink need not be hit.
        const inBox = grabbed === 'move' && !e.shiftKey;
        if (!hit && !inBox) {
          const keep = e.shiftKey ? st.selectedIds : [];
          st.setSelection(keep);
          gesture.current = { kind: 'marquee', start: world, end: world, keep };
          return;
        }
        if (hit && e.shiftKey) {
          const ids = st.selectedIds.includes(hit.id)
            ? st.selectedIds.filter((id) => id !== hit.id)
            : [...st.selectedIds, hit.id];
          st.setSelection(ids);
          return;
        }
        const other = !hit || !st.selectedIds.includes(hit.id);
        if (hit && other && !inBox) st.setSelection([hit.id]);
        const originals = selectedObjects();
        useEditor.setState({ interacting: true });
        gesture.current = { kind: 'move', start: world, originals, pushed: false, tap: other && !fingerPans ? (hit ? [hit.id] : []) : undefined };
        return;
      }
      case 'pen': {
        const stroke: StrokeObject = {
          id: newId(),
          type: 'stroke',
          points: [inkPoint(world, e.pointerType, e.pressure)],
          color: st.inkColor,
          width: st.strokeWidth,
          bbox: { x: world.x, y: world.y, w: 0, h: 0 },
        };
        draft.current = stroke;
        const g: Gesture = { kind: 'draw', stroke, at: e.timeStamp };
        gesture.current = g;
        holdStill(g, screen);
        schedule();
        return;
      }
      case 'text': {
        if (!editTextAt(world)) {
          beginEditing({
            id: null,
            x: world.x,
            y: world.y,
            text: '',
            fontSize: st.textSize,
            color: st.inkColor,
            fontFamily: TEXT_FONT,
          });
        }
        return;
      }
      case 'shape': {
        const shape = makeShape(newId(), st.shapeKind, world.x, world.y, 0, 0, st.inkColor, 'none', Math.max(1.5, st.strokeWidth));
        draft.current = shape;
        gesture.current = { kind: 'shape', shape, start: world };
        schedule();
        return;
      }
      case 'eraser-object':
        useEditor.setState({ interacting: true });
        gesture.current = { kind: 'erase-object', last: world, pushed: false };
        eraseObjectsAt([world], eraserRadius);
        return;
      case 'eraser-pixel':
        useEditor.setState({ interacting: true });
        gesture.current = { kind: 'erase-pixel', last: world, pushed: false };
        erasePixelsAt([world], eraserRadius);
        return;
    }
  }

  function holdStill(g: Extract<Gesture, { kind: 'draw' }>, at: Vec) {
    clearTimeout(hold.current.timer);
    const timer = window.setTimeout(() => {
      if (gesture.current !== g || g.raw) return;
      const shape = recognizeShape(g.tip ? [...g.stroke.points, g.tip] : g.stroke.points);
      if (!shape) return;
      // A new object, because drawn ink is cached. The drawn one is kept in case the pen draws on.
      g.raw = g.stroke;
      g.stroke = { ...g.stroke, points: shape, bbox: boundsOfPoints(shape, g.stroke.width / 2 + 1) };
      draft.current = g.stroke;
      schedule();
    }, HOLD_MS);
    hold.current = { at, timer };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const st = useEditor.getState();
    const screen = screenPoint(e);
    if (e.pointerType === 'pen' && !picked.current) penAt.current = e.timeStamp;
    const landed = touchStart.current?.down.get(e.pointerId);
    if (landed && Math.hypot(screen.x - landed.x, screen.y - landed.y) > FINGER_TAP_PX) touchStart.current!.moved = true;
    // An ignored touch or a hovering pencil must not move anything.
    const down = pointers.current.has(e.pointerId);
    if (down || e.pointerType !== 'touch') updateEraserCursor(screen);
    if (!down) return;
    pointers.current.set(e.pointerId, { ...screen, type: e.pointerType });
    if (e.pointerType === 'pen' && tap.current && Math.hypot(screen.x - tap.current.x, screen.y - tap.current.y) > 4) tap.current = null;

    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = Array.from(pointers.current.values());
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const initial = pinch.current;
      // Zoom about where the fingers started, then follow them as they move.
      const zoomed = zoomAt(initial.camera, initial.center, dist / initial.dist);
      st.setCamera({ ...zoomed, x: zoomed.x + center.x - initial.center.x, y: zoomed.y + center.y - initial.center.y });
      schedule();
      return;
    }

    const g = gesture.current;
    if (!g) return;
    const world = screenToWorld(screen, st.camera);
    const eraserRadius = st.eraserSize / 2 / st.camera.zoom;

    switch (g.kind) {
      case 'pan': {
        st.setCamera({
          ...g.camera,
          x: g.camera.x + (screen.x - g.start.x),
          y: g.camera.y + (screen.y - g.start.y),
        });
        break;
      }
      case 'draw': {
        const moved = Math.hypot(screen.x - hold.current.at.x, screen.y - hold.current.at.y);
        if (g.raw && g.stroke.points.length === 2) {
          // A snapped line keeps its start, and its end follows the pen. A new object, because drawn ink is cached.
          const [from, to] = g.stroke.points;
          const points = [from, { ...to, ...onStartPage(from, world) }];
          g.stroke = { ...g.stroke, points, bbox: boundsOfPoints(points, g.stroke.width / 2 + 1) };
          draft.current = g.stroke;
          break;
        }
        if (g.raw) {
          // The hold was only a pause: drawing on brings back the stroke as drawn.
          if (moved < 12) break;
          g.stroke = g.raw;
          g.raw = undefined;
          draft.current = g.stroke;
        }
        // A hand never holds perfectly still, so only a real move restarts the hold.
        if (moved > 4) holdStill(g, screen);
        const native = e.nativeEvent;
        const batch = native.getCoalescedEvents?.() ?? [];
        const events = batch.length ? batch : [native];
        const rect = canvasRef.current!.getBoundingClientRect();
        for (const ev of events) {
          // Safari can send samples late or twice, and going back to them would double the line over itself.
          if (ev.timeStamp < g.at) continue;
          g.at = ev.timeStamp;
          // Compared with the newest point, so a burst of coalesced samples cannot pile up jitter.
          const last = g.stroke.points[g.stroke.points.length - 1];
          const p = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
          const tip = onStartPage(g.stroke.points[0], screenToWorld(p, st.camera));
          g.tip = tip;
          // Stabilizer: move only part of the way to the pen, so hand jitter averages out.
          const w = last ? { x: tip.x + (last.x - tip.x) * st.smoothing, y: tip.y + (last.y - tip.y) * st.smoothing } : tip;
          const point = inkPoint(w, e.pointerType, ev.pressure);
          if (last && Math.hypot(w.x - last.x, w.y - last.y) < 0.4 / Math.max(1, st.camera.zoom)) {
            // A dot is as thick as its hardest press. A new object, because drawn ink is cached.
            const [dot] = g.stroke.points;
            if (g.stroke.points.length === 1 && (point.p ?? 0) > (dot.p ?? 0)) {
              g.stroke = { ...g.stroke, points: [{ ...dot, p: point.p }] };
              draft.current = g.stroke;
            }
            continue;
          }
          g.stroke.points.push(point);
          if (g.stroke.points.length > 12000) break;
        }
        g.stroke.bbox = boundsOfPoints(g.stroke.points, g.stroke.width / 2 + 1);
        break;
      }
      case 'shape': {
        const end = onStartPage(g.start, world);
        const shape = makeShape(
          g.shape.id,
          g.shape.shape,
          g.start.x,
          g.start.y,
          end.x - g.start.x,
          end.y - g.start.y,
          g.shape.stroke,
          g.shape.fill,
          g.shape.strokeWidth,
        );
        g.shape = shape;
        draft.current = shape;
        break;
      }
      case 'erase-object': {
        const dist = Math.hypot(world.x - g.last.x, world.y - g.last.y);
        const step = Math.max(eraserRadius * 0.6, 1);
        const steps = clamp(Math.ceil(dist / step), 1, 40);
        const { last } = g;
        const path = Array.from({ length: steps }, (_, i) => ({
          x: last.x + ((world.x - last.x) * (i + 1)) / steps,
          y: last.y + ((world.y - last.y) * (i + 1)) / steps,
        }));
        eraseObjectsAt(path, eraserRadius);
        g.last = world;
        break;
      }
      case 'erase-pixel': {
        erasePixelsAt([g.last, world], eraserRadius);
        g.last = world;
        break;
      }
      case 'move': {
        const dx = world.x - g.start.x;
        const dy = world.y - g.start.y;
        if (!g.pushed) {
          if (Math.hypot(dx, dy) * st.camera.zoom < 1) return;
          st.beginHistory();
          g.pushed = true;
        }
        const held = keepOnPage(g.originals, dx, dy);
        const byId = new Map(g.originals.map((o) => [o.id, o]));
        st.setObjectsLive(
          st.objects.map((o) => {
            const original = byId.get(o.id);
            return original ? shiftObject(original, held.x, held.y) : o;
          }),
        );
        break;
      }
      case 'marquee': {
        g.end = world;
        // Another tool was picked mid-drag, which cleared the selection: leave it cleared.
        if (st.tool !== 'select') break;
        const box = normalizeBounds(g.start.x, g.start.y, world.x, world.y);
        const inside = st.objects.filter((o) => boundsIntersect(o.bbox, box)).map((o) => o.id);
        st.setSelection([...new Set([...g.keep, ...inside])]);
        break;
      }
      case 'resize': {
        if (!g.pushed) {
          st.beginHistory();
          g.pushed = true;
        }
        const byId = new Map(resized(g, { x: world.x + g.grab.x, y: world.y + g.grab.y }).map((o) => [o.id, o]));
        st.setObjectsLive(st.objects.map((o) => byId.get(o.id) ?? o));
        break;
      }
    }
    schedule();
  }

  function onPointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    palms.current.delete(e.pointerId);
    if (e.pointerType === 'touch') finishFingerTap(e);
    if (!pointers.current.delete(e.pointerId)) return;
    if (e.pointerType === 'pen') penAt.current = e.timeStamp;
    // The system took this touch back, usually because it was a palm.
    if (e.type === 'pointercancel' && e.pointerType === 'touch') cancelGesture();
    if (pointers.current.size < 2) pinch.current = null;
    endGesture();
    if (e.type === 'pointerup' && e.pointerType === 'pen') finishDoubleTap(e.timeStamp);
    updateEraserCursor(screenPoint(e));
    schedule();
  }

  function finishFingerTap(e: ReactPointerEvent<HTMLCanvasElement>) {
    const t = touchStart.current;
    if (!t?.down.delete(e.pointerId)) return;
    if (e.type === 'pointercancel') t.moved = true;
    if (t.down.size > 0 || t.moved || e.timeStamp - t.at >= FINGER_TAP_MS || (t.fingers !== 2 && t.fingers !== 3)) return;
    // Take back what the fingers did as they landed: ink, erasing (which clears the redo steps), zoom, an open text box.
    cancelGesture();
    if (editingRef.current) beginEditing(null);
    const { camera, objects, past, future } = t;
    useEditor.setState({ camera, objects, past, future });
    const { undo, redo } = useEditor.getState();
    if (t.fingers === 2) undo();
    else redo();
    // Or a pencil landing next would take the redo back as a palm's mark.
    touchStart.current = null;
  }

  /** Safari keeps the pencil's own double tap (on its side) from web pages, so two taps of the tip switch tools. */
  function finishDoubleTap(now: number) {
    const { tool, setTool } = useEditor.getState();
    const t = tap.current;
    const erasing = tool === 'eraser-object' || tool === 'eraser-pixel';
    if (!t?.second || now - t.at >= DOUBLE_TAP_MS || !(erasing || tool === 'pen')) return;
    // Takes back the dots, or what the taps erased.
    useEditor.setState(t.before);
    setTool(erasing ? 'pen' : lastEraser.current);
    // Unlike picking a tool in the toolbar, the hand is still on the page: keep ignoring the palm.
    penAt.current = now;
    picked.current = false;
  }

  /** Finishes what the pointer was doing, keeping what it drew. */
  function endGesture() {
    if (useEditor.getState().interacting) useEditor.setState({ interacting: false });
    const st = useEditor.getState();
    const g = gesture.current;
    if (g) {
      if (g.kind === 'draw') {
        // The smoothed line trails the pen: finish it where the pen lifted.
        const end = g.stroke.points[g.stroke.points.length - 1];
        if (!g.raw && g.tip && Math.hypot(g.tip.x - end.x, g.tip.y - end.y) > 0.4 / Math.max(1, st.camera.zoom)) {
          g.stroke.points.push({ ...end, ...g.tip });
        }
        // A snapped shape is clean already, and simplifying would drop its doubled corners.
        const simplified = g.raw ? g.stroke.points : simplifyPoints(g.stroke.points, 0.55 / Math.max(1, st.camera.zoom), g.stroke.width * 2);
        // A new object, because drawn ink is cached.
        st.addObject({ ...g.stroke, points: simplified, bbox: boundsOfPoints(simplified, g.stroke.width / 2 + 1) });
        draft.current = null;
      } else if (g.kind === 'shape') {
        const minSize = 3;
        if (Math.abs(g.shape.w) > minSize || Math.abs(g.shape.h) > minSize) {
          st.addObject(g.shape);
        }
        draft.current = null;
      } else if (g.kind === 'move' && g.tap && !g.pushed && st.tool === 'select') {
        st.setSelection(g.tap);
      }
    }
    gesture.current = null;
  }

  function onDoubleClick(e: ReactMouseEvent<HTMLCanvasElement>) {
    const st = useEditor.getState();
    if (st.tool === 'select' && editTextAt(screenToWorld(screenPoint(e), st.camera))) st.setTool('text');
  }

  function onDrop(e: ReactDragEvent<HTMLDivElement>) {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    const file = files.find((f) => f.type.startsWith('image/')) ?? files[0];
    if (!file) return;
    const world = screenToWorld(screenPoint(e), useEditor.getState().camera);
    void insertImage(file, world);
  }

  const cursorClass = tool.startsWith('eraser') ? 'eraser' : tool === 'hand' || tool === 'text' || tool === 'select' ? tool : 'crosshair';

  return (
    <div
      ref={wrapperRef}
      data-theme={onDark(paper, darkTheme) ? 'dark' : 'light'}
      className={`canvas-wrap cursor-${cursorClass} ${spaceActive ? 'space-pan' : ''}`}
      onDrop={onDrop}
      onDragOver={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvasRef}
        className="scene-canvas"
        role="img"
        aria-label="Drawing canvas. Press ? for keyboard shortcuts."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => updateEraserCursor(null)}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div ref={eraserCursorRef} className="eraser-cursor" />
      {isBlank && !editing && (
        <p
          className="canvas-hint"
          style={{ backgroundColor: paper?.color }}
        >{isA4 ? 'Draw on the page.' : 'Draw anywhere.'} Press ? for shortcuts.</p>
      )}
      {editing && (
        <TextEditor
          key={`${editing.id ?? 'new'}:${editing.x}:${editing.y}`}
          editing={editing}
          onCommit={commitEditing}
        />
      )}
    </div>
  );
}

/** On A4 notebooks, hold `p` inside the page that `start` is on. */
function onStartPage(start: Vec, p: Vec): Vec {
  const { layout, pageCount } = useEditor.getState();
  if (layout === 'infinite') return p;
  const index = pageIndexAt(start, pageCount);
  return index === -1 ? p : clampToPage(p, index);
}

/** Only a pencil has real pressure; other ink keeps one width. */
function inkPoint({ x, y }: Vec, pointerType: string, pressure: number): StrokePoint {
  return pointerType === 'pen' ? { x, y, p: pressure } : { x, y };
}
