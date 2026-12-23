import { getAsset } from '../db/db';
import type { SceneObject } from '../db/types';

const cache = new Map<string, HTMLImageElement>();
const urls = new Map<string, string>();
const pending = new Set<string>();
/** Pictures that are missing or cannot be read, so the canvas does not look them up in every frame. */
const failed = new Set<string>();

/** The stored pictures these objects show, each once. */
export function imageIds(objects: SceneObject[]): Set<string> {
  return new Set(objects.flatMap((o) => (o.type === 'image' ? [o.assetId] : [])));
}

/**
 * Returns a loaded image, or null while it is loading. `onLoad` is called once
 * the image is ready so the canvas can redraw.
 */
export function getImage(assetId: string, onLoad?: () => void): HTMLImageElement | null {
  const cached = cache.get(assetId);
  if (cached) return cached.complete ? cached : null;
  if (pending.has(assetId) || failed.has(assetId)) return null;
  pending.add(assetId);
  const fail = () => {
    pending.delete(assetId);
    failed.add(assetId);
  };
  void getAsset(assetId)
    .then((asset) => {
      if (!asset) return fail();
      const url = URL.createObjectURL(asset.blob);
      urls.set(assetId, url);
      const img = new Image();
      img.onload = () => {
        cache.set(assetId, img);
        pending.delete(assetId);
        onLoad?.();
      };
      img.onerror = fail;
      img.src = url;
    })
    .catch(fail);
  return null;
}

export function resetImageCache(): void {
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  cache.clear();
  pending.clear();
  failed.clear();
}

/** Resolves once the image is ready to draw or has failed, or after a few seconds. Tries a failed one again. */
export async function loadImage(assetId: string): Promise<void> {
  failed.delete(assetId);
  for (let i = 0; i < 100 && !getImage(assetId) && !failed.has(assetId); i++) await new Promise((r) => window.setTimeout(r, 50));
}
