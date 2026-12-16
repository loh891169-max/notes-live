// Pointer input, Apple Pencil-first.
// Only pointerType 'pen' draws; finger touches are ignored (scrolling/zoom
// gestures stay alive via touch-action: pan-* where needed — the editor sets
// touch-action: none on the paper itself).

import type { Point } from './page-model';

export interface InputCallbacks {
  /** Convert client coords to page-point coords. */
  toPage(clientX: number, clientY: number): Point;
  onStrokeStart(first: Point): void;
  onStrokeMove(points: Point[]): void;
  onStrokeEnd(): void;
  /** Pencil eraser tilt (buttons bit 5) — used to erase nearest stroke. */
  onEraser?(point: Point): void;
  /** When true, non-pen pointers (finger/mouse) may drive a stroke too —
   *  used by the eraser tool so it works with any pointer. */
  allowsOther?(e: PointerEvent): boolean;
}

let activePenId: number | null = null;
let activeOtherId: number | null = null;

export class PenInput {
  constructor(private el: HTMLElement, private cb: InputCallbacks) {
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.cancel);
    el.addEventListener('lostpointercapture', this.cancel);
    el.addEventListener('contextmenu', this.block);
  }

  private block = (e: Event) => e.preventDefault();

  private down = (e: PointerEvent) => {
    if (e.pointerType !== 'pen') {
      // Finger/mouse only allowed when the app opts in (eraser tool).
      if (!this.cb.allowsOther || !this.cb.allowsOther(e)) return;
      if (activePenId !== null || activeOtherId !== null) return; // single-stroke
      activeOtherId = e.pointerId;
    } else {
      if (activePenId !== null || activeOtherId !== null) return; // single-stroke
      activePenId = e.pointerId;
    }
    // Capture may throw if the pointer already went inactive (fast taps,
    // synthetic events); the stroke should still start without it.
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const pt = this.cb.toPage(e.clientX, e.clientY);
    if (e.pointerType === 'pen' && (e.buttons & 32) !== 0 && this.cb.onEraser) {
      this.cb.onEraser(pt);
      return;
    }
    this.cb.onStrokeStart(pt);
  };

  private move = (e: PointerEvent) => {
    const expected = e.pointerType === 'pen' ? activePenId : activeOtherId;
    if (e.pointerId !== expected) return;
    // Coalesced events give us the full Apple Pencil sample stream.
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    const pts: Point[] = [];
    for (const ev of events.length ? events : [e]) {
      pts.push(this.cb.toPage(ev.clientX, ev.clientY));
    }
    if (pts.length) this.cb.onStrokeMove(pts);
  };

  private up = (e: PointerEvent) => {
    if (e.pointerId !== activePenId && e.pointerId !== activeOtherId) return;
    activePenId = null;
    activeOtherId = null;
    this.cb.onStrokeEnd();
  };

  private cancel = (e: PointerEvent) => {
    if (e.pointerId !== activePenId && e.pointerId !== activeOtherId) return;
    activePenId = null;
    activeOtherId = null;
    this.cb.onStrokeEnd();
  };
}

/** True when the pointer event came from an Apple Pencil (or other pen). */
export function isPenEvent(e: PointerEvent): boolean {
  return e.pointerType === 'pen';
}
