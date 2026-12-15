// Two-layer renderer: a committed offscreen bitmap + a live overlay for the
// in-progress stroke. DPR capped at 2 (iOS canvas max area ~16.7M px).

import type { PageContent, Stroke } from './page-model';
import { PAGE_WIDTH, PAGE_HEIGHT } from './page-model';
import { renderPageContent, drawStroke } from './strokes';

const MAX_DPR = 2;

export class PageRenderer {
  private base: HTMLCanvasElement;
  private overlay: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private octx: CanvasRenderingContext2D;
  private content: PageContent = { strokes: [], texts: [] };
  private live: Stroke | null = null;
  private scale = 1; // device px per page point

  constructor(private container: HTMLElement) {
    this.base = document.createElement('canvas');
    this.overlay = document.createElement('canvas');
    for (const c of [this.base, this.overlay]) {
      c.style.position = 'absolute';
      c.style.inset = '0';
      c.style.width = '100%';
      c.style.height = '100%';
    }
    this.overlay.style.pointerEvents = 'none';
    container.appendChild(this.base);
    container.appendChild(this.overlay);
    this.bctx = this.base.getContext('2d')!;
    this.octx = this.overlay.getContext('2d')!;
  }

  /** Resize canvases to match the container at the current device pixel ratio. */
  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    for (const c of [this.base, this.overlay]) {
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }
    // Page points → device px: fit 595x842 into the canvas.
    this.scale = Math.min(w / PAGE_WIDTH, h / PAGE_HEIGHT);
    this.redrawAll();
  }

  setContent(content: PageContent): void {
    this.content = content;
    this.redrawAll();
  }

  setLiveStroke(stroke: Stroke | null): void {
    this.live = stroke;
    this.redrawOverlay();
  }

  /** Client px → page points. */
  clientToPage(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.container.getBoundingClientRect();
    // Canvas fills container exactly and scale maps points→device px.
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const sx = (clientX - rect.left) * dpr;
    const sy = (clientY - rect.top) * dpr;
    return { x: sx / this.scale, y: sy / this.scale };
  }

  private applyBaseTransform(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
  }

  private redrawAll(): void {
    this.applyBaseTransform(this.bctx);
    renderPageContent(this.bctx, this.content);
    this.redrawOverlay();
  }

  private redrawOverlay(): void {
    this.octx.setTransform(1, 0, 0, 1, 0, 0);
    this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    if (this.live) {
      this.octx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      drawStroke(this.octx, this.live);
    }
  }
}
