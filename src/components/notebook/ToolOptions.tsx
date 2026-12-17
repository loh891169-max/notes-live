import { INK_COLORS } from '../../db/types';
import { useEditor } from '../../state/editor';
import { useTheme } from '../../state/theme';
import { inkFor, onDark } from '../../canvas/renderer';
import { duplicateSelected } from '../../canvas/actions';

const WIDTHS = [1.5, 2.5, 4.5, 8];
const TEXT_SIZES: Array<[string, number]> = [['S', 16], ['M', 24], ['L', 40]];
export const COLOR_NAMES = ['Black', 'Red', 'Blue', 'Green', 'Orange', 'Purple'];

export function ToolOptions() {
  const tool = useEditor((s) => s.tool);
  const paper = useEditor((s) => s.paper);
  const dark = onDark(paper, useTheme((s) => s.dark));
  const inkColor = useEditor((s) => s.inkColor);
  const setInkColor = useEditor((s) => s.setInkColor);
  const strokeWidth = useEditor((s) => s.strokeWidth);
  const setStrokeWidth = useEditor((s) => s.setStrokeWidth);
  const eraserSize = useEditor((s) => s.eraserSize);
  const setEraserSize = useEditor((s) => s.setEraserSize);
  const shapeKind = useEditor((s) => s.shapeKind);
  const setShapeKind = useEditor((s) => s.setShapeKind);

  const isPen = tool === 'pen';
  const isShape = tool === 'shape';
  const isText = tool === 'text';
  const textSize = useEditor((s) => s.textSize);
  const setTextSize = useEditor((s) => s.setTextSize);
  const setTool = useEditor((s) => s.setTool);
  const selected = useEditor((s) => (s.tool === 'select' ? s.selectedIds.length : 0));
  const deleteSelected = useEditor((s) => s.deleteSelected);
  const isEraser = tool === 'eraser-object' || tool === 'eraser-pixel';

  if (selected > 0) {
    return (
      <div className="tool-options" role="group" aria-label="Selection">
        <span className="option-label">{selected} selected</span>
        <button className="btn ghost small" onClick={duplicateSelected}>
          Duplicate
        </button>
        <button className="btn ghost small" onClick={deleteSelected}>
          Delete
        </button>
      </div>
    );
  }
  if (!isPen && !isShape && !isText && !isEraser) return null;

  return (
    <div className="tool-options" role="group" aria-label="Tool options">
      {isShape && (
        <>
          <div className="option-group">
            {(['rect', 'ellipse', 'arrow'] as const).map((kind) => (
              <button
                key={kind}
                className={`mini-btn ${shapeKind === kind ? 'active' : ''}`}
                onClick={() => setShapeKind(kind)}
                title={kind === 'rect' ? 'Rectangle' : kind === 'ellipse' ? 'Ellipse' : 'Arrow'}
                aria-label={`${kind} shape`}
                aria-pressed={shapeKind === kind}
              >
                <ShapeGlyph kind={kind} />
              </button>
            ))}
          </div>
          <span className="options-sep" />
        </>
      )}

      {(isPen || isShape || isText) && (
        <>
          <div className="option-group colors">
            {INK_COLORS.map((color) => (
              <button
                key={color}
                className={`color-dot ${inkColor === color ? 'active' : ''}`}
                style={{ backgroundColor: inkFor(color, dark) }}
                onClick={() => setInkColor(color)}
                aria-label={`${COLOR_NAMES[INK_COLORS.indexOf(color)]} ink`}
                aria-pressed={inkColor === color}
              />
            ))}
          </div>
          <span className="options-sep" />
          <div className="option-group">
            {isText &&
              TEXT_SIZES.map(([label, size]) => (
                <button
                  key={size}
                  className={`mini-btn ${textSize === size ? 'active' : ''}`}
                  onClick={() => setTextSize(size)}
                  aria-label={`Text size ${size}`}
                  aria-pressed={textSize === size}
                >
                  {label}
                </button>
              ))}
            {!isText && WIDTHS.map((width) => (
              <button
                key={width}
                className={`width-btn ${strokeWidth === width ? 'active' : ''}`}
                onClick={() => setStrokeWidth(width)}
                aria-label={`Stroke width ${width}`}
                aria-pressed={strokeWidth === width}
                title={`${width}px`}
              >
                <span style={{ width: width * 2 + 1, height: width * 2 + 1 }} />
              </button>
            ))}
          </div>
        </>
      )}

      {isEraser && (
        <>
          <div className="option-group">
            {(['eraser-object', 'eraser-pixel'] as const).map((mode) => (
              <button
                key={mode}
                className={`btn ghost small ${tool === mode ? 'active' : ''}`}
                onClick={() => setTool(mode)}
                aria-pressed={tool === mode}
                title={mode === 'eraser-object' ? 'Removes whole items (E)' : 'Rubs out parts of ink (X)'}
              >
                {mode === 'eraser-object' ? 'Objects' : 'Pixels'}
              </button>
            ))}
          </div>
          <input
            type="range"
            min={8}
            max={70}
            step={2}
            value={eraserSize}
            onChange={(e) => setEraserSize(Number(e.target.value))}
            aria-label="Eraser size"
          />
          <span className="option-value">{eraserSize}px</span>
        </>
      )}
    </div>
  );
}

function ShapeGlyph({ kind }: { kind: 'rect' | 'ellipse' | 'arrow' }) {
  return (
    <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
      {kind === 'rect' && <rect x="3.5" y="5" width="13" height="10" rx="1" />}
      {kind === 'ellipse' && <ellipse cx="10" cy="10" rx="6.8" ry="5.2" />}
      {kind === 'arrow' && <path d="M4 16L16 4M16 4H9.5M16 4v6.5" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
