import { PAGE_SIZES, type Bounds, type Camera, type Layout, type PageSize, type SceneObject, type Vec } from '../db/types';
import { clamp, MIN_ZOOM, shiftObject, zoomAt } from './geometry';

/** The open notebook's page size, at 96 dpi so 100% zoom is roughly real size. Pages are stacked downwards. */
export let PAGE_W = PAGE_SIZES.a4.w;
export let PAGE_H = PAGE_SIZES.a4.h;
export const PAGE_GAP = 40;
/** Where a page's top sits on screen, clear of the zoom row. */
const PAGE_TOP = 76;

/** Only one notebook is open at a time, so its size is kept here rather than passed to every function. */
export function setPageSize(layout: Layout): void {
  // A layout from a backup or GitHub is not checked, so anything unknown is A4.
  ({ w: PAGE_W, h: PAGE_H } = Object.hasOwn(PAGE_SIZES, layout) ? PAGE_SIZES[layout as PageSize] : PAGE_SIZES.a4);
}

export function pageRect(index: number): Bounds {
  return { x: 0, y: index * (PAGE_H + PAGE_GAP), w: PAGE_W, h: PAGE_H };
}

/** Screen point at the middle of the part of a page that shows inside `view`, the canvas's box on screen. */
export function pageMiddleOnScreen(index: number, cam: Camera, view: { left: number; top: number; right: number; bottom: number }): Vec {
  const p = pageRect(index);
  const x1 = clamp(view.left + cam.x + p.x * cam.zoom, view.left, view.right);
  const x2 = clamp(view.left + cam.x + (p.x + p.w) * cam.zoom, view.left, view.right);
  const y1 = clamp(view.top + cam.y + p.y * cam.zoom, view.top, view.bottom);
  const y2 = clamp(view.top + cam.y + (p.y + p.h) * cam.zoom, view.top, view.bottom);
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}

/** The page under a world point, or -1 on the desk around the pages. */
export function pageIndexAt(p: Vec, count: number): number {
  const i = Math.floor(p.y / (PAGE_H + PAGE_GAP));
  if (i < 0 || i >= count || p.x < 0 || p.x > PAGE_W || p.y - pageRect(i).y > PAGE_H) return -1;
  return i;
}

export function clampToPage(p: Vec, index: number): Vec {
  const page = pageRect(index);
  return { x: clamp(p.x, page.x, page.x + page.w), y: clamp(p.y, page.y, page.y + page.h) };
}

/** How far to move a box so it sits on the page nearest its centre. */
export function offsetOntoPage(b: Bounds, count: number): Vec {
  const index = clamp(Math.floor((b.y + b.h / 2 + PAGE_GAP / 2) / (PAGE_H + PAGE_GAP)), 0, count - 1);
  const page = pageRect(index);
  const axis = (start: number, size: number, min: number, room: number) =>
    clamp(start, min, min + Math.max(0, room - size)) - start;
  return { x: axis(b.x, b.w, page.x, page.w), y: axis(b.y, b.h, page.y, page.h) };
}

/** Camera that fits the page width, with the given page's top near the top of the screen. */
export function pageCamera(index: number, viewportWidth: number, zoom?: number): Camera {
  const z = zoom ?? clamp((viewportWidth - 48) / PAGE_W, MIN_ZOOM, 1);
  return { zoom: z, x: (viewportWidth - PAGE_W * z) / 2, y: PAGE_TOP - pageRect(index).y * z };
}

/** The camera after the canvas goes from size `from` to `to`, as when an iPad turns or shares its screen. */
export function refitCamera(cam: Camera, from: { w: number; h: number }, to: { w: number; h: number }, infinite: boolean): Camera {
  const x = cam.x + (to.w - from.w) / 2;
  // Without pages, the middle of the screen stays in the middle.
  if (infinite) return { zoom: cam.zoom, x, y: cam.y + (to.h - from.h) / 2 };
  const fit = pageCamera(0, to.w).zoom;
  let zoom = (cam.zoom * fit) / pageCamera(0, from.w).zoom;
  // A page that was whole across the screen stays whole.
  if (PAGE_W * cam.zoom <= from.w && PAGE_W * zoom > to.w) zoom = fit;
  return zoomAt({ zoom: cam.zoom, x, y: cam.y }, { x: to.w / 2, y: PAGE_TOP }, zoom / cam.zoom);
}

/** The page a box belongs to, going by its centre. */
function pageOf(b: Bounds): number {
  return Math.max(0, Math.floor((b.y + b.h / 2 + PAGE_GAP / 2) / (PAGE_H + PAGE_GAP)));
}

export function removePage(objects: SceneObject[], index: number): SceneObject[] {
  return objects
    .filter((o) => pageOf(o.bbox) !== index)
    .map((o) => (pageOf(o.bbox) > index ? shiftObject(o, 0, -(PAGE_H + PAGE_GAP)) : o));
}
