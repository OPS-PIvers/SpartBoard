/** Width of `text` at a 1px font size. */
export type MeasureText = (text: string) => number;

// Lexend semibold averages about 0.6em per glyph.
const estimate: MeasureText = (text) => text.length * 0.6;

const measurers = new Map<string, MeasureText>();

/** Canvas text measurer for the chip font; a per-glyph estimate where canvas is missing. */
export const chipMeasurer = (fontFamily: string): MeasureText => {
  const cached = measurers.get(fontFamily);
  if (cached) return cached;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx =
      typeof document === 'undefined'
        ? null
        : document.createElement('canvas').getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx || typeof ctx.measureText !== 'function') return estimate;
  ctx.font = `600 100px ${fontFamily}`;
  const c = ctx;
  const widths = new Map<string, number>();
  const measure: MeasureText = (text) => {
    let w = widths.get(text);
    if (w === undefined) {
      w = c.measureText(text).width / 100;
      widths.set(text, w);
    }
    return w;
  };
  measurers.set(fontFamily, measure);
  return measure;
};

/** Widest line when `name` is split at its best space into two lines. */
export const twoLineWidth = (name: string, measure: MeasureText): number => {
  const words = name.trim().split(/\s+/);
  let best = measure(name);
  for (let i = 1; i < words.length; i++) {
    const a = measure(words.slice(0, i).join(' '));
    const b = measure(words.slice(i).join(' '));
    best = Math.min(best, Math.max(a, b));
  }
  return best;
};

// Chip chrome in em: 0.4em side padding twice, lock 1.2em, a 0.3em gap; the centering spacer adds 1.5em.
const CHIP_CHROME_EM = 0.8 + 1.2 + 0.3;
const SPACER_EM = 1.5;
// Below this size the centering spacer gives its room back to the name.
const SPACER_MIN_PX = 16;
const LINE_HEIGHT = 1.15;
const CHIP_PAD_Y_EM = 0.6;
const BORDER_PX = 2;
const SAFETY = 0.94;

export interface GroupChipFitInput {
  cardW: number;
  cardH: number;
  /** Most names in any one group. */
  rowCount: number;
  names: readonly string[];
  measure: MeasureText;
  /** Window text size multiplier; scales the header and the cap. */
  textScale?: number;
}

export interface GroupChipFit {
  fontPx: number;
  /** Whether chips keep the spacer that balances the lock, so names sit centered. */
  spacer: boolean;
}

/** One font size for every name chip, the largest that fits every name on at most two lines. */
export const groupChipFit = ({
  cardW,
  cardH,
  rowCount,
  names,
  measure,
  textScale = 1,
}: GroupChipFitInput): GroupChipFit => {
  if (cardW <= 0 || cardH <= 0) return { fontPx: 14, spacer: true };
  const cardMin = Math.min(cardW, cardH);
  const clamp = (lo: number, v: number, hi: number) =>
    Math.max(lo, Math.min(hi, v));
  // Mirrors the cqmin clamps on the card header, body padding and chip gap.
  const headerFont = clamp(11, cardMin * 0.06, 22) * textScale;
  const headerH = headerFont * 1.5 + 2 * clamp(2, cardMin * 0.008, 6);
  const pad = clamp(6, cardMin * 0.02, 14);
  const gap = clamp(2, cardMin * 0.008, 6);
  const rows = Math.max(1, rowCount);
  const areaW = cardW - 2 * pad - 2;
  const areaH = cardH - headerH - 2 * pad - 2;
  const rowH = (areaH - gap * (rows - 1)) / rows - BORDER_PX;

  let one = 0;
  let two = 0;
  for (const name of names) {
    one = Math.max(one, measure(name));
    two = Math.max(two, twoLineWidth(name, measure));
  }
  const usableW = areaW - BORDER_PX;
  const fitFor = (chrome: number) =>
    Math.max(
      Math.min(rowH / (LINE_HEIGHT + CHIP_PAD_Y_EM), usableW / (one + chrome)),
      Math.min(
        rowH / (2 * LINE_HEIGHT + CHIP_PAD_Y_EM),
        usableW / (two + chrome)
      )
    ) * SAFETY;
  const cap = 36 * textScale;
  const centered = Math.min(cap, fitFor(CHIP_CHROME_EM + SPACER_EM));
  if (centered >= SPACER_MIN_PX) return { fontPx: centered, spacer: true };
  // Capped at the switch size, so dropping the spacer never makes names jump bigger.
  const tight = Math.min(cap, SPACER_MIN_PX, fitFor(CHIP_CHROME_EM));
  return { fontPx: Math.max(10, tight), spacer: false };
};

export interface GroupLayoutInput extends Omit<
  GroupChipFitInput,
  'cardW' | 'cardH'
> {
  groupCount: number;
  /** Grid content box in px. */
  width: number;
  height: number;
}

export interface GroupLayout extends GroupChipFit {
  cols: number;
  rows: number;
  cardW: number;
  cardH: number;
}

/** Grid gap in px, mirroring clamp(6px, 2cqmin, 16px). */
export const groupGridGap = (width: number, height: number) =>
  Math.max(6, Math.min(16, Math.min(width, height) * 0.02));

/** Column count whose cards give names the largest size; never shrinks names as the widget grows. */
export const pickGroupLayout = ({
  groupCount,
  width,
  height,
  ...fit
}: GroupLayoutInput): GroupLayout => {
  const count = Math.max(1, groupCount);
  if (width <= 0 || height <= 0) {
    return {
      fontPx: 14,
      spacer: true,
      cols: count,
      rows: 1,
      cardW: 0,
      cardH: 0,
    };
  }
  const gap = groupGridGap(width, height);
  let best: GroupLayout | null = null;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    // Skip grids that leave more than a fifth of their cells empty.
    if (count > 1 && (cols * rows - count) / (cols * rows) > 0.2) continue;
    const cardW = (width - gap * (cols - 1)) / cols;
    const cardH = (height - gap * (rows - 1)) / rows;
    const chip = groupChipFit({ ...fit, cardW, cardH });
    const layout = { ...chip, cols, rows, cardW, cardH };
    if (!best) {
      best = layout;
      continue;
    }
    // Ties (names at their cap) go to the squarer card.
    const tie = Math.abs(chip.fontPx - best.fontPx) < 1e-6;
    const squarer =
      Math.abs(Math.log(cardW / cardH)) <
      Math.abs(Math.log(best.cardW / best.cardH));
    if (chip.fontPx > best.fontPx + 1e-6 || (tie && squarer)) best = layout;
  }
  return best as GroupLayout;
};
