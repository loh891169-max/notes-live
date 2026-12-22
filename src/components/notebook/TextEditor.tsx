import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useEditor } from '../../state/editor';
import { useTheme } from '../../state/theme';
import { inkFor, onDark } from '../../canvas/renderer';
import { measureText, TEXT_LINE_HEIGHT } from '../../canvas/text';
import { isEnter } from '../../lib/keys';

export interface EditingText {
  id: string | null;
  x: number;
  y: number;
  text: string;
  fontSize: number;
  color: string;
  fontFamily: string;
}

export function TextEditor({
  editing,
  onCommit,
}: {
  editing: EditingText;
  onCommit: (text: string) => void;
}) {
  const camera = useEditor((s) => s.camera);
  const paper = useEditor((s) => s.paper);
  const dark = onDark(paper, useTheme((s) => s.dark));
  const [text, setText] = useState(editing.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const finished = useRef(false);
  const focusedOnce = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The canvas pointerdown that opened this editor is still resolving; focus
    // after it finishes so the browser's default focus handling cannot steal it.
    const timer = window.setTimeout(() => {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      focusedOnce.current = true;
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const measured = useMemo(
    () => measureText(text || 'Type something', editing.fontSize, editing.fontFamily),
    [text, editing.fontSize, editing.fontFamily],
  );

  const zoom = camera.zoom;
  const width = Math.max(measured.w, 150) * zoom + 12;
  const lines = text.split('\n').length;

  const finish = (value: string) => {
    if (finished.current) return;
    finished.current = true;
    onCommit(value);
  };

  // Leaving does not always blur first. A layout effect, because NotebookScreen
  // stops saving in its own effect cleanup, which runs after this one.
  useLayoutEffect(() => {
    const el = ref.current;
    const keep = () => {
      if (el && focusedOnce.current) finish(el.value);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') keep();
    };
    // Capture, so the text is in before NotebookScreen saves on the same event.
    window.addEventListener('visibilitychange', onVisibility, true);
    window.addEventListener('pagehide', keep, true);
    return () => {
      window.removeEventListener('visibilitychange', onVisibility, true);
      window.removeEventListener('pagehide', keep, true);
      keep();
    };
  }, []);

  return (
    <textarea
      ref={ref}
      className="text-editor"
      value={text}
      aria-label="Note text. Shift and Enter for a new line."
      placeholder="Type…"
      spellCheck={false}
      style={{
        left: editing.x * zoom + camera.x,
        top: editing.y * zoom + camera.y,
        width,
        height: lines * editing.fontSize * TEXT_LINE_HEIGHT * zoom + 10,
        fontSize: editing.fontSize * zoom,
        lineHeight: TEXT_LINE_HEIGHT,
        color: inkFor(editing.color, dark),
        fontFamily: editing.fontFamily,
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (focusedOnce.current) finish(text);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          // Escape means done; an accidental press must not lose the text.
          e.preventDefault();
          finish(text);
        } else if (isEnter(e) && !e.shiftKey) {
          e.preventDefault();
          finish(text);
        }
      }}
    />
  );
}
