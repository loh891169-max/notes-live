import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { pageCamera, setPageSize } from '../canvas/pages';
import type { Camera, Layout, NotebookRecord, Paper, SceneData, SceneObject, ShapeKind, Tool } from '../db/types';

const MAX_HISTORY = 80;
interface Snapshot {
  objects: SceneObject[];
  pageCount: number;
}

const DEFAULT_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'full' | 'conflict';

interface EditorStore {
  notebookId: string | null;
  title: string;
  notebookColor: string;
  layout: Layout;
  paper: Paper | undefined;
  pageCount: number;
  objects: SceneObject[];
  camera: Camera;
  cameraInitialized: boolean;
  viewport: { w: number; h: number };
  selectedIds: string[];
  tool: Tool;
  inkColor: string;
  strokeWidth: number;
  /** How far the pen lags behind to steady the line, 0 (off) to 0.9. */
  smoothing: number;
  eraserSize: number;
  shapeKind: ShapeKind;
  textSize: number;
  /** Whether fingers draw; if not, they move the page. Null until chosen: they draw until a pencil is used. */
  touchDraw: boolean | null;
  past: Snapshot[];
  future: Snapshot[];
  status: SaveStatus;
  /** A short message about something that failed. */
  notice: string | null;
  lastSavedAt: number | null;
  /** A drag that edits objects is in progress; save when it ends. */
  interacting: boolean;

  openNotebook: (notebook: NotebookRecord, scene?: SceneData) => void;
  closeNotebook: () => void;
  setTitle: (title: string) => void;
  addPage: () => void;
  setTool: (tool: Tool) => void;
  setInkColor: (color: string) => void;
  setStrokeWidth: (width: number) => void;
  setSmoothing: (smoothing: number) => void;
  setEraserSize: (size: number) => void;
  setShapeKind: (kind: ShapeKind) => void;
  setTextSize: (size: number) => void;
  setTouchDraw: (on: boolean) => void;
  setCamera: (camera: Camera) => void;
  setViewport: (w: number, h: number) => void;
  setSelection: (ids: string[]) => void;
  setStatus: (status: SaveStatus) => void;
  markSaved: () => void;
  setNotice: (notice: string | null) => void;

  beginHistory: () => void;
  setObjectsLive: (objects: SceneObject[]) => void;
  commitObjects: (objects: SceneObject[]) => void;
  addObject: (object: SceneObject) => void;
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
}

export const useEditor = create<EditorStore>()(persist((set, get) => ({
  notebookId: null,
  title: '',
  notebookColor: '#c96f5c',
  layout: 'infinite',
  paper: undefined,
  pageCount: 1,
  objects: [],
  camera: DEFAULT_CAMERA,
  cameraInitialized: false,
  viewport: { w: 0, h: 0 },
  selectedIds: [],
  tool: 'pen',
  inkColor: '#1f1f1d',
  strokeWidth: 2.5,
  smoothing: 0,
  eraserSize: 22,
  shapeKind: 'rect',
  textSize: 24,
  touchDraw: null,
  past: [],
  future: [],
  status: 'idle',
  notice: null,
  lastSavedAt: null,
  interacting: false,

  openNotebook: (notebook, scene) => {
    setPageSize(notebook.layout ?? 'infinite');
    set({
      notebookId: notebook.id,
      title: notebook.title,
      notebookColor: notebook.color,
      layout: notebook.layout ?? 'infinite',
      paper: notebook.paper,
      pageCount: scene?.pageCount ?? 1,
      objects: scene?.objects ?? [],
      camera: scene?.camera ?? DEFAULT_CAMERA,
      // A page camera from before sizes were stored may be made for any screen, so the canvas places a new one.
      cameraInitialized: Boolean(scene?.camera && (scene.camera.view || (notebook.layout ?? 'infinite') === 'infinite')),
      // The canvas fits the camera from this size to its own.
      viewport: scene?.camera.view ?? { w: 0, h: 0 },
      selectedIds: [],
      past: [],
      future: [],
      status: 'idle',
      notice: null,
      lastSavedAt: null,
      interacting: false,
    });
  },

  closeNotebook: () =>
    set({
      notebookId: null,
      title: '',
      layout: 'infinite',
      paper: undefined,
      pageCount: 1,
      objects: [],
      camera: DEFAULT_CAMERA,
      cameraInitialized: false,
      selectedIds: [],
      past: [],
      future: [],
      status: 'idle',
    }),

  setTitle: (title) => set({ title }),

  addPage: () => {
    const { layout, pageCount, camera, viewport } = get();
    if (layout === 'infinite') return;
    get().beginHistory();
    set({ pageCount: pageCount + 1, camera: pageCamera(pageCount, viewport.w, camera.zoom) });
  },

  setTool: (tool) =>
    set({ tool, selectedIds: tool === 'select' ? get().selectedIds : [] }),

  setInkColor: (inkColor) => set({ inkColor }),
  setStrokeWidth: (strokeWidth) => set({ strokeWidth }),
  setSmoothing: (smoothing) => set({ smoothing }),
  setEraserSize: (eraserSize) => set({ eraserSize }),
  setShapeKind: (shapeKind) => set({ shapeKind }),
  setTextSize: (textSize) => set({ textSize }),
  setTouchDraw: (touchDraw) => set({ touchDraw }),
  setCamera: (camera) => set({ camera, cameraInitialized: true }),
  setViewport: (w, h) => set({ viewport: { w, h } }),
  setSelection: (selectedIds) => set({ selectedIds }),
  setStatus: (status) => set({ status }),
  setNotice: (notice) => set({ notice }),
  markSaved: () => set({ status: 'saved', lastSavedAt: Date.now() }),

  beginHistory: () => {
    const { objects, pageCount, past } = get();
    const nextPast = past.length >= MAX_HISTORY ? past.slice(past.length - MAX_HISTORY + 1) : past;
    set({ past: [...nextPast, { objects, pageCount }], future: [] });
  },

  setObjectsLive: (objects) => set({ objects }),

  commitObjects: (objects) => {
    get().beginHistory();
    const ids = new Set(objects.map((o) => o.id));
    set({ objects, selectedIds: get().selectedIds.filter((id) => ids.has(id)) });
  },

  addObject: (object) => {
    get().beginHistory();
    set({ objects: [...get().objects, object] });
  },

  deleteSelected: () => {
    const { selectedIds, objects } = get();
    if (selectedIds.length === 0) return;
    const ids = new Set(selectedIds);
    get().commitObjects(objects.filter((o) => !ids.has(o.id)));
    set({ selectedIds: [] });
  },

  undo: () => {
    const { past, future, objects, pageCount } = get();
    if (past.length === 0) return;
    set({ ...past[past.length - 1], past: past.slice(0, -1), future: [...future, { objects, pageCount }], selectedIds: [] });
  },

  redo: () => {
    const { past, future, objects, pageCount } = get();
    if (future.length === 0) return;
    set({ ...future[future.length - 1], future: future.slice(0, -1), past: [...past, { objects, pageCount }], selectedIds: [] });
  },
}), {
  name: 'notes-live-tools',
  version: 1,
  // Orange was darkened for contrast; move a saved choice to the new swatch.
  migrate: (saved) => {
    const tools = saved as { inkColor?: string };
    return tools.inkColor === '#e09a18' ? { ...tools, inkColor: '#b87a0a' } : tools;
  },
  partialize: (s) => ({
    tool: s.tool,
    inkColor: s.inkColor,
    strokeWidth: s.strokeWidth,
    smoothing: s.smoothing,
    eraserSize: s.eraserSize,
    shapeKind: s.shapeKind,
    textSize: s.textSize,
    touchDraw: s.touchDraw,
  }),
}));
