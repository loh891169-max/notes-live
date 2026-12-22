import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { clamp } from '../../canvas/geometry';
import { getAsset } from '../../db/db';
import type { AssetRecord } from '../../db/types';
import { storeImage } from '../../lib/insertImage';
import { useEditor } from '../../state/editor';
import { Icon } from '../Icon';

const HEAD = 44;
const MARGIN = 8;
/** Room for the header's title and buttons. */
const MIN_W = 180;

/**
 * A picture to look at while drawing, in a window that floats over the canvas. Stays mounted while closed, to keep its place.
 * shortcut: the picture stays on this device, and downloading the notebook from GitHub drops it; add it to the backup if it should sync.
 */
export function ReferenceWindow({ notebookId, open, onClose }: { notebookId: string; open: boolean; onClose: () => void }) {
  const view = useEditor((s) => s.viewport);
  const [picture, setPicture] = useState<AssetRecord>();
  const [url, setUrl] = useState<string>();
  const [box, setBox] = useState({ x: 12, y: 12, w: 280 });
  const drag = useRef<{ id: number; resize: boolean; px: number; py: number; from: typeof box } | null>(null);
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

  // The window takes the picture's shape, unless that is too narrow for the header. Fitted here, so it also stays inside when the screen turns.
  const ratio = picture ? picture.h / picture.w : 0.75;
  const w = Math.max(MIN_W, Math.min(box.w, view.w - 2 * MARGIN, (view.h - 2 * MARGIN - HEAD) / ratio));
  const h = Math.min(HEAD + w * ratio, view.h - 2 * MARGIN);
  const x = clamp(box.x, MARGIN, view.w - w - MARGIN);
  const y = clamp(box.y, MARGIN, view.h - h - MARGIN);

  async function attach(file?: File) {
    const stored = file && (await storeImage(file, assetId));
    if (stored) setPicture(stored);
  }

  const dragging = (resize: boolean) => ({
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (e.button !== 0 || (e.target as Element).closest('button')) return;
      drag.current = { id: e.pointerId, resize, px: e.clientX, py: e.clientY, from: { x, y, w } };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const d = drag.current;
      if (d?.id !== e.pointerId) return;
      const dx = e.clientX - d.px;
      const dy = e.clientY - d.py;
      // Resizing follows the pointer along the picture's diagonal.
      if (d.resize) setBox({ ...d.from, w: d.from.w + (dx + dy * ratio) / (1 + ratio * ratio) });
      else setBox({ ...d.from, x: d.from.x + dx, y: d.from.y + dy });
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
        <img src={url} alt="Reference" draggable={false} />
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
