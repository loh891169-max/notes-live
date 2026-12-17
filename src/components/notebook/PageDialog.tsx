import { useState } from 'react';
import { recolorStrokes, strokeColor, strokesToRecolor } from '../../canvas/ink';
import { inkFor, onDark } from '../../canvas/renderer';
import { defaultPattern, INK_COLORS } from '../../db/types';
import { useEditor } from '../../state/editor';
import { useTheme } from '../../state/theme';
import { Modal } from '../Modal';
import { CustomColor, PaperFields, Swatch } from '../PaperFields';
import { COLOR_NAMES } from './ToolOptions';

/** Changes the look of an open notebook. Sits beside the page, so changes show as they are made. */
export function PageDialog({ onClose }: { onClose: () => void }) {
  const layout = useEditor((s) => s.layout);
  const paper = useEditor((s) => s.paper) ?? { pattern: defaultPattern(layout) };
  return (
    <Modal title="Page and colors" onClose={onClose} side>
      <PaperFields paper={paper} onChange={(change) => useEditor.setState({ paper: { ...paper, ...change } })} />
      <StrokeColors />
    </Modal>
  );
}

const nameOf = (color: string) => COLOR_NAMES[(INK_COLORS as readonly string[]).indexOf(color)] ?? color;

const strokes = (n: number) => `${n} stroke${n === 1 ? '' : 's'}`;

function StrokeColors() {
  const objects = useEditor((s) => s.objects);
  const paper = useEditor((s) => s.paper);
  const dark = onDark(paper, useTheme((s) => s.dark));
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [done, setDone] = useState(0);

  const used = [...new Set(objects.flatMap((o) => strokeColor(o) ?? []))];
  if (used.length === 0) return null;
  const count = from && to ? strokesToRecolor(objects, from, to).length : 0;

  return (
    <div className="recolor">
      <div className="field" role="group" aria-label="Change stroke color">
        <span>Change stroke color</span>
        <div className="swatches">
          <button
            type="button"
            className={`btn small ghost ${from === 'all' ? 'active' : ''}`}
            onClick={() => setFrom('all')}
            aria-pressed={from === 'all'}
          >
            All
          </button>
          {used.map((color) => (
            <Swatch
              key={color}
              name={nameOf(color)}
              color={inkFor(color, dark)}
              selected={from === color}
              onClick={() => setFrom(color)}
            />
          ))}
        </div>
      </div>
      <div className="field" role="group" aria-label="New stroke color">
        <span>New color</span>
        <div className="swatches">
          {INK_COLORS.map((color) => (
            <Swatch
              key={color}
              name={nameOf(color)}
              color={inkFor(color, dark)}
              selected={to === color}
              onClick={() => setTo(color)}
            />
          ))}
          <CustomColor
            label="Custom stroke color"
            value={to ?? INK_COLORS[0]}
            selected={to !== null && !(INK_COLORS as readonly string[]).includes(to)}
            onChange={setTo}
          />
        </div>
        <p className="layout-hint" role="status">
          {done > 0 && !from
            ? `Changed ${strokes(done)}. Undo brings the old color back.`
            : 'Pen lines and shapes on every page. Text keeps its color.'}
        </p>
      </div>
      <div className="field">
        <button
          type="button"
          className="btn primary"
          // Not `disabled`, which would drop keyboard focus once the change is made.
          aria-disabled={count === 0}
          onClick={() => {
            if (count === 0) return;
            useEditor.getState().commitObjects(recolorStrokes(objects, from!, to!));
            setDone(count);
            setFrom(null);
          }}
        >
          {count === 0 ? 'Change strokes' : `Change ${strokes(count)}`}
        </button>
      </div>
    </div>
  );
}
