import type { DrawableObject, DrawingPage } from '@/types';
import { renderObject } from './renderers/dispatcher';
import { ensureImageLoaded } from './renderers/image';
import { paintBackground } from './backgroundTemplates';

interface PageSize {
  w: number;
  h: number;
}

export const exportPagePng = (
  page: DrawingPage,
  pageSize: PageSize
): Promise<string> => renderPageToPng(page, pageSize);

const preloadImages = async (
  objects: readonly DrawableObject[]
): Promise<void> => {
  const sources = new Set<string>();
  for (const obj of objects) {
    if (obj.kind === 'image') sources.add(obj.src);
  }
  if (sources.size === 0) return;

  await Promise.all(Array.from(sources).map((src) => ensureImageLoaded(src)));
};

const renderPageToPng = async (
  page: DrawingPage,
  pageSize: PageSize
): Promise<string> => {
  const offscreen = document.createElement('canvas');
  offscreen.width = pageSize.w;
  offscreen.height = pageSize.h;
  const ctx = offscreen.getContext('2d');
  if (!ctx) {
    return '';
  }

  await preloadImages(page.objects);

  paintBackground(ctx, page.background ?? 'blank', pageSize.w, pageSize.h);

  const sorted = [...page.objects].sort((a, b) => a.z - b.z);
  for (const obj of sorted) {
    renderObject(ctx, obj);
  }

  return offscreen.toDataURL('image/png');
};

export const exportAllPagesPng = async (
  pages: readonly DrawingPage[],
  pageSize: PageSize
): Promise<string[]> => {
  const out: string[] = [];
  for (const page of pages) {
    out.push(await renderPageToPng(page, pageSize));
  }
  return out;
};

export const downloadDataUrl = (dataUrl: string, filename: string): void => {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const exportPdf = async (
  pages: readonly DrawingPage[],
  pageSize: PageSize,
  openWindow: (url?: string, target?: string) => Window | null = (
    url,
    target
  ) => window.open(url, target)
): Promise<void> => {
  const pngs = await exportAllPagesPng(pages, pageSize);
  if (pngs.length === 0) return;

  const printWindow = openWindow('', '_blank');
  if (!printWindow) {
    throw new Error('PDF export blocked: please allow pop-ups for this site.');
  }

  const imgsHtml = pngs
    .map(
      (src) =>
        `<img src="${src}" style="width:100%;height:auto;display:block;page-break-after:always;" />`
    )
    .join('');

  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Whiteboard Export</title>
    <style>
      @page { size: ${pageSize.w}px ${pageSize.h}px; margin: 0; }
      html, body { margin: 0; padding: 0; }
      img { width: 100%; height: auto; display: block; }
    </style>
  </head>
  <body>${imgsHtml}</body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();

  let closed = false;
  const closeOnce = () => {
    if (closed) return;
    closed = true;
    try {
      printWindow.close();
    } catch {
      /* cross-origin or already-closed window — ignore */
    }
  };
  printWindow.onafterprint = closeOnce;
  setTimeout(closeOnce, 30_000);

  await waitForImagesInDoc(printWindow);
  printWindow.focus();
  printWindow.print();
};

const waitForImagesInDoc = (printWindow: Window): Promise<void> => {
  const doc = printWindow.document;
  const images = Array.from(doc.images);
  if (images.length === 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let remaining = images.length;
    const done = () => {
      remaining -= 1;
      if (remaining <= 0) resolve();
    };
    for (const img of images) {
      if (img.complete && img.naturalWidth > 0) {
        done();
      } else {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    }
  });
};
