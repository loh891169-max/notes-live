import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Vec } from '../db/types';
import { Icon } from './Icon';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Sits at the edge and leaves the page behind it clear. */
  side?: boolean;
  /** Screen point to centre on instead of the window's middle. Kept inside the window. */
  at?: Vec;
}

export function Modal({ title, onClose, children, footer, side, at }: ModalProps) {
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement as HTMLElement | null);

  // offset* ignore the opening animation's transform, so the measure is exact.
  useLayoutEffect(() => {
    const el = box.current;
    if (!at || !el) return;
    const place = () => {
      const pad = 18;
      const left = Math.max(pad, Math.min(at.x - el.offsetWidth / 2, innerWidth - el.offsetWidth - pad));
      const top = Math.max(pad, Math.min(at.y - el.offsetHeight / 2, innerHeight - el.offsetHeight - pad));
      el.style.translate = `${left - el.offsetLeft}px ${top - el.offsetTop}px`;
    };
    place();
    // Rotating an iPad narrows the window: keep the box inside it.
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [at]);

  // Move focus in on open and hand it back on close.
  useEffect(() => {
    const from = opener.current;
    if (!box.current?.contains(document.activeElement)) box.current?.querySelector<HTMLElement>('button, input')?.focus();
    return () => from?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab' || !box.current) return;
      const items = box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input');
      const edge = items[e.shiftKey ? 0 : items.length - 1];
      if (document.activeElement === edge || !box.current.contains(document.activeElement)) {
        e.preventDefault();
        items[e.shiftKey ? items.length - 1 : 0]?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className={`modal-backdrop ${side ? 'side' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
