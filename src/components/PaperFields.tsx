import { isDark } from '../canvas/renderer';
import { GRID_COLORS, PAPER_COLORS, PATTERNS, type Paper } from '../db/types';
import { Icon } from './Icon';

const PATTERN_NAMES = { plain: 'Plain', dots: 'Dot grid', grid: 'Full grid' };

/** Page pattern, background and grid colour. */
export function PaperFields({ paper, onChange }: { paper: Paper; onChange: (change: Partial<Paper>) => void }) {
  return (
    <>
      <div className="field">
        <span>Page</span>
        <div className="layouts">
          {PATTERNS.map((value) => (
            <button
              key={value}
              type="button"
              className={`btn ${paper.pattern === value ? 'primary' : 'ghost'}`}
              onClick={() => onChange({ pattern: value })}
              aria-pressed={paper.pattern === value}
            >
              {PATTERN_NAMES[value]}
            </button>
          ))}
        </div>
      </div>
      <ColorField label="Background" colors={PAPER_COLORS} value={paper.color} onChange={(color) => onChange({ color })} />
      {paper.pattern !== 'plain' && (
        <ColorField label="Grid color" colors={GRID_COLORS} value={paper.grid} onChange={(grid) => onChange({ grid })} />
      )}
    </>
  );
}

function ColorField({
  label,
  colors,
  value,
  onChange,
}: {
  label: string;
  colors: ReadonlyArray<readonly [name: string, hex: string]>;
  /** Undefined follows light or dark mode. */
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="swatches">
        <button
          type="button"
          className={`btn small ghost ${value === undefined ? 'active' : ''}`}
          onClick={() => onChange(undefined)}
          aria-pressed={value === undefined}
          title="Follows light or dark mode"
        >
          Auto
        </button>
        {colors.map(([name, hex]) => (
          <Swatch key={hex} name={name} color={hex} selected={value === hex} onClick={() => onChange(hex)} />
        ))}
        <CustomColor
          label={`Custom ${label.toLowerCase()}`}
          value={value ?? colors[0][1]}
          selected={value !== undefined && !colors.some(([, hex]) => hex === value)}
          onChange={onChange}
        />
      </div>
    </div>
  );
}

export function Swatch({
  name,
  color,
  selected,
  onClick,
}: {
  name: string;
  color: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`swatch ${selected ? 'selected' : ''}`}
      // Not `background`: ink colours can come from an imported file, and that would accept a url().
      style={{ backgroundColor: color, color: isDark(color) ? '#fff' : '#1f1f1d' }}
      onClick={onClick}
      aria-label={name}
      aria-pressed={selected}
    >
      {selected && <Icon name="check" size={13} />}
    </button>
  );
}

export function CustomColor({
  label,
  value,
  selected,
  onChange,
}: {
  label: string;
  value: string;
  selected: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="color"
      className={`swatch ${selected ? 'selected' : ''}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      title="Custom color"
      aria-label={label}
    />
  );
}
