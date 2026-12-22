export interface Vec {
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StrokePoint extends Vec {
  /** Stylus pressure, 0..1. Undefined for mouse/touch input. */
  p?: number;
}

export interface StrokeObject {
  id: string;
  type: 'stroke';
  points: StrokePoint[];
  color: string;
  width: number;
  bbox: Bounds;
}

export interface TextObject {
  id: string;
  type: 'text';
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  fontSize: number;
  color: string;
  fontFamily: string;
  bbox: Bounds;
}

export type ShapeKind = 'rect' | 'ellipse' | 'arrow';

export interface ShapeObject {
  id: string;
  type: 'shape';
  shape: ShapeKind;
  /** For rect/ellipse: top-left. For arrow: start point. */
  x: number;
  y: number;
  /** For arrows w/h keep their sign (direction); bbox is normalized. */
  w: number;
  h: number;
  stroke: string;
  fill: string;
  strokeWidth: number;
  bbox: Bounds;
}

export interface ImageObject {
  id: string;
  type: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  assetId: string;
  bbox: Bounds;
}

export type SceneObject = StrokeObject | TextObject | ShapeObject | ImageObject;

export interface Camera {
  x: number;
  y: number;
  zoom: number;
  /** Only on a stored camera: the canvas size it was made for, to fit it to another screen. */
  view?: { w: number; h: number };
}

export interface SceneData {
  notebookId: string;
  objects: SceneObject[];
  camera: Camera;
  updatedAt: number;
  pageCount?: number;
  /** Bumped on every write, so a stale tab cannot overwrite newer work. */
  rev?: number;
}

/** Fixed page sizes in CSS pixels (96 dpi). */
export const PAGE_SIZES = {
  a4: { name: 'A4', w: 794, h: 1123 },
  a5: { name: 'A5', w: 559, h: 794 },
  a3: { name: 'A3', w: 1123, h: 1587 },
  letter: { name: 'US Letter', w: 816, h: 1056 },
  legal: { name: 'US Legal', w: 816, h: 1344 },
  square: { name: 'Square', w: 1080, h: 1080 },
  slide: { name: '16:9 Slide', w: 1280, h: 720 },
};
export type PageSize = keyof typeof PAGE_SIZES;

/** Fixed when the notebook is created. Anything but infinite is pages of that size. */
export type Layout = 'infinite' | PageSize;

export const PATTERNS = ['plain', 'dots', 'grid'] as const;
export type Pattern = (typeof PATTERNS)[number];

export const defaultPattern = (layout: Layout): Pattern => (layout === 'infinite' ? 'dots' : 'plain');

/** How the page looks. A missing colour follows light or dark mode. */
export interface Paper {
  pattern: Pattern;
  color?: string;
  grid?: string;
}

export interface NotebookRecord {
  id: string;
  title: string;
  color: string;
  createdAt: number;
  updatedAt: number;
  thumbnail?: string;
  thumbnailDark?: string;
  objectCount: number;
  /** Missing on notebooks made before A4 pages existed: infinite. */
  layout?: Layout;
  /** Missing on older notebooks: dots on an infinite canvas, plain on A4. */
  paper?: Paper;
}

export interface AssetRecord {
  id: string;
  notebookId: string;
  blob: Blob;
  mime: string;
  w: number;
  h: number;
}

export type Tool =
  | 'select'
  | 'hand'
  | 'pen'
  | 'text'
  | 'shape'
  | 'eraser-object'
  | 'eraser-pixel';

/** Title of a notebook left unnamed. */
export const UNTITLED = 'Untitled notebook';

export const NOTEBOOK_COLORS = [
  '#c96f5c',
  '#d9a441',
  '#7f9c74',
  '#5f8fa6',
  '#8f7bb3',
  '#c47c9b',
  '#6f7f8f',
  '#a8855f',
] as const;

export const PAPER_COLORS = [
  ['White', '#ffffff'],
  ['Cream', '#fbf3dc'],
  ['Mint', '#e6f2e6'],
  ['Sky', '#e4eef8'],
  ['Charcoal', '#2b2b2b'],
  ['Navy', '#1c2740'],
] as const;

export const GRID_COLORS = [
  ['Grey', '#b8b8b8'],
  ['Blue', '#9db8d9'],
  ['Green', '#9cc3a5'],
  ['Red', '#e0a3a3'],
  ['Dark grey', '#5a5a5a'],
] as const;

export const INK_COLORS = [
  '#1f1f1d',
  '#d64545',
  '#2f6fbf',
  '#2f8f5b',
  '#b87a0a',
  '#8a4fc4',
] as const;
