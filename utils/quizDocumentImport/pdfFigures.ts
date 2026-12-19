import type { ExtractedImage } from './types';

export interface FigureBox {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PdfCropperDeps {
  pageSize: (page: number) => Promise<{ width: number; height: number }>;
  crop: (page: number, rect: PixelRect) => Promise<Blob>;
  pageCount: number;
  destroy?: () => Promise<unknown> | void;
}

export const FIGURE_PADDING = 0.01;

export function pixelRect(
  box: FigureBox,
  size: { width: number; height: number }
): PixelRect | null {
  const left = (box.x - FIGURE_PADDING) * size.width;
  const top = (box.y - FIGURE_PADDING) * size.height;
  const right = (box.x + box.width + FIGURE_PADDING) * size.width;
  const bottom = (box.y + box.height + FIGURE_PADDING) * size.height;

  const clampedLeft = Math.max(0, Math.floor(left));
  const clampedTop = Math.max(0, Math.floor(top));
  const clampedRight = Math.min(size.width, Math.ceil(right));
  const clampedBottom = Math.min(size.height, Math.ceil(bottom));

  const width = clampedRight - clampedLeft;
  const height = clampedBottom - clampedTop;
  if (width < 1 || height < 1) return null;
  return { left: clampedLeft, top: clampedTop, width, height };
}

function boxKey(box: FigureBox): string {
  const round = (n: number) => Math.round(n * 1000);
  return [
    box.page,
    round(box.x),
    round(box.y),
    round(box.width),
    round(box.height),
  ].join(':');
}

export interface CroppedFigures {
  images: ExtractedImage[];
  idByBox: Map<string, string>;
  warnings: string[];
}

export const figureKey = boxKey;

export function boxFromKey(key: string): FigureBox | null {
  const parts = key.split(':').map(Number);
  if (parts.length !== 5 || !parts.every(Number.isFinite)) return null;
  const [page, x, y, width, height] = parts;
  return {
    page,
    x: x / 1000,
    y: y / 1000,
    width: width / 1000,
    height: height / 1000,
  };
}

export async function cropPdfFigures(
  boxes: readonly FigureBox[],
  deps: PdfCropperDeps
): Promise<CroppedFigures> {
  const images: ExtractedImage[] = [];
  const idByBox = new Map<string, string>();
  const warnings: string[] = [];
  let failed = 0;

  try {
    for (const box of boxes) {
      const key = boxKey(box);
      if (idByBox.has(key)) continue;
      if (box.page > deps.pageCount) {
        failed += 1;
        continue;
      }
      try {
        const size = await deps.pageSize(box.page);
        const rect = pixelRect(box, size);
        if (!rect) {
          failed += 1;
          continue;
        }
        const blob = await deps.crop(box.page, rect);
        const id = `pdf-figure-${images.length + 1}`;
        images.push({
          id,
          blob,
          contentType: blob.type || 'image/png',
          name: `figure-page-${box.page}.png`,
        });
        idByBox.set(key, id);
      } catch {
        failed += 1;
      }
    }
  } finally {
    await deps.destroy?.();
  }

  if (failed > 0) {
    warnings.push(
      failed === 1
        ? 'One picture couldn’t be taken from the PDF — add it to the question that needs it in the editor.'
        : `${failed} pictures couldn’t be taken from the PDF — add them to the questions that need them in the editor.`
    );
  }

  return { images, idByBox, warnings };
}
