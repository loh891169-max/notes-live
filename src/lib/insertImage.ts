import { offsetOntoPage, PAGE_H, PAGE_W } from '../canvas/pages';
import { putAsset } from '../db/db';
import type { AssetRecord, ImageObject, Vec } from '../db/types';
import { newId } from '../lib/id';
import { useEditor } from '../state/editor';

const MAX_DIMENSION = 560;

function loadDimensions(blob: Blob): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      resolve({ w: img.naturalWidth, h: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read image'));
    };
    img.src = url;
  });
}

/** Stores a picture with the open notebook. Tells the user and returns nothing if that fails. */
export async function storeImage(file: File, id: string): Promise<AssetRecord | undefined> {
  const st = useEditor.getState();
  if (!st.notebookId) return;
  const unreadable = () => {
    st.setNotice(`Could not add "${file.name}". Try a PNG, JPEG, GIF or WebP image.`);
    return undefined;
  };
  if (!file.type.startsWith('image/')) return unreadable();
  let natural: { w: number; h: number };
  try {
    natural = await loadDimensions(file);
  } catch {
    return unreadable();
  }
  const asset: AssetRecord = { id, notebookId: st.notebookId, blob: file, mime: file.type, w: natural.w, h: natural.h };
  try {
    await putAsset(asset);
  } catch (err) {
    console.error('Could not store image', err);
    // A notice, not the save status: the notebook itself has nothing unsaved.
    const full = (err as Error).name === 'QuotaExceededError';
    st.setNotice(`Could not store "${file.name}". ${full ? 'Storage is full: free up space, then try again.' : 'Try again.'}`);
    return;
  }
  return asset;
}

export async function insertImage(file: File, center: Vec): Promise<void> {
  const st = useEditor.getState();
  const assetId = newId();
  const natural = await storeImage(file, assetId);
  if (!natural) return;
  // No bigger than a page, so an image always fits on one.
  const max = st.layout === 'infinite' ? MAX_DIMENSION : Math.min(MAX_DIMENSION, PAGE_W, PAGE_H);
  const scale = Math.min(1, max / Math.max(natural.w, natural.h));
  const w = Math.max(24, natural.w * scale);
  const h = Math.max(24, natural.h * scale);
  let x = center.x - w / 2;
  let y = center.y - h / 2;
  if (st.layout !== 'infinite') {
    const offset = offsetOntoPage({ x, y, w, h }, st.pageCount);
    x += offset.x;
    y += offset.y;
  }
  const editor = useEditor.getState();
  // Left the notebook while the picture was loading.
  if (editor.notebookId !== st.notebookId) return;
  const object: ImageObject = {
    id: newId(),
    type: 'image',
    x,
    y,
    w,
    h,
    assetId,
    bbox: { x, y, w, h },
  };
  editor.addObject(object);
  editor.setTool('select');
  editor.setSelection([object.id]);
}
