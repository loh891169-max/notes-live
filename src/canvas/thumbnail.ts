import type { Layout, Paper, SceneObject } from '../db/types';
import { boundsOfObjects } from './geometry';
import { pageRect } from './pages';
import { renderScene } from './renderer';

const WIDTH = 480;
const HEIGHT = 360;
const PADDING = 26;

/** Small preview of a notebook's content for the library card. */
export function renderThumbnail(objects: SceneObject[], layout: Layout = 'infinite', dark = false, paper?: Paper): string {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // An A4 notebook previews its first page.
  const bounds = layout !== 'infinite' ? pageRect(0) : boundsOfObjects(objects);
  let camera = { x: 0, y: 0, zoom: 1 };
  if (bounds) {
    const bw = Math.max(bounds.w, 40);
    const bh = Math.max(bounds.h, 40);
    const zoom = Math.min((WIDTH - PADDING * 2) / bw, (HEIGHT - PADDING * 2) / bh, 2);
    camera = {
      zoom,
      x: WIDTH / 2 - (bounds.x + bounds.w / 2) * zoom,
      y: HEIGHT / 2 - (bounds.y + bounds.h / 2) * zoom,
    };
  }

  renderScene(ctx, objects, camera, {
    width: WIDTH,
    height: HEIGHT,
    dpr: 1,
    selected: [],
    showGrid: false,
    dark,
    paper,
    pages: layout !== 'infinite' ? 1 : undefined,
  });
  return canvas.toDataURL('image/jpeg', 0.82);
}
