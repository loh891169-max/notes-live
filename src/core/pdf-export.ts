// PDF export via pdf-lib. Rasterizes each page at the chosen DPI into a PNG
// embedded in an A4 page (595x842 pt). Share via navigator.share({files})
// inside the tap handler (iOS 14+); <a download> fallback elsewhere.

import { PDFDocument } from 'pdf-lib';
import type { NotebookMeta, PageMeta, PageContent } from './page-model';
import { renderPageContent } from './strokes';

export interface ExportOptions {
  dpi: 150 | 300;
}

async function pageToPngBytes(content: PageContent, dpi: number): Promise<Uint8Array> {
  const scale = dpi / 72;
  const w = Math.round(595 * scale);
  const h = Math.round(842 * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  renderPageContent(ctx, content);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('PNG encode failed');
  return new Uint8Array(await blob.arrayBuffer());
}

export async function exportNotebookPdf(
  notebook: NotebookMeta,
  pages: Map<string, PageMeta>,
  contents: Map<string, PageContent>,
  opts: ExportOptions
): Promise<File> {
  const pdf = await PDFDocument.create();
  const pageOrder = notebook.pageIds
    .map((id) => pages.get(id))
    .filter((p): p is PageMeta => !!p)
    .sort((a, b) => a.index - b.index);

  for (const pm of pageOrder) {
    const content = contents.get(pm.id) ?? { strokes: [], texts: [] };
    const png = await pageToPngBytes(content, opts.dpi);
    const img = await pdf.embedPng(png);
    const page = pdf.addPage([595, 842]);
    page.drawImage(img, { x: 0, y: 0, width: 595, height: 842 });
  }

  const bytes = await pdf.save();
  // pdf-lib returns ArrayBuffer-backed view; ensure plain ArrayBuffer for File.
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  const safeName = notebook.name.replace(/[^\w\- ]+/g, '').trim() || 'notes';
  return new File([ab], `${safeName}.pdf`, { type: 'application/pdf' });
}

export async function shareOrDownload(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const nav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
  };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: file.name });
      return 'shared';
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'cancelled';
      throw err;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}