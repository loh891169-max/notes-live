import type { Paper, SceneObject } from '../db/types';
import { download, fileName } from '../lib/download';
import { buildPdf } from '../lib/pdf';
import { loadImage } from './images';
import { PAGE_H, PAGE_W, pageRect } from './pages';
import { renderScene } from './renderer';

const SCALE = 2;

export async function exportPdf(title: string, objects: SceneObject[], pageCount: number, paper?: Paper): Promise<void> {
  await Promise.all(objects.flatMap((o) => (o.type === 'image' ? [loadImage(o.assetId)] : [])));
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W * SCALE;
  canvas.height = PAGE_H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const pages = [];
  for (let i = 0; i < pageCount; i++) {
    // Light unless the notebook has its own background: this is for paper.
    renderScene(ctx, objects, { x: 0, y: -pageRect(i).y * SCALE, zoom: SCALE }, {
      width: canvas.width,
      height: canvas.height,
      dpr: 1,
      selected: [],
      pages: pageCount,
      paper,
    });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) throw new Error('Could not render a page');
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: canvas.width, h: canvas.height });
  }
  download(fileName(title, 'pdf'), buildPdf(pages, Math.round(PAGE_W * 0.75), Math.round(PAGE_H * 0.75)) as BlobPart, 'application/pdf');
}
