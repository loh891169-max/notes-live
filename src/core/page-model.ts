// Core data model: A4 page geometry in PDF points (595 x 842 @ 72dpi),
// and the vector note content model. Raster output is derived from this.

export const PAGE_WIDTH = 595; // pt
export const PAGE_HEIGHT = 842; // pt
export const PAGE_ASPECT = PAGE_WIDTH / PAGE_HEIGHT; // ~0.707 (A4)

export interface Point {
  x: number;
  y: number;
  p: number; // normalized pressure 0..1 (Apple Pencil)
}

export interface Stroke {
  tool: 'pen' | 'highlighter';
  color: string; // hex, e.g. #1c1c1e
  points: Point[];
}

export interface TextItem {
  x: number;
  y: number; // top-left of first line, in page points
  text: string; // may contain \n
  size: number; // font size in points
  color: string;
}

export interface PageContent {
  strokes: Stroke[];
  texts: TextItem[];
}

export interface PageMeta {
  id: string;
  notebookId: string;
  index: number; // 0-based, dense ordering
}

export interface NotebookMeta {
  id: string;
  name: string;
  pageIds: string[]; // ordered by index; pages store their own index too
  createdAt: number;
}

export interface BackupFile {
  format: 'local-notes';
  version: 1;
  exportedAt: string;
  notebooks: NotebookMeta[];
  pages: PageMeta[];
  contents: Record<string, PageContent>;
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function emptyContent(): PageContent {
  return { strokes: [], texts: [] };
}

export function cloneContent(c: PageContent): PageContent {
  return {
    strokes: c.strokes.map((s) => ({ tool: s.tool, color: s.color, points: s.points })),
    texts: c.texts.map((t) => ({ ...t }))
  };
}
