/**
 * Paints a synthetic scan of a paper answer sheet from the same millimetre
 * layout the printer uses, so reader tests exercise real geometry without a
 * browser canvas. Scale, offset, rotation and ink density are all dials.
 */

import type { PaperPageMap } from '@/types';
import {
  WRITTEN_OUTLINE_MM,
  mcItemsOf,
  writtenBoxBandsMm,
  writtenItemsOf,
  itemBubbleRectMm,
} from '@/utils/paperPageMap';
import {
  BUBBLE_DIAMETER_MM,
  BUBBLE_LETTER_GREY,
  MARKER_CELL_COUNT,
  PAGE_HEIGHT_MM,
  PAGE_WIDTH_MM,
  REGISTRATION_MARK_CENTERS_MM,
  REGISTRATION_MARK_SIZE_MM,
  STIMULUS_RECT_MM,
  bubbleRectMm,
  markerCellRectMm,
  questionChoiceTextRectMm,
  questionStemRectMm,
  type PaperGrid,
  type RectMm,
} from '@/utils/paperSheetLayout';
import {
  encodePaperMarker,
  type PaperMarkerPayload,
} from '@/utils/paperSheetMarker';
import type { RasterPage } from '@/utils/paperSheetReader';
import { SCORE_LABEL_W_MM, scoreBubbles } from '@/utils/paperScoreRow';
import { rowsOnPage } from '@/utils/paperSheetReader';

export interface SyntheticMark {
  row: number;
  choice: number;
  /** 0..1 chance each pixel is inked; 1 = solid, ~0.3 = a faint pencil mark. */
  density?: number;
}

/** A block of teacher artwork inside the right-half stimulus band (D4). */
export interface SyntheticStimulus {
  /** Share of the band's height the block covers, measured from its top. */
  heightFraction: number;
  /** Grey it is painted at; a photocopied photo lands near 0x80. */
  tone: number;
}

/** Handwriting inside one written box, in millimetres relative to the box's top-left. */
export interface SyntheticWriting {
  questionId: string;
  /** Word-like blocks; defaults to three words on the first line. */
  strokes?: RectMm[];
  /** 0..1 ink coverage inside each stroke; pencil is patchy. */
  density?: number;
  /** Grey of the lead or ink; pencil through a copier lands near 0x90-0xb0. */
  tone?: number;
}

/** Teacher score bubbles filled under a written box, by bubble value (10, 20, … tens; 0-9 ones; 0.5). */
export interface SyntheticScoreMark {
  questionId: string;
  /** Tens values (10, 20, …), ones values (0-9) and 0.5 name distinct bubbles. */
  values: number[];
  /** 0..1 ink coverage; ~0.08 is a faint, half-erased mark. */
  density?: number;
}

export interface SyntheticSheetOptions {
  marker: PaperMarkerPayload;
  questionCount: number;
  choiceCount: number;
  /** Answer columns the sheet was printed with; defaults to two. */
  columnsPerPage?: PaperGrid;
  /** Paint solid text-like lines in every row's question-text box (`'questions'` grid). */
  questionText?: boolean;
  /** Artwork stacked from the top of the stimulus band. */
  stimuli?: SyntheticStimulus[];
  /** Grey blocks anywhere on the page, such as a question's stimulus block. */
  artwork?: { rect: RectMm; tone: number }[];
  /**
   * Paint the page from a v2 page map instead of arithmetic: bubbles at each MC
   * item's origin, and each written box's rule lines as the sheet prints them.
   * A mark's `row` is then the position in the page's MC items.
   */
  pageMap?: PaperPageMap;
  writing?: SyntheticWriting[];
  /** Filled score bubbles; every item's printed score row is painted either way. */
  scoreMarks?: SyntheticScoreMark[];
  /** Grey the outline, rule, grid and axis lines print at; defaults to the sheet's (BUBBLE_LETTER_GREY). */
  ruleGrey?: number;
  marks?: SyntheticMark[];
  /** Pixels per millimetre; 200 dpi is about 7.87. */
  pxPerMm?: number;
  /** Scanner offset in pixels, applied after scaling. */
  offsetPx?: { x: number; y: number };
  /** Feed the page upside down. */
  rotated?: boolean;
  /** Small skew about the page centre, in degrees, as a crooked feed would give. */
  skewDeg?: number;
  /** Leave out one registration mark, by index. */
  dropRegistrationMark?: number;
  /** Random speckle probability per pixel. */
  noise?: number;
  /** Deterministic pseudo-random source. */
  seed?: number;
  /**
   * Paint the printed choice letter inside every bubble, as a filled grey disc
   * covering the whole area the reader samples. Shape is irrelevant — the page
   * is binarised before sampling — so this is the worst case any glyph could be.
   *
   * This painter is hard bimodal, so its Otsu cut lands near the ink value
   * rather than a real scan's. Good for proving the margin exists, not for
   * pinning the grey at which it runs out.
   */
  printedLetters?: boolean;
  /** Grey the printed letter is painted at; defaults to what the sheet prints. */
  letterGrey?: number;
}

const mulberry32 = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function paintSyntheticSheet(opts: SyntheticSheetOptions): RasterPage {
  const pxPerMm = opts.pxPerMm ?? 7.87;
  const offset = opts.offsetPx ?? { x: 0, y: 0 };
  const width = Math.round(PAGE_WIDTH_MM * pxPerMm + offset.x * 2);
  const height = Math.round(PAGE_HEIGHT_MM * pxPerMm + offset.y * 2);
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const rand = mulberry32(opts.seed ?? 1);

  const skew = ((opts.skewDeg ?? 0) * Math.PI) / 180;
  const toPx = (xMm: number, yMm: number) => {
    const x = (opts.rotated ? PAGE_WIDTH_MM - xMm : xMm) - PAGE_WIDTH_MM / 2;
    const y = (opts.rotated ? PAGE_HEIGHT_MM - yMm : yMm) - PAGE_HEIGHT_MM / 2;
    const rx = x * Math.cos(skew) - y * Math.sin(skew) + PAGE_WIDTH_MM / 2;
    const ry = x * Math.sin(skew) + y * Math.cos(skew) + PAGE_HEIGHT_MM / 2;
    return { x: rx * pxPerMm + offset.x, y: ry * pxPerMm + offset.y };
  };
  const ink = (px: number, py: number, density = 1, tone = 20) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    if (density < 1 && rand() > density) return;
    const o = (py * width + px) * 4;
    if (data[o] <= tone) return;
    data[o] = tone;
    data[o + 1] = tone;
    data[o + 2] = tone;
  };
  const fillRect = (r: RectMm, density = 1, tone = 20) => {
    const a = toPx(r.x, r.y);
    const b = toPx(r.x + r.w, r.y + r.h);
    for (
      let y = Math.floor(Math.min(a.y, b.y));
      y < Math.max(a.y, b.y);
      y += 1
    ) {
      for (
        let x = Math.floor(Math.min(a.x, b.x));
        x < Math.max(a.x, b.x);
        x += 1
      )
        ink(x, y, density, tone);
    }
  };
  const fillDisc = (
    r: RectMm,
    radiusMm: number,
    density = 1,
    innerMm = 0,
    tone = 20
  ) => {
    const c = toPx(r.x + r.w / 2, r.y + r.h / 2);
    const rp = radiusMm * pxPerMm;
    const ip = innerMm * pxPerMm;
    for (let y = Math.floor(c.y - rp); y <= Math.ceil(c.y + rp); y += 1) {
      for (let x = Math.floor(c.x - rp); x <= Math.ceil(c.x + rp); x += 1) {
        const d = Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y);
        if (d <= rp && d >= ip) ink(x, y, density, tone);
      }
    }
  };

  REGISTRATION_MARK_CENTERS_MM.forEach((centre, i) => {
    if (i === opts.dropRegistrationMark) return;
    fillRect({
      x: centre.x - REGISTRATION_MARK_SIZE_MM / 2,
      y: centre.y - REGISTRATION_MARK_SIZE_MM / 2,
      w: REGISTRATION_MARK_SIZE_MM,
      h: REGISTRATION_MARK_SIZE_MM,
    });
  });

  const cells = encodePaperMarker(opts.marker);
  for (let i = 0; i < MARKER_CELL_COUNT; i += 1) {
    if (cells[i]) fillRect(markerCellRectMm(i));
  }

  const columns = opts.pageMap?.grid ?? opts.columnsPerPage ?? 2;
  const radius = BUBBLE_DIAMETER_MM / 2;
  const letterTone = opts.letterGrey ?? BUBBLE_LETTER_GREY;
  const mapRows = opts.pageMap
    ? mcItemsOf(opts.pageMap).sort((a, b) => a.sheetRow - b.sheetRow)
    : null;
  const rows = mapRows
    ? mapRows.length
    : rowsOnPage(opts.marker.page, opts.questionCount, columns);
  const bubbleAt = (row: number, choice: number): RectMm =>
    mapRows
      ? itemBubbleRectMm(mapRows[row], choice, columns)
      : bubbleRectMm(row, choice, columns);
  for (let row = 0; row < rows; row += 1) {
    const printed = mapRows?.[row].choices ?? opts.choiceCount;
    for (let c = 0; c < printed; c += 1) {
      const rect = bubbleAt(row, c);
      fillDisc(rect, radius, 1, radius - 0.3);
      if (opts.printedLetters) {
        fillDisc(rect, radius - 0.4, 1, 0, letterTone);
      }
    }
  }
  if (opts.pageMap) {
    const ruleTone = opts.ruleGrey ?? BUBBLE_LETTER_GREY;
    for (const item of writtenItemsOf(opts.pageMap)) {
      // Header: number and stem, printed black like any question text.
      fillRect(
        {
          x: item.headerMm.x,
          y: item.headerMm.y + 0.6,
          w: Math.min(item.headerMm.w, 60),
          h: 2.4,
        },
        0.55
      );
      // 1 mm pieces, so a skewed feed tilts the line instead of fattening its bounding box.
      const hLine = (y: number, weight: number): void => {
        for (let x = item.boxMm.x; x < item.boxMm.x + item.boxMm.w; x += 1) {
          fillRect(
            {
              x,
              y,
              w: Math.min(1, item.boxMm.x + item.boxMm.w - x),
              h: weight,
            },
            1,
            ruleTone
          );
        }
      };
      const vLine = (x: number, weight: number): void => {
        for (let y = item.boxMm.y; y < item.boxMm.y + item.boxMm.h; y += 1) {
          fillRect(
            {
              x,
              y,
              w: weight,
              h: Math.min(1, item.boxMm.y + item.boxMm.h - y),
            },
            1,
            ruleTone
          );
        }
      };
      const o = WRITTEN_OUTLINE_MM;
      hLine(item.boxMm.y, o);
      hLine(item.boxMm.y + item.boxMm.h - o, o);
      vLine(item.boxMm.x, o);
      vLine(item.boxMm.x + item.boxMm.w - o, o);
      const bands = writtenBoxBandsMm(item);
      for (const r of bands.rows)
        hLine(r.centreMm - r.weightMm / 2, r.weightMm);
      for (const c of bands.cols)
        vLine(c.centreMm - c.weightMm / 2, c.weightMm);
      if (item.score) {
        // The "Score of N" label, printed black, then the empty rings.
        fillRect(
          {
            x: item.score.originMm.x,
            y: item.score.originMm.y + 1,
            w: SCORE_LABEL_W_MM - 3,
            h: 2.4,
          },
          0.55
        );
        const bubbles = scoreBubbles(item.score);
        const rectOf = (c: { x: number; y: number }): RectMm => ({
          x: c.x - radius,
          y: c.y - radius,
          w: radius * 2,
          h: radius * 2,
        });
        for (const b of bubbles) {
          fillDisc(rectOf(b.centerMm), radius, 1, radius - 0.3);
          if (opts.printedLetters)
            fillDisc(rectOf(b.centerMm), radius - 0.4, 1, 0, letterTone);
        }
        const marked = opts.scoreMarks?.find(
          (m) => m.questionId === item.questionId
        );
        for (const v of marked?.values ?? []) {
          const segment = v === 0.5 ? 'half' : v >= 10 ? 'tens' : 'ones';
          const b = bubbles.find((x) => x.segment === segment && x.value === v);
          if (!b)
            throw new Error(`no score bubble ${v} under ${item.questionId}`);
          fillDisc(rectOf(b.centerMm), radius, marked?.density ?? 1);
        }
      }
      const writing = opts.writing?.find(
        (w) => w.questionId === item.questionId
      );
      if (writing) {
        const strokes = writing.strokes ?? [
          { x: 4, y: 2.5, w: 14, h: 4.5 },
          { x: 22, y: 2.5, w: 9, h: 4.5 },
          { x: 35, y: 2.5, w: 18, h: 4.5 },
        ];
        for (const s of strokes) {
          fillRect(
            { x: item.boxMm.x + s.x, y: item.boxMm.y + s.y, w: s.w, h: s.h },
            writing.density ?? 0.5,
            writing.tone ?? 40
          );
        }
      }
    }
  }
  if (opts.questionText && columns === 'questions') {
    // Lines of glyph ink: three for the stem, one beside every bubble.
    const inkLines = (box: RectMm, lines: number) => {
      for (let l = 0; l < lines; l += 1) {
        fillRect(
          { x: box.x, y: box.y + l * 3.6 + 0.6, w: box.w, h: 2.4 },
          0.55
        );
      }
    };
    for (let row = 0; row < rows; row += 1) {
      inkLines(questionStemRectMm(row), 3);
      for (let c = 0; c < opts.choiceCount; c += 1) {
        inkLines(questionChoiceTextRectMm(row, c), 1);
      }
    }
  }
  for (const mark of opts.marks ?? []) {
    fillDisc(bubbleAt(mark.row, mark.choice), radius, mark.density ?? 1);
  }

  let stimulusTopMm = STIMULUS_RECT_MM.y;
  for (const stimulus of opts.stimuli ?? []) {
    const h = STIMULUS_RECT_MM.h * stimulus.heightFraction;
    fillRect(
      { x: STIMULUS_RECT_MM.x, y: stimulusTopMm, w: STIMULUS_RECT_MM.w, h },
      1,
      stimulus.tone
    );
    stimulusTopMm += h;
  }

  for (const art of opts.artwork ?? []) fillRect(art.rect, 1, art.tone);

  if (opts.noise) {
    for (let i = 0; i < width * height; i += 1) {
      if (rand() < opts.noise) ink(i % width, Math.floor(i / width));
    }
  }

  return { width, height, data };
}
