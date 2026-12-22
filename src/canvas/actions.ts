import type { SceneObject, Vec } from '../db/types';
import { newId } from '../lib/id';
import { useEditor } from '../state/editor';
import { boundsOfObjects, clamp, MIN_ZOOM, shiftObject, zoomAt } from './geometry';
import { PAGE_GAP, PAGE_H, offsetOntoPage, pageCamera, removePage } from './pages';

export function zoomBy(factor: number) {
  const st = useEditor.getState();
  const { w, h } = st.viewport;
  if (!w || !h) return;
  st.setCamera(zoomAt(st.camera, { x: w / 2, y: h / 2 }, factor));
}

export function resetZoom() {
  const st = useEditor.getState();
  const { w, h } = st.viewport;
  if (!w || !h) return;
  st.setCamera(zoomAt(st.camera, { x: w / 2, y: h / 2 }, 1 / st.camera.zoom));
}

export function zoomToFit() {
  const st = useEditor.getState();
  const { w, h } = st.viewport;
  if (!w || !h) return;
  if (st.layout !== 'infinite') {
    // Fit the width of whichever page is in the middle of the screen.
    st.setCamera(pageCamera(visiblePage(), w));
    return;
  }
  const bounds = boundsOfObjects(st.objects);
  if (!bounds) {
    st.setCamera({ x: w / 2, y: h / 2, zoom: 1 });
    return;
  }
  const pad = 80;
  const zoom = clamp(
    Math.min((w - pad * 2) / Math.max(bounds.w, 1), (h - pad * 2) / Math.max(bounds.h, 1)),
    MIN_ZOOM,
    2,
  );
  st.setCamera({
    zoom,
    x: w / 2 - (bounds.x + bounds.w / 2) * zoom,
    y: h / 2 - (bounds.y + bounds.h / 2) * zoom,
  });
}

/** The page in the middle of the screen. */
function visiblePage(): number {
  const { camera, viewport, pageCount } = useEditor.getState();
  const middle = (viewport.h / 2 - camera.y) / camera.zoom;
  return clamp(Math.floor(middle / (PAGE_H + PAGE_GAP)), 0, pageCount - 1);
}

export function deleteVisiblePage() {
  const st = useEditor.getState();
  if (st.pageCount < 2) return;
  const index = visiblePage();
  if (!window.confirm(`Delete page ${index + 1} and everything on it? You can undo this.`)) return;
  st.beginHistory();
  useEditor.setState({ objects: removePage(st.objects, index), pageCount: st.pageCount - 1, selectedIds: [] });
}

export function selectedObjects(): SceneObject[] {
  const { objects, selectedIds } = useEditor.getState();
  if (selectedIds.length === 0) return [];
  const ids = new Set(selectedIds);
  return objects.filter((o) => ids.has(o.id));
}

export function duplicateSelected() {
  const st = useEditor.getState();
  const chosen = selectedObjects();
  if (chosen.length === 0) return;
  const step = 16 / st.camera.zoom;
  const { x: dx, y: dy } = keepOnPage(chosen, step, step);
  const copies = chosen.map((o) => ({ ...shiftObject(o, dx, dy), id: newId() }));
  st.commitObjects([...st.objects, ...copies]);
  st.setSelection(copies.map((o) => o.id));
}

/** Trims a move of `objects` so they land on a page. */
export function keepOnPage(objects: SceneObject[], dx: number, dy: number): Vec {
  const { layout, pageCount } = useEditor.getState();
  const b = boundsOfObjects(objects);
  if (layout === 'infinite' || !b) return { x: dx, y: dy };
  const offset = offsetOntoPage({ ...b, x: b.x + dx, y: b.y + dy }, pageCount);
  return { x: dx + offset.x, y: dy + offset.y };
}
