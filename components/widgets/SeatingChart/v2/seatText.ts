import type { FurnitureItem } from '@/types';
import { FURNITURE } from './roomLayouts';

export interface SeatOccupant {
  id: string;
  first: string;
  last: string;
  photoKey: string;
  photoUrl?: string;
}

// Average glyph width of the bold app font, as a share of its size, with a little to spare.
const CHAR_W = 0.72;

/** Half the gap kept between touching pieces, in room units. */
export const GUTTER = 2;
/** Space between a piece's edge and its students. */
export const SEAT_PAD = GUTTER + 3;
/** Corner radius of a desk, in room units. */
export const SEAT_RADIUS = 8;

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

export interface OccupantLayout {
  firstPx: number;
  lastPx: number;
  /** Photo side in room units, 0 for none. */
  avatar: number;
  /** Photo beside the names instead of above them. */
  row: boolean;
}

const GAP = 3;
const LINE = 1.15;
/** Smallest photo worth showing; a smaller one is left out rather than squeezed. */
const MIN_PHOTO = 24;
/** Below this the names need the whole seat, so the photo is left out. */
const MIN_NAME = 8;

/** Photo beside the names on a wide seat, above them otherwise; every seat of one shape gets the same photo size. */
export const occupantLayout = (
  o: Pick<SeatOccupant, 'first' | 'last'>,
  w: number,
  h: number,
  compact: boolean,
  showPhotos: boolean
): OccupantLayout => {
  const names = (width: number) => {
    const first = fitLine(o.first, width, compact ? 15 : 18);
    const last = compact || !o.last ? 0 : fitLine(o.last, width, 13);
    // Lines are drawn a little taller than the font so descenders aren't clipped.
    const height =
      LINE * first * linesAt(o.first, first, width) +
      (last ? LINE * last * linesAt(o.last, last, width) + 2 : 0);
    return { first, last, height };
  };
  const plain = names(w);
  const none = {
    firstPx: plain.first,
    lastPx: plain.last,
    avatar: 0,
    row: false,
  };
  if (!showPhotos) return none;
  const row = !compact && w >= h * 1.25;
  if (row) {
    const photo = Math.min(h, w * 0.45);
    const side = names(w - photo - GAP);
    const k = Math.min(1, h / side.height);
    if (photo >= MIN_PHOTO && side.first * k >= MIN_NAME)
      return {
        firstPx: side.first * k,
        lastPx: side.last * k,
        avatar: photo,
        row: true,
      };
    return none;
  }
  const photo = Math.min(w, h * 0.6);
  const k = Math.min(1, (h - photo - GAP) / plain.height);
  if (photo >= MIN_PHOTO && k > 0 && plain.first * k >= MIN_NAME)
    return {
      firstPx: plain.first * k,
      lastPx: plain.last * k,
      avatar: photo,
      row: false,
    };
  return none;
};

/** Name sizes for the bar across the bottom of a full-bleed photo; on a wide seat both names share one line so the bar stays low. */
export const bleedLayout = (
  o: Pick<SeatOccupant, 'first' | 'last'>,
  w: number,
  h: number
) => {
  const barPad = 3;
  const inner = w - barPad * 2 - 2;
  const oneLine = !!o.last && w >= h * 1.15;
  if (oneLine) {
    const both = `${o.first} ${o.last}`;
    const px = fitLine(both, inner, 16);
    const text = LINE * px * linesAt(both, px, inner);
    const k = Math.min(1, (h * 0.3 - barPad * 2) / text);
    return {
      firstPx: px * k,
      lastPx: px * k,
      barPad,
      oneLine,
      barH: text * k + barPad * 2,
    };
  }
  const first = fitLine(o.first, inner, 18);
  const last = o.last ? fitLine(o.last, inner, 13) : 0;
  const text =
    LINE * first * linesAt(o.first, first, inner) +
    (last ? LINE * last * linesAt(o.last, last, inner) + 1 : 0);
  const k = Math.min(1, (h * 0.36 - barPad * 2) / text);
  return {
    firstPx: first * k,
    lastPx: last * k,
    barPad,
    oneLine,
    barH: text * k + barPad * 2,
  };
};

/** How the photo sits above the names: it ends a little into the name area, where a white gradient fades it out. */
export const bleedPhoto = (h: number, barH: number) => {
  const fade = Math.min(barH * 0.8, h * 0.22);
  const height = h - barH + fade * 0.5;
  return { height, fade, fadeTop: height - fade };
};

/** Name shown on a piece nobody sits at; unknown kinds show nothing. */
export const pieceLabel = (f: FurnitureItem): string =>
  f.label ??
  (FURNITURE as Partial<Record<string, { label: string }>>)[f.type]?.label ??
  '';

/** Label size that fits a piece's width on one line and its height, for thin pieces like doors and boards. */
export const labelPx = (label: string, w: number, h: number) =>
  Math.max(6, Math.min(fitLine(label, w, 15), h * 0.7));

/** Pieces nobody sits at only need a hairline of padding, so thin ones still fit their label. */
export const piecePad = (f: FurnitureItem) =>
  isSeatType(f.type) ? SEAT_PAD : GUTTER + 1;

const isSeatType = (type: string) =>
  ((FURNITURE as Partial<Record<string, { seats: number }>>)[type]?.seats ??
    0) > 0;

/** Text is turned back upright on seats; a shelf or door turned onto a side wall keeps its label running along it. */
export const textSpace = (f: FurnitureItem) => {
  const quarter = Math.round(((f.rotation % 180) + 180) % 180) === 90;
  const upright = isSeatType(f.type) || !quarter;
  const swap = upright && quarter;
  // A trapezoid's slanted ends are tucked under its neighbours, so names stay in its middle.
  const across = f.type === 'table-trapezoid' ? f.width * 0.62 : f.width;
  return {
    w: swap ? f.height : across,
    h: swap ? across : f.height,
    turn: upright ? -f.rotation : 0,
  };
};
