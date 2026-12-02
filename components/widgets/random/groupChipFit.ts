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

  return fitNames({
    usableW: areaW - BORDER_PX,
    rowH,
    names,
    measure,
    chromeEm: CHIP_CHROME_EM,
    spacerEm: SPACER_EM,
    cap: 36 * textScale,
  });
};

interface FitNamesInput {
  /** Chip width in px, borders already taken off. */
  usableW: number;
  /** Chip height in px, borders already taken off. */
  rowH: number;
  names: readonly string[];
  measure: MeasureText;
  /** Everything beside the name on one row, in em. */
  chromeEm: number;
  /** Extra em a centering spacer needs; 0 when there is none. */
  spacerEm: number;
  cap: number;
}

/** Widest single-line and two-line width across `names`, at a 1px font. */
const widestNames = (names: readonly string[], measure: MeasureText) => {
  let one = 0;
  let two = 0;
  for (const name of names) {
    one = Math.max(one, measure(name));
    two = Math.max(two, twoLineWidth(name, measure));
  }
  return { one, two };
};

/** Largest font that fits names of these widths on one or two lines, before any cap or floor. */
const namesFitPx = (
  usableW: number,
  rowH: number,
  { one, two }: { one: number; two: number },
  chrome: number
) =>
  Math.max(
    Math.min(rowH / (LINE_HEIGHT + CHIP_PAD_Y_EM), usableW / (one + chrome)),
    Math.min(rowH / (2 * LINE_HEIGHT + CHIP_PAD_Y_EM), usableW / (two + chrome))
  ) * SAFETY;

/** The shared name fit: the largest size that shows every name on one or two lines. */
const fitNames = ({
  usableW,
  rowH,
  names,
  measure,
  chromeEm,
  spacerEm,
  cap,
}: FitNamesInput): GroupChipFit => {
  const widths = widestNames(names, measure);
  const fitFor = (chrome: number) => namesFitPx(usableW, rowH, widths, chrome);
  const centered = Math.min(cap, fitFor(chromeEm + spacerEm));
  if (centered >= SPACER_MIN_PX) return { fontPx: centered, spacer: true };
  // Capped at the switch size, so dropping the spacer never makes names jump bigger.
  const tight = Math.min(cap, SPACER_MIN_PX, fitFor(chromeEm));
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

// Shuffle chip chrome in em: 0.4em side padding twice, lock and check 1.2em each, two 0.3em gaps.
const SHUFFLE_CHIP_CHROME_EM = 0.8 + 1.2 + 1.2 + 0.6;
/** Position number size, relative to the name. */
export const SHUFFLE_INDEX_EM = 0.7;
// Monospace digits are 0.6em wide; a little extra keeps two digits off the edge.
const DIGIT_EM = 0.62;
/** Gap between the position number and the chip, in em of the name. */
export const SHUFFLE_INDEX_GAP_EM = 0.3;

export interface ShuffleLayoutInput {
  count: number;
  /** Grid content box in px. */
  width: number;
  height: number;
  names: readonly string[];
  measure: MeasureText;
  /** Lines style has no gap between rows. */
  lines?: boolean;
  textScale?: number;
}

export interface ShuffleLayout {
  fontPx: number;
  cols: number;
  rows: number;
  columnGap: number;
  rowGap: number;
  /** Width of the position number column, in em of the number itself. */
  indexEm: number;
  /** Tallest a row may grow, so capped names don't sit in big empty cards. */
  maxRowPx: number;
}

// How much taller than its name a capped row may grow.
const ROW_SLACK = 1.5;

/** Shuffle grid gaps in px. */
export const shuffleGaps = (width: number, height: number, lines: boolean) => {
  const min = Math.min(width, height);
  return {
    columnGap: groupGridGap(width, height),
    rowGap: lines ? 0 : Math.max(4, Math.min(12, min * 0.015)),
  };
};

/** Column count whose rows give Shuffle names the largest size, sized by the same fit as Groups. */
export const pickShuffleLayout = ({
  count,
  width,
  height,
  names,
  measure,
  lines = false,
  textScale = 1,
}: ShuffleLayoutInput): ShuffleLayout => {
  const n = Math.max(1, count);
  const digits = String(n).length;
  const indexEm = digits * DIGIT_EM;
  const chromeEm =
    SHUFFLE_CHIP_CHROME_EM + SHUFFLE_INDEX_EM * indexEm + SHUFFLE_INDEX_GAP_EM;
  const { columnGap, rowGap } = shuffleGaps(width, height, lines);
  if (width <= 0 || height <= 0) {
    return {
      fontPx: 14,
      cols: 1,
      rows: n,
      columnGap,
      rowGap,
      indexEm,
      maxRowPx: Infinity,
    };
  }
  const widths = widestNames(names, measure);
  const cap = 36 * textScale;
  type Candidate = ShuffleLayout & {
    raw: number;
    tier: number;
    oneLine: boolean;
    fit: number;
  };
  let best: Candidate | null = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    // Skip grids that leave more than a fifth of their cells empty.
    if (n > 1 && (cols * rows - n) / (cols * rows) > 0.2) continue;
    // Names fill column by column, so skip grids that would leave a whole column blank.
    if (Math.ceil(n / rows) < cols) continue;
    const cellW = (width - columnGap * (cols - 1)) / cols;
    const cellH = (height - rowGap * (rows - 1)) / rows;
    // Compared before the 10px floor, so a crowded widget still picks the roomiest grid.
    const raw = Math.min(
      cap,
      namesFitPx(cellW - BORDER_PX, cellH - BORDER_PX, widths, chromeEm)
    );
    const fontPx = Math.max(10, raw);
    // The position number never drops under 10px, so it takes more of a small name's room.
    const floorChromeEm =
      chromeEm + Math.max(0, 10 / fontPx - SHUFFLE_INDEX_EM) * indexEm;
    const oneLine = (widths.one + floorChromeEm) * fontPx <= cellW - BORDER_PX;
    const twoLinesFit =
      (widths.two + floorChromeEm) * fontPx <= cellW - BORDER_PX &&
      fontPx * (2 * LINE_HEIGHT) <= cellH - BORDER_PX;
    // At the 10px floor, a grid where every name still shows beats one that cuts names off.
    const oneLineShows = oneLine && fontPx * LINE_HEIGHT <= cellH - BORDER_PX;
    const tier = raw >= 10 ? 2 : oneLineShows || twoLinesFit ? 1 : 0;
    const lineCount = oneLine ? 1 : 2;
    const chipAspect =
      ((oneLine ? widths.one : widths.two) + chromeEm) /
      (lineCount * LINE_HEIGHT + CHIP_PAD_Y_EM);
    // How far the cell is from a snug fit.
    const fit = Math.abs(Math.log(cellW / cellH) - Math.log(chipAspect));
    const maxRowPx =
      fontPx * (lineCount * LINE_HEIGHT + CHIP_PAD_Y_EM) * ROW_SLACK +
      BORDER_PX;
    const layout: Candidate = {
      fontPx,
      cols,
      rows,
      columnGap,
      rowGap,
      indexEm,
      maxRowPx,
      raw,
      tier,
      oneLine,
      fit,
    };
    // Ties at the cap go to names on one line, then to the snuggest cell.
    const tie =
      best !== null && tier === best.tier && Math.abs(raw - best.raw) < 1e-6;
    if (
      !best ||
      tier > best.tier ||
      (tier === best.tier && raw > best.raw + 1e-6) ||
      (tie && oneLine && !best.oneLine) ||
      (tie && oneLine === best.oneLine && fit < best.fit)
    ) {
      best = layout;
    }
  }
  const {
    raw: _raw,
    oneLine: _oneLine,
    fit: _fit,
    ...layout
  } = best as Candidate;
  return layout;
};
