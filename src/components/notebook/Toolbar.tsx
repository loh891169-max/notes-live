import { useRef, type ChangeEvent } from 'react';
import type { Tool } from '../../db/types';
import { useEditor } from '../../state/editor';
import { screenToWorld } from '../../canvas/geometry';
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

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const st = useEditor.getState();
    const center = screenToWorld({ x: st.viewport.w / 2, y: st.viewport.h / 2 }, st.camera);
    await insertImage(file, center);
  }

  return (
    <div className="toolbar" role="toolbar" aria-label="Drawing tools">
      {tools.map((t) => {
        // One eraser button covers both modes; the options bar switches them.
        const active = tool === t.id || (t.id === 'eraser-object' && tool === 'eraser-pixel');
        return (
          <button
            key={t.id}
            className={`tool-btn ${active ? 'active' : ''}`}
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
