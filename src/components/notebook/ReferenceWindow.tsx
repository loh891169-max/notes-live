import { useEffect, useRef, useState, type Dispatch, type PointerEvent, type SetStateAction } from 'react';
import { clamp, pinchPicture, type PictureView } from '../../canvas/geometry';
import { getAsset } from '../../db/db';
import type { AssetRecord, Vec } from '../../db/types';
import { storeImage } from '../../lib/insertImage';
import { useEditor } from '../../state/editor';
import { Icon } from '../Icon';

const HEAD = 44;
/** Both sides together. */
const BORDER = 2;
const MARGIN = 8;
/** Room for the header's title and buttons. */
const MIN_W = 180;
const MIN_H = 130;
/** The picture's longest side on screen. */
const MIN_SIDE = 40;
const MAX_SIDE = 20000;

/**
 * A picture to look at while drawing, in a window that floats over the canvas. Stays mounted while closed, to keep its place.
 * shortcut: the picture stays on this device, and downloading the notebook from GitHub drops it; add it to the backup if it should sync.
 */
export function ReferenceWindow({ notebookId, open, onClose }: { notebookId: string; open: boolean; onClose: () => void }) {
  const view = useEditor((s) => s.viewport);
  const [picture, setPicture] = useState<AssetRecord>();
  const [url, setUrl] = useState<string>();
  // No height until it is resized: it takes the picture's shape.
  const [box, setBox] = useState<{ x: number; y: number; w: number; h?: number }>({ x: 12, y: 12, w: 280 });
  // Unset while the whole picture is fitted to the window.
  const [pictureView, setPictureView] = useState<PictureView>();
  const drag = useRef<{ id: number; resize: boolean; px: number; py: number; from: { x: number; y: number; w: number; h: number } } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Not a picture object's id, so it is never drawn, exported or uploaded. Deleting the notebook deletes it.
  const assetId = `reference-${notebookId}`;

  useEffect(() => {
    getAsset(assetId)
      .then((stored) => setPicture((now) => now ?? stored))
      .catch((err) => console.error('Could not load the reference picture', err));
  }, [assetId]);

  useEffect(() => {
    if (!picture) return;
    const next = URL.createObjectURL(picture.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [picture]);

  if (!open) return null;

  // Fitted here, so it also stays inside when the screen turns.
  const w = clamp(box.w, MIN_W, view.w - 2 * MARGIN);
  const h = clamp(box.h ?? HEAD + BORDER + (w - BORDER) * (picture ? picture.h / picture.w : 0.75), MIN_H, view.h - 2 * MARGIN);
  const x = clamp(box.x, MARGIN, view.w - w - MARGIN);
  const y = clamp(box.y, MARGIN, view.h - h - MARGIN);

  async function attach(file?: File) {
    const stored = file && (await storeImage(file, assetId));
    if (!stored) return;
    setPicture(stored);
    setPictureView(undefined);
  }

  const dragging = (resize: boolean) => ({
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (e.button !== 0 || (e.target as Element).closest('button')) return;
      drag.current = { id: e.pointerId, resize, px: e.clientX, py: e.clientY, from: { x, y, w, h } };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const d = drag.current;
      if (d?.id !== e.pointerId) return;
      const dx = e.clientX - d.px;
      const dy = e.clientY - d.py;
      if (d.resize) setBox({ ...d.from, w: d.from.w + dx, h: d.from.h + dy });
      else setBox((b) => ({ ...b, x: d.from.x + dx, y: d.from.y + dy }));
    },
    onLostPointerCapture(e: PointerEvent<HTMLDivElement>) {
      if (drag.current?.id === e.pointerId) drag.current = null;
    },
  });

  return (
    <section
      className="reference-window"
      aria-label="Reference picture"
      style={{ left: x, top: y, width: w, height: h }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void attach(e.dataTransfer.files[0]);
      }}
    >
      <div className="reference-head" style={{ height: HEAD }} title="Drag to move" {...dragging(false)}>
        <span>Reference</span>
        {picture && (
          <button className="icon-btn" onClick={() => fileRef.current?.click()} aria-label="Change photo" title="Change photo">
            <Icon name="image" size={17} />
          </button>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="Close reference" title="Close">
          <Icon name="close" size={16} />
        </button>
      </div>
      {picture ? (
        <Picture picture={picture} url={url} w={w - BORDER} h={h - HEAD - BORDER} view={pictureView} setView={setPictureView} />
      ) : (
        <button className="reference-add" onClick={() => fileRef.current?.click()}>
          <Icon name="image" size={24} />
          Attach a photo
        </button>
      )}
      <div className="reference-resize" title="Drag to resize" {...dragging(true)} />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void attach(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </section>
  );
}

interface PictureProps {
  picture: AssetRecord;
  url?: string;
  w: number;
  h: number;
  view?: PictureView;
  setView: Dispatch<SetStateAction<PictureView | undefined>>;
}

/** The picture behind the window's opening: drag, zoom and turn it freely. */
function Picture({ picture, url, w, h, view, setView }: PictureProps) {
  const ref = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Vec>());
  const zoom = Math.min(w / picture.w, h / picture.h);
  const fitted = { x: (w - picture.w * zoom) / 2, y: (h - picture.h * zoom) / 2, zoom, angle: 0 };
  const { x, y, zoom: scale, angle } = view ?? fitted;

  function change(from: Vec, to: Vec, factor = 1, turn = 0) {
    const side = Math.max(picture.w, picture.h);
    setView((now = fitted) => {
      const next = clamp(now.zoom * factor, MIN_SIDE / side, MAX_SIDE / side);
      return pinchPicture(now, from, to, next / now.zoom, turn);
    });
  }

  function point(e: { clientX: number; clientY: number }): Vec {
    const rect = ref.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  // As on the canvas: zoom with ctrl/cmd (trackpad pinch), pan otherwise. React's own wheel listener cannot stop the page zooming.
  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = point(e);
      if (e.ctrlKey || e.metaKey) change(at, at, Math.exp(-e.deltaY * 0.0018));
      else change(at, { x: at.x - e.deltaX, y: at.y - e.deltaY });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const held = pointers.current;
    if (!held.has(e.pointerId)) return;
    const [a, b] = held.values();
    held.set(e.pointerId, point(e));
    const [c, d] = held.values();
    if (b) {
      const factor = Math.max(1, Math.hypot(d.x - c.x, d.y - c.y)) / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const turn = Math.atan2(d.y - c.y, d.x - c.x) - Math.atan2(b.y - a.y, b.x - a.x);
      change({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 }, factor, turn);
    } else if (e.shiftKey) {
      const middle = { x: w / 2, y: h / 2 };
      change(middle, middle, 1, Math.atan2(c.y - middle.y, c.x - middle.x) - Math.atan2(a.y - middle.y, a.x - middle.x));
    } else change(a, c);
  }

  return (
    <div
      ref={ref}
      className="reference-view"
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as Element).closest('button')) return;
        pointers.current.set(e.pointerId, point(e));
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={onPointerMove}
      onLostPointerCapture={(e) => pointers.current.delete(e.pointerId)}
    >
      <img
        src={url}
        alt="Reference"
        draggable={false}
        style={{ width: picture.w, height: picture.h, transform: `translate(${x}px, ${y}px) rotate(${angle}rad) scale(${scale})` }}
      />
      <button className="icon-btn reference-reset" onClick={() => setView(undefined)} aria-label="Reset picture" title="Reset picture">
        <Icon name="fit" size={16} />
      </button>
    </div>
  );
}
