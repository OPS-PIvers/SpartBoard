import type { FurnitureItem } from '@/types';

export interface SeatOccupant {
  id: string;
  first: string;
  last: string;
  photoKey: string;
  photoUrl?: string;
}

/** Font size in room units that keeps one line of text inside `width`. */
export const fitLine = (text: string, width: number, max: number, min = 6) => {
  const whole = width / (Math.max(1, text.length) * 0.6);
  if (whole >= min) return Math.min(max, whole);
  // Too long for one line: size for the longest part and let it wrap at spaces and hyphens.
  const part = Math.max(1, ...text.split(/[\s-]+/).map((p) => p.length + 1));
  return Math.max(min, Math.min(max, width / (part * 0.6)));
};

export const PIECE_LABEL: Record<FurnitureItem['type'], string> = {
  desk: '',
  'table-rect': '',
  'table-round': '',
  rug: 'Rug',
  'teacher-desk': 'Teacher',
};
