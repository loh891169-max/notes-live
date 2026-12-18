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
  expandBounds,
  hitObject,
  hitTopmost,
  type Handle,
  makeShape,
  normalizeBounds,
  resizeObject,
  screenToWorld,
  shiftObject,
  simplifyPoints,
  splitStroke,
  worldToScreen,
} from '../../canvas/geometry';
import { clampToPage, offsetOntoPage, pageCamera, pageIndexAt } from '../../canvas/pages';
import { duplicateSelected } from '../../canvas/actions';
import { onDark, renderScene } from '../../canvas/renderer';
import { measureText } from '../../canvas/text';
import { keepDraft } from '../../lib/drafts';
import { newId } from '../../lib/id';
import { insertImage } from '../../lib/insertImage';
import { TextEditor, type EditingText } from './TextEditor';

const TEXT_FONT = 'Inter, system-ui, sans-serif';
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
/** A touch this close to the pencil in time is the writing hand, not a finger. */
const PALM_MS = 500;
/** Up to PALM_MS after the pencil, one touch does nothing alone but a second finger makes a pinch. */
const AFTER_PEN_MS = 100;

type Gesture =
  | { kind: 'pan'; start: Vec; camera: Camera }
  | { kind: 'draw'; stroke: StrokeObject }
  | { kind: 'shape'; shape: ShapeObject; start: Vec }
  | { kind: 'erase-object'; last: Vec; pushed: boolean }
  | { kind: 'erase-pixel'; last: Vec; pushed: boolean }
  | { kind: 'marquee'; start: Vec; end: Vec; keep: string[] }
  | { kind: 'move'; start: Vec; originals: SceneObject[]; pushed: boolean }
  | { kind: 'resize'; handle: Handle; original: SceneObject; pushed: boolean };

export function CanvasStage() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const eraserCursorRef = useRef<HTMLDivElement>(null);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const frame = useRef(0);
  const gesture = useRef<Gesture | null>(null);
  const draft = useRef<SceneObject | null>(null);
  const pointers = useRef(new Map<number, Vec & { type: string }>());
  const penAt = useRef(-Infinity);
  /** A tool was picked since the pencil last touched the page, so its hovering is only it leaving. */
  const picked = useRef(false);
  /** Ignored touches that are still on the screen. */
  const palms = useRef(new Set<number>());
  /** When the first finger landed, and the page at that moment. */
  const touchStart = useRef<{ at: number; camera: Camera; objects: SceneObject[] } | null>(null);
  const pinch = useRef<{ dist: number; center: Vec; camera: Camera } | null>(null);
  const spaceDown = useRef(false);
  const editingRef = useRef<EditingText | null>(null);
  const drawRef = useRef<() => void>(() => undefined);
  /** The finished page, kept while a stroke is drawn so each frame only adds that stroke. */
  const backdrop = useRef<{ canvas: HTMLCanvasElement; of: unknown[] } | null>(null);

  const [tool, setToolState] = useState(() => useEditor.getState().tool);
  const [editing, setEditing] = useState<EditingText | null>(null);
  const [spaceActive, setSpaceActive] = useState(false);
  const isBlank = useEditor((s) => s.objects.length === 0);
  const isA4 = useEditor((s) => s.layout === 'a4');
  const paper = useEditor((s) => s.paper);
  const darkTheme = useTheme((s) => s.dark);

  useEffect(() => useEditor.subscribe((s) => setToolState(s.tool)), []);
  // Picking a tool means the hand left the page, so the next touch is a finger.
  useEffect(
    () =>
      useEditor.subscribe((s, prev) => {
        if (s.tool === prev.tool) return;
        penAt.current = -Infinity;
        picked.current = true;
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
    const view = {
      width: size.current.w,
      height: size.current.h,
      dpr: size.current.dpr,
      dark,
      paper: st.paper,
      pages: st.layout === 'a4' ? st.pageCount : undefined,
    };
    const selected = st.objects.filter((o) => st.selectedIds.includes(o.id));
    if (gesture.current?.kind === 'draw') {
      const of = [st.objects, st.camera, st.selectedIds, st.pageCount, st.paper, dark, size.current];
      const kept = (backdrop.current ??= { canvas: document.createElement('canvas'), of: [] });
      if (!of.every((v, i) => v === kept.of[i])) {
        kept.canvas.width = canvas.width;
        kept.canvas.height = canvas.height;
        kept.of = of;
        const onImageLoad = () => {
          kept.of = [];
          schedule();
        };
        renderScene(kept.canvas.getContext('2d')!, st.objects, st.camera, { ...view, selected, onImageLoad });
      }
      renderScene(ctx, [], st.camera, { ...view, selected: [], draft: draft.current, backdrop: kept.canvas });
      return;
    }
    renderScene(ctx, st.objects, st.camera, {
      ...view,
      selected,
      draft: draft.current,
      marquee:
        gesture.current?.kind === 'marquee'
          ? normalizeBounds(gesture.current.start.x, gesture.current.start.y, gesture.current.end.x, gesture.current.end.y)
          : undefined,
      editingId: editingRef.current?.id ?? null,
      onImageLoad: schedule,
    });
  }, [schedule]);

  useEffect(() => {
    drawRef.current = drawNow;
  }, [drawNow]);

  useEffect(() => useEditor.subscribe(() => schedule()), [schedule]);
  useEffect(() => useTheme.subscribe(() => schedule()), [schedule]);

  // Canvas sizing + initial camera placement.
  useEffect(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !canvas) return;
    const resize = () => {
      const rect = wrapper.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      size.current = { w: rect.width, h: rect.height, dpr };
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      const st = useEditor.getState();
      st.setViewport(rect.width, rect.height);
      if (!st.cameraInitialized) {
        st.setCamera(
          st.layout === 'a4' ? pageCamera(0, rect.width) : { x: rect.width / 2, y: rect.height / 2, zoom: 1 },
        );
      }
      schedule();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(wrapper);
    resize();
    return () => observer.disconnect();
  }, [schedule]);

  // iPadOS can take pencil strokes for handwriting-to-text (Scribble) unless the move is cancelled.
  // That includes the bars over the page: a pencil tap there starts handwriting that eats the next strokes.
  useEffect(() => {
    const area = canvasRef.current?.closest<HTMLElement>('.canvas-area');
    if (!area) return;
    const onTouchMove = (e: TouchEvent) => {
      // Sliders still need to drag.
      if (!(e.target as Element).closest('input')) e.preventDefault();
    };
    area.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => area.removeEventListener('touchmove', onTouchMove);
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
        const factor = Math.exp(-e.deltaY * 0.0018);
        const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, st.camera.zoom * factor));
        const world = screenToWorld(screen, st.camera);
        st.setCamera({ zoom, x: screen.x - world.x * zoom, y: screen.y - world.y * zoom });
      } else {
        st.setCamera({ ...st.camera, x: st.camera.x - e.deltaX, y: st.camera.y - e.deltaY });
      }
      schedule();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [schedule]);

  // Keyboard shortcuts.
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(el?.matches?.('textarea, input:not([type=range]), [contenteditable]'));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('.modal')) return;
      const st = useEditor.getState();
      const mod = e.ctrlKey || e.metaKey;

      if (e.code === 'Space') {
        // Space still has to press a focused button.
        if ((e.target as HTMLElement).closest?.('button, a, input')) return;
        spaceDown.current = true;
        setSpaceActive(true);
        e.preventDefault();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        st.setTool('select');
        st.setSelection(st.objects.map((o) => o.id));
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        st.redo();
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        const { w, h } = st.viewport;
        const zoom = 1;
        const world = screenToWorld({ x: w / 2, y: h / 2 }, st.camera);
        st.setCamera({ zoom, x: w / 2 - world.x * zoom, y: h / 2 - world.y * zoom });
        return;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        const { w, h } = st.viewport;
        const world = screenToWorld({ x: w / 2, y: h / 2 }, st.camera);
        const zoom = Math.min(MAX_ZOOM, st.camera.zoom * 1.2);
        st.setCamera({ zoom, x: w / 2 - world.x * zoom, y: h / 2 - world.y * zoom });
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        const { w, h } = st.viewport;
        const world = screenToWorld({ x: w / 2, y: h / 2 }, st.camera);
        const zoom = Math.max(MIN_ZOOM, st.camera.zoom / 1.2);
        st.setCamera({ zoom, x: w / 2 - world.x * zoom, y: h / 2 - world.y * zoom });
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        st.deleteSelected();
        return;
      }
      if (e.key.startsWith('Arrow') && st.selectedIds.length > 0) {
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) / st.camera.zoom;
        let dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        let dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        ({ x: dx, y: dy } = keepOnPage(st.objects.filter((o) => st.selectedIds.includes(o.id)), dx, dy));
        st.commitObjects(st.objects.map((o) => (st.selectedIds.includes(o.id) ? shiftObject(o, dx, dy) : o)));
        return;
      }
      if (e.key === 'Escape') {
        st.setSelection([]);
        return;
      }
      switch (e.key.toLowerCase()) {
        case 'v':
          st.setTool('select');
          break;
        case 'h':
          st.setTool('hand');
          break;
        case 'p':
          st.setTool('pen');
          break;
        case '?':
          window.dispatchEvent(new Event('show-help'));
          break;
        case 'n':
          if (!mod && !e.repeat) st.addPage();
          break;
        case 't':
          st.setTool('text');
          break;
        case 'r':
          st.setTool('shape');
          break;
        case 'e':
          st.setTool('eraser-object');
          break;
        case 'x':
          st.setTool('eraser-pixel');
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDown.current = false;
        setSpaceActive(false);
      }
    };
    const onBlur = () => {
      spaceDown.current = false;
      setSpaceActive(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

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

  const commitEditing = (value: string) => {
    const ed = editingRef.current;
    if (!ed) return;
    beginEditing(null);
    const st = useEditor.getState();
    const text = value.replace(/^\s+|\s+$/g, '');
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
    if (st.layout === 'a4') {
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

  function handleAt(object: SceneObject, screen: Vec, cam: Camera): Handle | null {
    if (object.type !== 'shape' && object.type !== 'image') return null;
    const b = object.bbox;
    const tl = worldToScreen({ x: b.x, y: b.y }, cam);
    const br = worldToScreen({ x: b.x + b.w, y: b.y + b.h }, cam);
    const corners: Array<{ h: Handle; p: Vec }> = [
      { h: 'nw', p: tl },
      { h: 'ne', p: { x: br.x, y: tl.y } },
      { h: 'sw', p: { x: tl.x, y: br.y } },
      { h: 'se', p: br },
    ];
    for (const corner of corners) {
      if (Math.abs(screen.x - corner.p.x) <= 9 && Math.abs(screen.y - corner.p.y) <= 9) return corner.h;
    }
    return null;
  }

  const eraseObjectsAt = (pt: Vec, radius: number) => {
    const st = useEditor.getState();
    const remaining = st.objects.filter((o) => !hitObject(o, pt, radius));
    if (remaining.length === st.objects.length) return;
    const g = gesture.current;
    if (g && (g.kind === 'erase-object' || g.kind === 'erase-pixel') && !g.pushed) {
      st.beginHistory();
      g.pushed = true;
    }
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
    const g = gesture.current;
    if (g && (g.kind === 'erase-object' || g.kind === 'erase-pixel') && !g.pushed) {
      st.beginHistory();
      g.pushed = true;
    }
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
    const held = Array.from(pointers.current.values());
    if (e.pointerType === 'touch') {
      // Primary means no other touch is down, so a lift was missed.
      if (e.isPrimary) palms.current.clear();
      if (palms.current.size || held.some((p) => p.type === 'pen') || e.timeStamp - penAt.current < AFTER_PEN_MS) {
        palms.current.add(e.pointerId);
        return;
      }
    }
    // preventDefault also stops the browser moving focus, so do it here: this
    // commits open text and frees the keyboard from the title, slider or a button.
    const focused = document.activeElement as HTMLElement | null;
    if (focused && focused !== document.body) {
      const typing = focused.matches('textarea, input:not([type=range])');
      focused.blur();
      // That click only finished the typing.
      if (typing) return;
    }
    const { camera, objects, touchDraw, setTouchDraw, setCamera } = useEditor.getState();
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
    } else if (e.pointerType === 'touch' && held.length === 0) {
      touchStart.current = { at: e.timeStamp, camera, objects };
    }
    const st = useEditor.getState();
    const screen = screenPoint(e);
    pointers.current.set(e.pointerId, { ...screen, type: e.pointerType });
    canvas.setPointerCapture(e.pointerId);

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

    // Unless fingers draw, one finger moves the page.
    if (e.button === 1 || st.tool === 'hand' || spaceDown.current || (e.pointerType === 'touch' && st.touchDraw === false)) {
      gesture.current = { kind: 'pan', start: screen, camera: st.camera };
      return;
    }

    const world = screenToWorld(screen, st.camera);
    const eraserRadius = st.eraserSize / 2 / st.camera.zoom;

    const creates = st.tool === 'pen' || st.tool === 'text' || st.tool === 'shape';
    if (creates && st.layout === 'a4' && pageIndexAt(world, st.pageCount) === -1) return;

    switch (st.tool) {
      case 'select': {
        const single = st.selectedIds.length === 1 ? st.objects.find((o) => o.id === st.selectedIds[0]) : undefined;
        if (single) {
          const handle = handleAt(single, screen, st.camera);
          if (handle) {
            useEditor.setState({ interacting: true });
            gesture.current = { kind: 'resize', handle, original: single, pushed: false };
            return;
          }
        }
        const hit = hitTopmost(st.objects, world, 5 / st.camera.zoom);
        if (!hit) {
          const keep = e.shiftKey ? st.selectedIds : [];
          st.setSelection(keep);
          gesture.current = { kind: 'marquee', start: world, end: world, keep };
          return;
        }
        if (e.shiftKey) {
          const ids = st.selectedIds.includes(hit.id)
            ? st.selectedIds.filter((id) => id !== hit.id)
            : [...st.selectedIds, hit.id];
          st.setSelection(ids);
          return;
        }
        let ids = st.selectedIds;
        if (!ids.includes(hit.id)) {
          ids = [hit.id];
          st.setSelection(ids);
        }
        const originals = st.objects.filter((o) => ids.includes(o.id));
        useEditor.setState({ interacting: true });
        gesture.current = { kind: 'move', start: world, originals, pushed: false };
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
        gesture.current = { kind: 'draw', stroke };
        schedule();
        return;
      }
      case 'text': {
        const hit = hitTopmost(
          st.objects.filter((o) => o.type === 'text'),
          world,
          6 / st.camera.zoom,
        );
        if (hit && hit.type === 'text') {
          beginEditing({
            id: hit.id,
            x: hit.x,
            y: hit.y,
            text: hit.text,
            fontSize: hit.fontSize,
            color: hit.color,
            fontFamily: hit.fontFamily,
          });
        } else {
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
        eraseObjectsAt(world, eraserRadius);
        return;
      case 'eraser-pixel':
        useEditor.setState({ interacting: true });
        gesture.current = { kind: 'erase-pixel', last: world, pushed: false };
        erasePixelsAt([world], eraserRadius);
        return;
    }
  }

  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const st = useEditor.getState();
    const screen = screenPoint(e);
    if (e.pointerType === 'pen' && !picked.current) penAt.current = e.timeStamp;
    // An ignored touch or a hovering pencil must not move anything.
    const down = pointers.current.has(e.pointerId);
    if (down || e.pointerType !== 'touch') updateEraserCursor(screen);
    if (!down) return;
    pointers.current.set(e.pointerId, { ...screen, type: e.pointerType });

    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = Array.from(pointers.current.values());
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const initial = pinch.current;
      const worldCenter = screenToWorld(initial.center, initial.camera);
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, initial.camera.zoom * (dist / initial.dist)));
      st.setCamera({
        zoom,
        x: center.x - worldCenter.x * zoom,
        y: center.y - worldCenter.y * zoom,
      });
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
        const native = e.nativeEvent;
        const batch = native.getCoalescedEvents?.() ?? [];
        const events = batch.length ? batch : [native];
        const rect = canvasRef.current!.getBoundingClientRect();
        const last = g.stroke.points[g.stroke.points.length - 1];
        for (const ev of events) {
          const p = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
          const w = onStartPage(g.stroke.points[0], screenToWorld(p, st.camera));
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
        const steps = Math.min(40, Math.ceil(dist / step));
        for (let i = 1; i <= steps; i++) {
          const p = {
            x: g.last.x + ((world.x - g.last.x) * i) / steps,
            y: g.last.y + ((world.y - g.last.y) * i) / steps,
          };
          eraseObjectsAt(p, eraserRadius);
        }
        if (steps === 0) eraseObjectsAt(world, eraserRadius);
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
        const original = g.original;
        if (original.type !== 'shape' && original.type !== 'image') break;
        const resized = resizeObject(original, g.handle, onStartPage({ x: original.x, y: original.y }, world));
        st.setObjectsLive(st.objects.map((o) => (o.id === original.id ? resized : o)));
        break;
      }
    }
    schedule();
  }

  function onPointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    palms.current.delete(e.pointerId);
    if (!pointers.current.delete(e.pointerId)) return;
    if (e.pointerType === 'pen') penAt.current = e.timeStamp;
    // The system took this touch back, usually because it was a palm.
    if (e.type === 'pointercancel' && e.pointerType === 'touch') cancelGesture();
    if (useEditor.getState().interacting) useEditor.setState({ interacting: false });
    if (pointers.current.size < 2) pinch.current = null;

    const st = useEditor.getState();
    const g = gesture.current;
    if (g) {
      if (g.kind === 'draw') {
        const simplified = simplifyPoints(g.stroke.points, 0.55 / Math.max(1, st.camera.zoom), g.stroke.width * 2);
        if (simplified.length >= 2) {
          g.stroke.points = simplified;
          g.stroke.bbox = boundsOfPoints(simplified, g.stroke.width / 2 + 1);
          st.addObject(g.stroke);
        } else if (simplified.length === 1) {
          st.addObject(g.stroke);
        }
        draft.current = null;
      } else if (g.kind === 'shape') {
        const minSize = 3;
        if (Math.abs(g.shape.w) > minSize || Math.abs(g.shape.h) > minSize) {
          st.addObject(g.shape);
        }
        draft.current = null;
      }
    }
    gesture.current = null;
    updateEraserCursor(screenPoint(e));
    schedule();
  }

  function onDoubleClick(e: ReactMouseEvent<HTMLCanvasElement>) {
    const st = useEditor.getState();
    const world = screenToWorld(screenPoint(e), st.camera);
    const hit = hitTopmost(
      st.objects.filter((o) => o.type === 'text'),
      world,
      6 / st.camera.zoom,
    );
    if (hit && hit.type === 'text') {
      st.setTool('text');
      beginEditing({
        id: hit.id,
        x: hit.x,
        y: hit.y,
        text: hit.text,
        fontSize: hit.fontSize,
        color: hit.color,
        fontFamily: hit.fontFamily,
      });
    }
  }

  function onDrop(e: ReactDragEvent<HTMLDivElement>) {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    const file = files.find((f) => f.type.startsWith('image/')) ?? files[0];
    if (!file) return;
    const world = screenToWorld(screenPoint(e), useEditor.getState().camera);
    void insertImage(file, world);
  }

  const cursorClass =
    tool === 'eraser-object' || tool === 'eraser-pixel'
      ? 'eraser'
      : tool === 'hand'
        ? 'hand'
        : tool === 'text'
          ? 'text'
          : tool === 'select'
            ? 'select'
            : 'crosshair';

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
        <p className="canvas-hint" style={{ backgroundColor: paper?.color }}>{isA4 ? 'Draw on the page.' : 'Draw anywhere.'} Press ? for shortcuts.</p>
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
  if (layout !== 'a4') return p;
  const index = pageIndexAt(start, pageCount);
  return index === -1 ? p : clampToPage(p, index);
}

/** Trim a move so the selection lands on a page. */
function keepOnPage(objects: SceneObject[], dx: number, dy: number): Vec {
  const { layout, pageCount } = useEditor.getState();
  const b = boundsOfObjects(objects);
  if (layout !== 'a4' || !b) return { x: dx, y: dy };
  const offset = offsetOntoPage({ ...b, x: b.x + dx, y: b.y + dy }, pageCount);
  return { x: dx + offset.x, y: dy + offset.y };
}

/** Only a pencil has real pressure; other ink keeps one width. */
function inkPoint({ x, y }: Vec, pointerType: string, pressure: number): StrokePoint {
  return pointerType === 'pen' ? { x, y, p: pressure } : { x, y };
}
