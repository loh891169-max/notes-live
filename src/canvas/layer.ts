import type { Camera, SceneObject } from '../db/types';
import { inView, overhang, renderScene, type RenderOptions } from './renderer';

/** With this few objects on screen each zoom step is drawn sharp. With more, the picture is stretched until the zoom rests. */
const FEW = 100;
/** How long a zoom rests before the page is drawn sharp again, and how much of each frame that may take. */
const REST_MS = 100;
const SLICE_MS = 4;
/** More changed spots than this are redrawn as one. */
const MAX_SPOTS = 8;

type Look = Pick<RenderOptions, 'width' | 'height' | 'dpr' | 'dark' | 'paper' | 'pages'>;

/** Moves the camera to a whole device pixel, so a kept picture can be shifted without blurring. */
export function snapCamera(camera: Camera, dpr: number): Camera {
  return { ...camera, x: Math.round(camera.x * dpr) / dpr, y: Math.round(camera.y * dpr) / dpr };
}

/** The objects added, removed or replaced between two scenes. Objects that stay never change order. */
export function changedObjects(before: SceneObject[], after: SceneObject[]): SceneObject[] {
  const shorter = Math.min(before.length, after.length);
  let same = 0;
  while (same < shorter && before[same] === after[same]) same++;
  const was = new Set(before.slice(same));
  const is = new Set(after.slice(same));
  return [...[...was].filter((o) => !is.has(o)), ...[...is].filter((o) => !was.has(o))];
}

/**
 * Keeps the drawn page between frames, so a frame only draws what is new: the strip a pan uncovers,
 * or the spot where ink was added or erased. `redraw` is called when a better picture is ready.
 */
export function createLayer(redraw: () => void) {
  let front = document.createElement('canvas');
  let back = document.createElement('canvas');
  let shown: { objects: SceneObject[]; camera: Camera; look: Look } | null = null;
  /** False while the picture is stretched from another zoom. */
  let sharp = true;
  let timer = 0;
  let frame = 0;

  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
  const reset = () => {
    stop();
    shown = null;
    redraw();
  };
  const render = (canvas: HTMLCanvasElement, objects: SceneObject[], camera: Camera, look: Look, more?: Partial<RenderOptions>) =>
    renderScene(canvas.getContext('2d')!, objects, camera, { ...look, selected: [], onImageLoad: reset, ...more });

  function drawAll(objects: SceneObject[], camera: Camera, look: Look) {
    stop();
    for (const canvas of [front, back]) {
      const [w, h] = [Math.max(1, Math.round(look.width * look.dpr)), Math.max(1, Math.round(look.height * look.dpr))];
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    }
    render(front, objects, camera, look);
    sharp = true;
  }

  /** Redraws a box given in device pixels. */
  function drawBox(x1: number, y1: number, x2: number, y2: number, objects: SceneObject[], camera: Camera, look: Look) {
    const [l, t] = [Math.max(0, x1), Math.max(0, y1)];
    const [r, b] = [Math.min(front.width, x2), Math.min(front.height, y2)];
    const { dpr } = look;
    if (l < r && t < b) render(front, objects, camera, look, { region: { x: l / dpr, y: t / dpr, w: (r - l) / dpr, h: (b - t) / dpr } });
  }

  function moveTo(objects: SceneObject[], camera: Camera, look: Look) {
    const was = shown!.camera;
    const k = camera.zoom / was.zoom;
    const [W, H] = [front.width, front.height];
    const x = (camera.x - was.x * k) * look.dpr;
    const y = (camera.y - was.y * k) * look.dpr;
    // The part of the screen the old picture still covers. A stretched one has soft edges, so those are drawn again.
    const edge = k === 1 ? 0 : 1;
    const [x1, y1] = [Math.max(0, Math.round(x) + edge), Math.max(0, Math.round(y) + edge)];
    const [x2, y2] = [Math.min(W, Math.round(x + W * k) - edge), Math.min(H, Math.round(y + H * k) - edge)];
    const few = k !== 1 && inView(objects, camera, look).length <= FEW;
    if (few || k > 2 || k < 0.5 || x1 >= x2 || y1 >= y2) return drawAll(objects, camera, look);

    stop();
    const ctx = back.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (k === 1) ctx.drawImage(front, Math.round(x), Math.round(y));
    else ctx.drawImage(front, x, y, W * k, H * k);
    [front, back] = [back, front];
    drawBox(0, 0, W, y1, objects, camera, look);
    drawBox(0, y2, W, H, objects, camera, look);
    drawBox(0, y1, x1, y2, objects, camera, look);
    drawBox(x2, y1, W, y2, objects, camera, look);
    sharp &&= k === 1;
    if (!sharp) timer = window.setTimeout(sharpen, REST_MS);
  }

  /** Draws the page again at the new zoom, a little in each frame, while the stretched picture stays up. */
  function sharpen() {
    const { objects, camera, look } = shown!;
    const todo = inView(objects, camera, look);
    let next = 0;
    render(back, [], camera, look);
    const slice = () => {
      const end = performance.now() + SLICE_MS;
      while (next < todo.length && performance.now() < end) render(back, todo.slice(next, (next += 25)), camera, look, { onTop: true });
      if (next < todo.length) {
        frame = requestAnimationFrame(slice);
        return;
      }
      [front, back] = [back, front];
      // What changed meanwhile is drawn by the next paint.
      shown = { objects, camera, look };
      sharp = true;
      redraw();
    };
    slice();
  }

  function patch(objects: SceneObject[], camera: Camera, look: Look) {
    const { zoom } = camera;
    const { dpr } = look;
    // Two pixels more, for the soft edges of ink.
    let spots = changedObjects(shown!.objects, objects).map((o): [number, number, number, number] => {
      const [b, pad] = [o.bbox, overhang(o)];
      return [
        Math.floor(((b.x - pad) * zoom + camera.x) * dpr) - 2,
        Math.floor(((b.y - pad) * zoom + camera.y) * dpr) - 2,
        Math.ceil(((b.x + b.w + pad) * zoom + camera.x) * dpr) + 2,
        Math.ceil(((b.y + b.h + pad) * zoom + camera.y) * dpr) + 2,
      ];
    });
    if (spots.length > MAX_SPOTS) {
      spots = [spots.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])])];
    }
    for (const [x1, y1, x2, y2] of spots) drawBox(x1, y1, x2, y2, objects, camera, look);
  }

  return {
    /** Draws the page onto `ctx`. `camera` must come from snapCamera. */
    paint(ctx: CanvasRenderingContext2D, objects: SceneObject[], camera: Camera, look: Look) {
      const old = shown;
      if (!old || (Object.keys(look) as Array<keyof Look>).some((key) => look[key] !== old.look[key])) {
        drawAll(objects, camera, look);
      } else {
        // Ink that changed in the same frame as the page moved is drawn right after.
        const moved = camera.x !== old.camera.x || camera.y !== old.camera.y || camera.zoom !== old.camera.zoom;
        if (moved) moveTo(objects, camera, look);
        if (objects !== old.objects) patch(objects, camera, look);
      }
      shown = { objects, camera, look };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(front, 0, 0);
    },
    /** Draws everything afresh, as when the browser may have dropped the kept picture. */
    reset,
    stop,
  };
}
