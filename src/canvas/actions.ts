import { useEditor } from '../state/editor';
import { boundsOfObjects, clamp, zoomAt } from './geometry';
import { newId } from '../lib/id';
import { PAGE_GAP, PAGE_H, offsetOntoPage, pageCamera, removePage } from './pages';
import { shiftObject } from './geometry';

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
  if (st.layout === 'a4') {
    // Fit the width of whichever page is in the middle of the screen.
    const middle = (h / 2 - st.camera.y) / st.camera.zoom;
    st.setCamera(pageCamera(clamp(Math.floor(middle / (PAGE_H + PAGE_GAP)), 0, st.pageCount - 1), w));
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
    0.05,
    2,
  );
  st.setCamera({
    zoom,
    x: w / 2 - (bounds.x + bounds.w / 2) * zoom,
    y: h / 2 - (bounds.y + bounds.h / 2) * zoom,
  });
}

/** The page in the middle of the screen. */
export function visiblePage(): number {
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

export function duplicateSelected() {
  const st = useEditor.getState();
  const chosen = st.objects.filter((o) => st.selectedIds.includes(o.id));
  if (chosen.length === 0) return;
  let dx = 16 / st.camera.zoom;
  let dy = dx;
  const bounds = boundsOfObjects(chosen);
  if (st.layout === 'a4' && bounds) {
    const offset = offsetOntoPage({ ...bounds, x: bounds.x + dx, y: bounds.y + dy }, st.pageCount);
    dx += offset.x;
    dy += offset.y;
  }
  const copies = chosen.map((o) => ({ ...shiftObject(o, dx, dy), id: newId() }));
  st.commitObjects([...st.objects, ...copies]);
  st.setSelection(copies.map((o) => o.id));
}
