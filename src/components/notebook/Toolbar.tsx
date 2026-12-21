import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import type { Tool } from '../../db/types';
import { useEditor } from '../../state/editor';
import { clamp, screenToWorld } from '../../canvas/geometry';
import { insertImage } from '../../lib/insertImage';
import { Icon, type IconName } from '../Icon';

const tools: Array<{ id: Tool; icon: IconName; label: string; hint: string }> = [
  { id: 'select', icon: 'cursor', label: 'Select', hint: 'V' },
  { id: 'hand', icon: 'hand', label: 'Pan', hint: 'H' },
  { id: 'pen', icon: 'pen', label: 'Pen', hint: 'P' },
  { id: 'text', icon: 'text', label: 'Text', hint: 'T' },
  { id: 'shape', icon: 'shapes', label: 'Shape', hint: 'R' },
  { id: 'eraser-object', icon: 'eraser', label: 'Eraser', hint: 'E' },
];

export function Toolbar() {
  const tool = useEditor((s) => s.tool);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const setTool = useEditor((s) => s.setTool);
  const touchDraw = useEditor((s) => s.touchDraw !== false);
  const setTouchDraw = useEditor((s) => s.setTouchDraw);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const fileRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // null keeps the CSS spot (bottom centre) until the user first drags the bar.
  const [pos, setPos] = useState<{ x: number; y: number; vertical: boolean } | null>(null);
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const wasVertical = useRef(false);
  // Where the grip was grabbed, as if the bar were lying down. Wall pushes move `grab`, not this.
  const home = useRef({ dx: 0, dy: 0 });

  function onGripDown(e: PointerEvent<HTMLDivElement>) {
    const r = barRef.current!.getBoundingClientRect();
    grab.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    const { dx, dy } = grab.current;
    home.current = wasVertical.current ? { dx: dy, dy: dx } : { dx, dy };
    const area = barRef.current!.parentElement!.getBoundingClientRect();
    pointer.current = { x: e.clientX - area.left, y: e.clientY - area.top };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onGripMove(e: PointerEvent<HTMLDivElement>) {
    if (!grab.current) return;
    const area = barRef.current!.parentElement!.getBoundingClientRect();
    const x = e.clientX - area.left;
    const prev = pointer.current;
    pointer.current = { x, y: e.clientY - area.top };
    // After a wall push the bar moves at half speed until the grip is back under the pointer.
    const step = Math.hypot(x - prev.x, pointer.current.y - prev.y) / 2;
    const h = wasVertical.current ? { dx: home.current.dy, dy: home.current.dx } : home.current;
    grab.current = {
      dx: grab.current.dx + clamp(h.dx - grab.current.dx, -step, step),
      dy: grab.current.dy + clamp(h.dy - grab.current.dy, -step, step),
    };
    // Stand the bar up once the pointer is in the outer band near the left or right wall.
    const edge = Math.max(80, area.width * 0.15);
    setPos({
      x: x - grab.current.dx,
      y: pointer.current.y - grab.current.dy,
      vertical: x < edge || x > area.width - edge,
    });
  }

  // Keep the bar inside the canvas area after it moves, flips or the window resizes.
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!pos || !bar) return;
    const m = 8;
    const area = bar.parentElement!;
    let { x: px, y: py } = pos;
    // On a flip, grab the turned bar at the grip spot again, dropping any drift from wall pushes.
    if (pos.vertical !== wasVertical.current) {
      wasVertical.current = pos.vertical;
      if (grab.current) {
        const { dx, dy } = home.current;
        grab.current = pos.vertical ? { dx: dy, dy: dx } : { dx, dy };
        px = pointer.current.x - grab.current.dx;
        py = pointer.current.y - grab.current.dy;
      }
    }
    const x = Math.max(m, Math.min(px, area.clientWidth - bar.offsetWidth - m));
    const y = Math.max(m, Math.min(py, area.clientHeight - bar.offsetHeight - m));
    if (x === pos.x && y === pos.y) return;
    // Re-grab the bar where the pointer now is, so it follows at once instead of
    // waiting for the pointer to cover the distance the bar was pushed (e.g. after a flip).
    if (grab.current) {
      grab.current = {
        dx: clamp(pointer.current.x - x, 0, bar.offsetWidth),
        dy: clamp(pointer.current.y - y, 0, bar.offsetHeight),
      };
    }
    setPos({ ...pos, x, y });
  }, [pos]);

  useEffect(() => {
    const reclamp = () => setPos((p) => p && { ...p });
    window.addEventListener('resize', reclamp);
    return () => window.removeEventListener('resize', reclamp);
  }, []);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const st = useEditor.getState();
    const center = screenToWorld({ x: st.viewport.w / 2, y: st.viewport.h / 2 }, st.camera);
    await insertImage(file, center);
  }

  return (
    <div
      ref={barRef}
      className={`toolbar ${pos?.vertical ? 'vertical' : ''}`}
      role="toolbar"
      aria-label="Drawing tools"
      aria-orientation={pos?.vertical ? 'vertical' : 'horizontal'}
      style={pos ? { left: pos.x, top: pos.y, bottom: 'auto', transform: 'none' } : undefined}
    >
      <div
        className="toolbar-grip"
        title="Drag to move the toolbar"
        onPointerDown={onGripDown}
        onPointerMove={onGripMove}
        onPointerUp={() => (grab.current = null)}
        onPointerCancel={() => (grab.current = null)}
      />
      {tools.map((t) => {
        // One eraser button covers both modes; the options bar switches them.
        const active = tool === t.id || (t.id === 'eraser-object' && tool === 'eraser-pixel');
        return (
          <button
            key={t.id}
            className={`tool-btn ${active ? 'active' : ''}`}
            // iPadOS sends no click for a finger tap while the pencil is down, but it does send pointerdown.
            onPointerDown={() => setTool(t.id)}
            onClick={() => setTool(t.id)}
            title={`${t.label} (${t.hint})`}
            aria-label={t.label}
            aria-pressed={active}
          >
            <Icon name={t.icon} size={18} />
          </button>
        );
      })}

      <span className="toolbar-sep" />

      {navigator.maxTouchPoints > 0 && (
        <button
          className={`tool-btn ${touchDraw ? 'on' : ''}`}
          onClick={() => setTouchDraw(!touchDraw)}
          title={touchDraw ? 'Draw with touch: on' : 'Draw with touch: off, fingers move the page'}
          aria-label="Draw with touch"
          aria-pressed={touchDraw}
        >
          <Icon name={touchDraw ? 'touch' : 'touch-off'} size={18} />
        </button>
      )}
      <button
        className="tool-btn"
        onClick={() => fileRef.current?.click()}
        title="Insert image (paste or drop also works)"
        aria-label="Insert image"
      >
        <Icon name="image" size={18} />
      </button>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void onFile(e)} />

      <span className="toolbar-sep" />

      <button className="tool-btn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
        <Icon name="undo" size={18} />
      </button>
      <button
        className="tool-btn"
        onClick={redo}
        disabled={!canRedo}
        title="Redo (Ctrl+Shift+Z)"
        aria-label="Redo"
      >
        <Icon name="redo" size={18} />
      </button>
    </div>
  );
}
