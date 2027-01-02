export const WRITTEN_CROP_DPI = 150;
export const WRITTEN_CROP_MARGIN_MM = 2;

interface SizeMm {
  w: number;
  h: number;
}

export function paperPixels(mm: number): number {
  return Math.max(1, Math.round((mm * WRITTEN_CROP_DPI) / 25.4));
}

export function writtenCropBoxPixels(boxMm: SizeMm): {
  width: number;
  height: number;
} {
  const margin = WRITTEN_CROP_MARGIN_MM * 2;
  return {
    width: paperPixels(boxMm.w + margin),
    height: paperPixels(boxMm.h + margin),
  };
}
