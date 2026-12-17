import { Modal } from './Modal';

const SHORTCUTS: Array<[string, string]> = [
  ['V', 'Select (drag empty space to select several)'],
  ['H, or hold Space', 'Pan'],
  ['P', 'Pen'],
  ['T', 'Text (Shift+Enter for a new line)'],
  ['R', 'Shapes'],
  ['E / X', 'Erase objects / erase pixels'],
  ['N', 'New page (A4 notebooks)'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
  ['Ctrl+A / Ctrl+D', 'Select all / duplicate'],
  ['Arrows, Delete', 'Nudge or remove the selection'],
  ['Ctrl+scroll, Ctrl+0', 'Zoom / reset zoom'],
  ['Touch', 'Two fingers zoom and pan. The touch button sets whether one finger draws'],
  ['Pencil', 'Press harder for a thicker line. Your palm is ignored while you write'],
];

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Shortcuts" onClose={onClose}>
      <dl className="shortcuts">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys}>
            <dt>{keys}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
