// Text tool: an invisible textarea overlaid on the page captures the iPad
// keyboard; committed text becomes a TextItem drawn into the page content.

import type { TextItem, Point } from '../page-model';

export interface TextToolOptions {
  color: string;
  size: number; // pt
  onCommit?: (item: TextItem) => void;
}

export class TextTool {
  private ta: HTMLTextAreaElement | null = null;
  private origin: Point | null = null;

  constructor(private opts: TextToolOptions) {}

  setOptions(opts: Partial<TextToolOptions>): void {
    Object.assign(this.opts, opts);
  }

  get active(): boolean {
    return this.ta !== null;
  }

  /** Begin editing at page point (x, y). pageToScreen maps page→client px. */
  begin(pageX: number, pageY: number, pageToScreen: (x: number, y: number) => { x: number; y: number }): void {
    this.cancel();
    const pos = pageToScreen(pageX, pageY);
    const ta = document.createElement('textarea');
    ta.style.position = 'fixed';
    ta.style.left = `${pos.x}px`;
    ta.style.top = `${pos.y}px`;
    ta.style.width = '1px';
    ta.style.height = '1px';
    ta.style.opacity = '0';
    ta.style.border = 'none';
    ta.style.outline = 'none';
    ta.style.resize = 'none';
    ta.style.padding = '0';
    ta.style.fontSize = '16px'; // keep iOS zoom from triggering
    ta.style.zIndex = '10';
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('spellcheck', 'false');
    document.body.appendChild(ta);
    this.ta = ta;
    this.origin = { x: pageX, y: pageY, p: 0 };
    ta.addEventListener('blur', () => this.commit());
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.cancel();
      }
    });
    requestAnimationFrame(() => ta.focus());
  }

  /** Commit the typed text (if any) as a TextItem. */
  commit(): TextItem | null {
    if (!this.ta || !this.origin) return null;
    const text = this.ta.value;
    const item: TextItem | null = text.trim()
      ? { x: this.origin.x, y: this.origin.y, text, size: this.opts.size, color: this.opts.color }
      : null;
    this.destroy();
    if (item) this.opts.onCommit?.(item);
    return item;
  }

  cancel(): void {
    if (this.ta) {
      this.ta.value = '';
      this.destroy();
    }
  }

  private destroy(): void {
    if (this.ta) {
      this.ta.remove();
      this.ta = null;
      this.origin = null;
    }
  }
}
