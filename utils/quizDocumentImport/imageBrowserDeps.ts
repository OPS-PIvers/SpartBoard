import { rasterizeScan, type RasterizedPage } from '@/utils/paperScanRaster';
import type { RasterPage } from '@/utils/paperSheetReader';
import type { OcrLine, OcrPage } from './pdfLayout';
import type { PdfReaderDeps } from './pdfReader';
import { TESSERACT_PATHS } from '@/utils/selfHostedAssets';

const LETTER_WIDTH_PT = 612;

async function withPageCanvas<T>(
  page: RasterPage,
  run: (dataUrl: string) => Promise<T>
): Promise<T> {
  const canvas = document.createElement('canvas');
  canvas.width = page.width;
  canvas.height = page.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  try {
    const image = ctx.createImageData(page.width, page.height);
    image.data.set(page.data);
    ctx.putImageData(image, 0, 0);
    return await run(canvas.toDataURL('image/png'));
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function recognizeRasterPage(page: RasterPage): Promise<string> {
  return withPageCanvas(page, async (dataUrl) => {
    const { default: Tesseract } = await import('tesseract.js');
    const result = await Tesseract.recognize(dataUrl, 'eng', TESSERACT_PATHS);
    return result.data.text;
  });
}

export async function recognizeRasterLayout(
  page: RasterPage
): Promise<OcrPage> {
  return withPageCanvas(page, async (dataUrl) => {
    const { default: Tesseract } = await import('tesseract.js');
    const worker = await Tesseract.createWorker('eng', 1, TESSERACT_PATHS);
    try {
      const result = await worker.recognize(dataUrl, {}, { blocks: true });
      const lines: OcrLine[] = [];
      for (const block of result.data.blocks ?? []) {
        for (const paragraph of block.paragraphs) {
          for (const line of paragraph.lines) {
            lines.push({
              bbox: line.bbox,
              words: line.words.map((w) => ({ text: w.text, bbox: w.bbox })),
            });
          }
        }
      }
      return {
        lines,
        height: page.height,
        scale: page.width / LETTER_WIDTH_PT,
      };
    } finally {
      await worker.terminate();
    }
  });
}

export interface ImageDepsSeams {
  rasterize?: (file: Blob) => AsyncGenerator<RasterizedPage>;
  recognize?: (page: RasterPage) => Promise<OcrPage | string>;
}

export function browserImageDeps(
  photos: readonly Blob[],
  {
    rasterize = rasterizeScan,
    recognize = recognizeRasterLayout,
  }: ImageDepsSeams = {}
): PdfReaderDeps {
  return {
    loadPdf: () =>
      Promise.resolve({
        numPages: photos.length,
        getPage: () =>
          Promise.resolve({
            getTextContent: () => Promise.resolve({ items: [] }),
          }),
      }),
    recognizePage: async (n) => {
      const photo = photos[n - 1];
      if (!photo) return '';
      for await (const page of rasterize(photo)) {
        return recognize(page.page);
      }
      return '';
    },
  };
}
