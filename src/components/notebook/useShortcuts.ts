import { useEffect, useRef, useState } from 'react';
import { duplicateSelected, keepOnPage, resetZoom, selectedObjects, zoomBy } from '../../canvas/actions';
import { shiftObject } from '../../canvas/geometry';
import { useEditor } from '../../state/editor';

/** The notebook's keyboard shortcuts. Holding Space pans: `spaceDown` for pointer handlers, `spaceActive` for the cursor. */
export function useShortcuts() {
  const spaceDown = useRef(false);
  const [spaceActive, setSpaceActive] = useState(false);

  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(el?.matches?.('textarea, input:not([type=range]), [contenteditable]'));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('.modal')) return;
      const st = useEditor.getState();
      const mod = e.ctrlKey || e.metaKey;

      if (e.code === 'Space') {
        // Space still has to press a focused button.
        if ((e.target as HTMLElement).closest?.('button, a, input')) return;
        spaceDown.current = true;
        setSpaceActive(true);
        e.preventDefault();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        st.setTool('select');
        st.setSelection(st.objects.map((o) => o.id));
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        st.redo();
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        resetZoom();
        return;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        zoomBy(1.2);
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        zoomBy(1 / 1.2);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        st.deleteSelected();
        return;
      }
      if (e.key.startsWith('Arrow') && st.selectedIds.length > 0) {
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) / st.camera.zoom;
        let dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        let dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const chosen = new Set(selectedObjects());
        ({ x: dx, y: dy } = keepOnPage([...chosen], dx, dy));
        const moved = st.objects.map((o) => (chosen.has(o) ? shiftObject(o, dx, dy) : o));
        // Holding the key is one undo step, or it would push out all the earlier ones.
        if (e.repeat) st.setObjectsLive(moved);
        else st.commitObjects(moved);
        return;
      }
      if (e.key === 'Escape') {
        st.setSelection([]);
        return;
      }
      // The browser's own, such as Ctrl+R to reload.
      if (mod) return;
      switch (e.key.toLowerCase()) {
        case 'v':
          st.setTool('select');
          break;
        case 'h':
          st.setTool('hand');
          break;
        case 'p':
          st.setTool('pen');
          break;
        case '?':
          window.dispatchEvent(new Event('show-help'));
          break;
        case 'n':
          if (!e.repeat) st.addPage();
          break;
        case 't':
          st.setTool('text');
          break;
        case 'r':
          st.setTool('shape');
          break;
        case 'e':
          st.setTool('eraser-object');
          break;
        case 'x':
          st.setTool('eraser-pixel');
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDown.current = false;
        setSpaceActive(false);
      }
    };
    const onBlur = () => {
      spaceDown.current = false;
      setSpaceActive(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  return { spaceDown, spaceActive };
}
