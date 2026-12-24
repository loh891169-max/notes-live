import { useState } from 'react';
import { pageMiddleOnScreen } from '../canvas/pages';
import { useEditor } from '../state/editor';
import { Modal } from './Modal';

// Over the first page of an A4 notebook; a whiteboard has no page, so the window's middle.
function firstPageMiddle() {
  const { layout, camera } = useEditor.getState();
  const view = document.querySelector('.canvas-wrap')?.getBoundingClientRect();
  return layout !== 'infinite' && view ? pageMiddleOnScreen(0, camera, view) : undefined;
}

const SHORTCUTS: Array<[string, string]> = [
  ['V', 'Select (drag empty space to select several, drag inside the box to move them, or a corner to resize)'],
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
  ['Touch', 'Two fingers zoom and pan. Tap with two fingers to undo, three to redo. The touch button sets whether one finger draws'],
  ['Reference picture', 'Drag to move, pinch or Ctrl+scroll to zoom, two fingers or Shift+drag to turn'],
  ['Pencil', 'Press harder for a thicker line. Your palm is ignored while you write. Tap the tip twice on one spot to switch between pen and eraser'],
];

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const [at] = useState(firstPageMiddle);
  return (
    <Modal title="Shortcuts" onClose={onClose} at={at}>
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
