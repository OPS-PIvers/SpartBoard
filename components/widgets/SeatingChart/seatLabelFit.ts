import { wrapOptions } from '@/components/widgets/UrlWidget/labelFit';

const SEAT_CHAR_EM = 0.62;
const SEAT_LINE_EM = 1.2;

export const SEAT_LABEL_MIN_PX = 10;

export function seatLabelFontPx(
  label: string,
  boxW: number,
  boxH: number,
  maxPx: number
): number {
  return seatLabelFit(label, boxW, boxH, maxPx).px;
}

export function seatLabelFit(
  label: string,
  boxW: number,
  boxH: number,
  maxPx: number
): { px: number; fits: boolean } {
  if (boxW <= 0 || boxH <= 0) return { px: SEAT_LABEL_MIN_PX, fits: false };
  let best = 0;
  for (const { lines, capacity } of wrapOptions(label)) {
    const fit = Math.min(
      boxW / (capacity * SEAT_CHAR_EM),
      boxH / (lines * SEAT_LINE_EM)
    );
    best = Math.max(best, fit);
  }
  const px = Math.min(maxPx, Math.floor(best * 10) / 10);
  return { px: Math.max(SEAT_LABEL_MIN_PX, px), fits: px >= SEAT_LABEL_MIN_PX };
}
