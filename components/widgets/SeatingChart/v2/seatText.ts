import type { FurnitureItem } from '@/types';

export interface SeatOccupant {
  id: string;
  first: string;
  last: string;
  photoKey: string;
  photoUrl?: string;
}

const CHAR_W = 0.6;

/** Font size in room units that keeps one line of text inside `width`. */
export const fitLine = (text: string, width: number, max: number, min = 9) => {
  const whole = width / (Math.max(1, text.length) * CHAR_W);
  if (whole >= min) return Math.min(max, whole);
  // Too long for one line: size for the longest part and let it wrap at spaces and hyphens.
  const part = Math.max(1, ...text.split(/[\s-]+/).map((p) => p.length + 1));
  return Math.max(7, Math.min(max, min, width / (part * CHAR_W)));
};

/** Lines a text takes at `px` inside `width`, wrapping at spaces and hyphens. */
export const linesAt = (text: string, px: number, width: number) => {
  if (!text) return 0;
  const perLine = Math.max(1, Math.floor(width / (CHAR_W * px)));
  // Greedy wrap at spaces and hyphens, like the browser does.
  const parts = text.match(/[^\s-]+[\s-]?/g) ?? [text];
  let lines = 1;
  let used = 0;
  for (const p of parts) {
    const len = p.trimEnd().length;
    if (len > perLine) {
      // A part longer than a line breaks anywhere.
      if (used > 0) lines += 1;
      lines += Math.ceil(len / perLine) - 1;
      used = len % perLine || perLine;
    } else if (used > 0 && used + len > perLine) {
      lines += 1;
      used = p.length;
    } else used += p.length;
  }
  return lines;
};

/** Name sizes and photo size for one student on a seat; names shrink first, then the photo goes for very long names. */
export const occupantLayout = (
  o: Pick<SeatOccupant, 'first' | 'last'>,
  w: number,
  h: number,
  compact: boolean,
  showPhotos: boolean
) => {
  const first = fitLine(o.first, w, compact ? 12 : 16);
  const last = compact || !o.last ? 0 : fitLine(o.last, w, 12);
  const textAt = (f: number, l: number) =>
    f * linesAt(o.first, f, w) + (l ? l * linesAt(o.last, l, w) + 2 : 0);
  const photo = showPhotos ? Math.min(w * 0.6, h * 0.5) : 0;
  const budget = h - photo - 8;
  const natural = textAt(first, last);
  if (photo >= 16 && natural > budget) {
    const k = budget / natural;
    if (first * k >= 7)
      return { firstPx: first * k, lastPx: last * k, avatar: photo };
  }
  if (photo >= 16 && natural <= budget)
    return { firstPx: first, lastPx: last, avatar: photo };
  // A photo too small to recognise is left out rather than squeezed.
  return { firstPx: first, lastPx: last, avatar: 0 };
};

export const PIECE_LABEL: Record<FurnitureItem['type'], string> = {
  desk: '',
  'table-rect': '',
  'table-round': '',
  rug: 'Rug',
  'teacher-desk': 'Teacher',
};
