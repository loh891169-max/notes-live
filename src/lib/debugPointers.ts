// TEMPORARY: on-screen pointer log for checking palm rejection on an iPad. Remove once fixed.
import { useEditor } from '../state/editor';

export function showPointerLog(): void {
  const box = document.createElement('pre');
  box.style.cssText =
    'position:fixed;left:0;bottom:0;z-index:99999;margin:0;padding:6px;max-height:45vh;width:60vw;overflow:hidden;' +
    'font:11px/1.3 monospace;background:rgba(0,0,0,.8);color:#0f0;pointer-events:none;white-space:pre-wrap';
  document.body.appendChild(box);
  const lines: string[] = [];
  const moves = new Map<number, number>();
  const start = performance.now();
  const log = (text: string) => {
    // Newest first, so the box never hides the latest lines.
    lines.unshift(text);
    if (lines.length > 16) lines.pop();
    box.textContent = lines.join('\n');
  };
  const where = (el: EventTarget | null) => {
    const node = el as HTMLElement | null;
    return node?.className && typeof node.className === 'string' ? node.className.split(' ')[0] : node?.tagName ?? '?';
  };
  for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const) {
    window.addEventListener(
      type,
      (e) => {
        const n = moves.get(e.pointerId) ?? 0;
        // Focus as the app sees it, before its own handler runs.
        const focusBefore = where(document.activeElement);
        if (type === 'pointerdown') moves.set(e.pointerId, 0);
        // Read after the app has handled the event.
        setTimeout(() => {
          const s = useEditor.getState();
          log(
            `${Math.round(e.timeStamp - start)} ${type.slice(7)} ${e.pointerType} #${e.pointerId}${e.isPrimary ? ' P' : ''}` +
              ` on ${where(e.target)}${type === 'pointerdown' ? '' : ` moves=${n}`} | tool=${s.tool} objs=${s.objects.length}` +
              ` focus=${focusBefore} btn=${e.button} busy=${s.interacting}`,
          );
        });
      },
      true,
    );
  }
  useEditor.subscribe((s, prev) => {
    if (s.objects.length !== prev.objects.length) log(`  objs ${prev.objects.length} -> ${s.objects.length}`);
  });
  window.addEventListener(
    'pointermove',
    (e) => {
      // A pointer moving that never went down: the browser held its pointerdown back.
      if (!moves.has(e.pointerId) && e.buttons) log(`${Math.round(e.timeStamp - start)} move without down ${e.pointerType} #${e.pointerId} on ${where(e.target)}`);
      moves.set(e.pointerId, (moves.get(e.pointerId) ?? 0) + 1);
    },
    true,
  );
  // Touch Events arrive separately from Pointer Events; a stylus shows as touchType 'stylus'.
  for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) {
    window.addEventListener(
      type,
      (e) => {
        const t = e.changedTouches[0] as Touch & { touchType?: string };
        log(`${Math.round(e.timeStamp - start)} ${type} ${t?.touchType ?? '?'} on ${where(e.target)}`);
      },
      { capture: true, passive: true },
    );
  }
  window.addEventListener('click', (e) => log(`${Math.round(e.timeStamp - start)} click on ${where(e.target)}`), true);
}
