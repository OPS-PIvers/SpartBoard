/**
 * Geometry for printed paper answer sheets, in millimetres from the page's
 * top-left corner. Single source of truth: the printer draws from these
 * numbers and the scan reader recovers bubble positions from them, so the two
 * halves can never drift. See docs/plans/shipped/QUIZ_PAPER_ANSWER_SHEETS.md §4-§5.
 */

import type { PaperBatch, PaperColumns, PaperGrid } from '@/types';

export type { PaperColumns, PaperGrid };

/** US Letter portrait. Every constant below is millimetres on this page. */
export const PAGE_WIDTH_MM = 215.9;
export const PAGE_HEIGHT_MM = 279.4;

/** Solid corner squares the reader fits an affine transform to (plan Q13). */
export const REGISTRATION_MARK_SIZE_MM = 5;
const REGISTRATION_INSET_MM = 12;

export interface PointMm {
  x: number;
  y: number;
}

export interface RectMm {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Mark centres, in the fixed order the reader pairs them up in. */
export const REGISTRATION_MARK_CENTERS_MM: readonly PointMm[] = [
  { x: REGISTRATION_INSET_MM, y: REGISTRATION_INSET_MM },
  { x: PAGE_WIDTH_MM - REGISTRATION_INSET_MM, y: REGISTRATION_INSET_MM },
  { x: REGISTRATION_INSET_MM, y: PAGE_HEIGHT_MM - REGISTRATION_INSET_MM },
  {
    x: PAGE_WIDTH_MM - REGISTRATION_INSET_MM,
    y: PAGE_HEIGHT_MM - REGISTRATION_INSET_MM,
  },
];

export const MARKER_GRID_ROWS = 4;
export const MARKER_GRID_COLS = 15;
/** Total cells; `paperSheetMarker.ts` encodes exactly this many bits. */
export const MARKER_CELL_COUNT = MARKER_GRID_ROWS * MARKER_GRID_COLS;
/** Cell pitch. The ink square is smaller so neighbours never bleed together. */
export const MARKER_CELL_PITCH_MM = 4;
export const MARKER_CELL_SIZE_MM = 3;
/** Top-left of the marker grid, clear of the corner marks and the header. */
export const MARKER_ORIGIN_MM: PointMm = { x: 140, y: 22 };

/** Header band reserved for student name, class, quiz title and page number. */
export const HEADER_RECT_MM: RectMm = { x: 20, y: 20, w: 115, h: 26 };

/** Bottom-centre branding band; clear of the corner windows and the last row. */
export const FOOTER_RECT_MM: RectMm = {
  x: 40,
  y: PAGE_HEIGHT_MM - 13,
  w: PAGE_WIDTH_MM - 80,
  h: 9,
};

export const GRID_TOP_MM = 58;
export const ROW_PITCH_MM = 8;
export const ROWS_PER_COLUMN = 25;
export const COLUMNS_PER_PAGE = 2;
/** Fixed per-page capacity; longer tests continue onto further pages (Q11). */
export const QUESTIONS_PER_PAGE = ROWS_PER_COLUMN * COLUMNS_PER_PAGE;

/** Batches printed before sheet stimuli existed carry no count and are two-column. */
export const DEFAULT_COLUMNS_PER_PAGE: PaperColumns = COLUMNS_PER_PAGE;

/** Question-text layout: each question's stem, then one line per choice with its bubble beside it. */
export const QUESTION_GRID_TOP_MM = 54;
export const QUESTION_ROW_PITCH_MM = 42;
export const QUESTION_ROWS_PER_PAGE = 5;
/** Stem box; stops short of the bottom-right corner search window. */
export const QUESTION_STEM_X_MM = 36;
export const QUESTION_STEM_W_MM = 144;
export const QUESTION_STEM_H_MM = 10.8;
export const QUESTION_CHOICE_TOP_MM = 12;
export const QUESTION_CHOICE_LINE_MM = 6;
/** Line height of a printed stem; the stem box holds `QUESTION_STEM_MAX_LINES` of them. */
export const QUESTION_STEM_LINE_MM = 3.6;
export const QUESTION_STEM_MAX_LINES = 3;
/** Blank space after a question's last bubble on a page-mapped question-text sheet. */
export const QUESTION_ROW_GAP_MM = 5;
/** Lowest a question-text row may reach: where the fifth fixed-pitch row ended. */
export const QUESTION_GRID_BOTTOM_MM = 263;
/** Bubble x of every choice; clears the bottom-left corner window. */
export const QUESTION_CHOICE_X_MM = 36;
/** Gap between a bubble and its choice text. */
export const QUESTION_CHOICE_TEXT_GAP_MM = 2;

/** The grid a batch printed in. */
export function paperGridOf(
  batch: Pick<PaperBatch, 'columnsPerPage' | 'sheetLayout'>
): PaperGrid {
  return batch.sheetLayout === 'questions'
    ? 'questions'
    : (batch.columnsPerPage ?? DEFAULT_COLUMNS_PER_PAGE);
}

const rowsPerColumn = (grid: PaperGrid): number =>
  grid === 'questions' ? QUESTION_ROWS_PER_PAGE : ROWS_PER_COLUMN;

/** Per-page capacity of a grid. */
export function questionsPerPage(
  columns: PaperGrid = DEFAULT_COLUMNS_PER_PAGE
): number {
  return columns === 'questions'
    ? QUESTION_ROWS_PER_PAGE
    : ROWS_PER_COLUMN * columns;
}

/**
 * Right-half band a single-column sheet prints stimuli in
 * (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D3). `paperSheetLayout.test.ts`
 * proves it clears the left column, the header, the marker grid, the reader's
 * corner search windows and the footer, so moving any of those fails the test.
 */
export const STIMULUS_RECT_MM: RectMm = { x: 84, y: 52, w: 94, h: 204 };

/**
 * Corner areas the reader searches for registration marks; nothing printed may
 * enter them. Mirrors `READER_THRESHOLDS.registrationSearchFraction`, pinned by test.
 */
export const CORNER_WINDOW_FRACTION = 0.16;
export const CORNER_WINDOW_W_MM = PAGE_WIDTH_MM * CORNER_WINDOW_FRACTION;
export const CORNER_WINDOW_H_MM = PAGE_HEIGHT_MM * CORNER_WINDOW_FRACTION;

export function cornerWindowsMm(): RectMm[] {
  const w = CORNER_WINDOW_W_MM;
  const h = CORNER_WINDOW_H_MM;
  return [
    { x: 0, y: 0, w, h },
    { x: PAGE_WIDTH_MM - w, y: 0, w, h },
    { x: 0, y: PAGE_HEIGHT_MM - h, w, h },
    { x: PAGE_WIDTH_MM - w, y: PAGE_HEIGHT_MM - h, w, h },
  ];
}

/** Handwritten answer boxes: one 8 mm grid row per ruled line. */
export const WRITTEN_LINE_PITCH_MM = ROW_PITCH_MM;
/** Header rows above a box: number and stem, or number only on stubs. */
export const WRITTEN_HEADER_ROWS_WITH_STEM = 2;
export const WRITTEN_HEADER_ROWS_NUMBER_ONLY = 1;
/** Space left under a written block before the next row, as under a bubble (8 mm row, 5 mm bubble). */
export const WRITTEN_BLOCK_GAP_MM = 3;
/** Full-width box extent: as wide as the corner windows allow, so it is clear of them at any height. */
export const WRITTEN_BOX_X_MM = 35;
export const WRITTEN_BOX_W_MM = 146;
/** A written block with a page of its own starts just under the header, not at the bubble grid. */
export const OWN_PAGE_TOP_MM = 48;
/** Lowest a written box may reach: where a Full box on the bubble grid always ended. */
export const WRITTEN_BOX_BOTTOM_MM = 263;
/** Header extent, number included; starts at the answer column's number. */
export const WRITTEN_HEADER_X_MM = 24;
/** One-column (stimulus) sheets keep boxes in the left column, clear of the stimulus. */
export const WRITTEN_ONE_COLUMN_X_MM = 24;
export const WRITTEN_ONE_COLUMN_W_MM = 58;

/** A whole prompt above its box: figures sit at the right of the header, text at 11 pt beside them. */
export const PROMPT_BASE_PT = 11;
/** Rough Arial width of one character, and height of one line, per point. */
export const PT_CHAR_MM = 0.19;
export const PT_LINE_MM = 0.48;
export const PROMPT_FIGURE_W_MM = 64;
export const PROMPT_FIGURE_MIN_H_MM = 56;
export const PROMPT_GUTTER_MM = 4;
/** Height of a version label line above the prompt. */
export const PROMPT_LABEL_MM = 7;
/** Most header rows a prompt takes, so at least 12 lines stay to write on. */
export const PROMPT_MAX_ROWS = 14;
/** A prompt that also prints its stimuli may take more, so at least 7 lines stay to write on. */
export const PROMPT_MAX_ROWS_WITH_STIMULUS = 20;

/** Left edge of each answer column's question-number label. */
export const COLUMN_X_MM: readonly number[] = [24, 116];
/** Width of the question-number label before the first bubble. */
export const NUMBER_WIDTH_MM = 12;
export const BUBBLE_PITCH_MM = 8;
export const BUBBLE_DIAMETER_MM = 5;

/** Choice-count bounds a sheet can be printed with (plan Q14). */
export const MIN_CHOICE_COUNT = 2;
export const MAX_CHOICE_COUNT = 5;

/** Most bubbles one matching, ordering or choose all row prints, over two lines. */
export const MAX_ROW_CHOICES = 20;

/** Bubbles on one line of a two-column or across row; more wrap onto a second line. */
export const ROW_LINE_CHOICES = 10;

/** Question-text sheets: pitch of the lines of an across row. */
export const ACROSS_LINE_MM = 6.5;

/** Choice letters, indexed by choice number. */
export const CHOICE_LETTERS: readonly string[] = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
  'K',
  'L',
  'M',
  'N',
  'O',
  'P',
  'Q',
  'R',
  'S',
  'T',
];

/** One-column (stimulus) sheets: bubbles per line before a wide row wraps, clear of the stimulus. */
export const ONE_COLUMN_ROW_CHOICES = 6;

/** Question-text sheets: width of the term printed before a row of bubbles that runs across. */
export const ACROSS_TERM_W_MM = 50;

/** A fill in the blank's short row label ("Blank a"), so its bubbles sit close to it. */
export const BLANK_TERM_W_MM = 28;

/** Grey the choice letter prints at; the reader's Otsu cut drops it before sampling. */
export const BUBBLE_LETTER_GREY = 0xd0;

/** Safety floor, from rendered-scan measurement (PR #3199). Unit tests pin the margin, not this boundary. */
export const MIN_BUBBLE_LETTER_GREY = 0xc8;

/** Letter point size. Free to tune: binarisation drops the glyph whatever its size. */
export const BUBBLE_LETTER_SIZE_PT = 8;

/** Where cell `index` of the marker grid sits, filled row-major. */
export function markerCellRectMm(index: number): RectMm {
  if (index < 0 || index >= MARKER_CELL_COUNT) {
    throw new RangeError(`marker cell ${index} out of range`);
  }
  const row = Math.floor(index / MARKER_GRID_COLS);
  const col = index % MARKER_GRID_COLS;
  return {
    x: MARKER_ORIGIN_MM.x + col * MARKER_CELL_PITCH_MM,
    y: MARKER_ORIGIN_MM.y + row * MARKER_CELL_PITCH_MM,
    w: MARKER_CELL_SIZE_MM,
    h: MARKER_CELL_SIZE_MM,
  };
}

/** Column/row a page-local question index occupies; columns fill top to bottom. */
export function questionSlotOnPage(
  indexOnPage: number,
  columns: PaperGrid = DEFAULT_COLUMNS_PER_PAGE
): {
  column: number;
  row: number;
} {
  if (indexOnPage < 0 || indexOnPage >= questionsPerPage(columns)) {
    throw new RangeError(`question slot ${indexOnPage} out of range`);
  }
  const rows = rowsPerColumn(columns);
  return {
    column: Math.floor(indexOnPage / rows),
    row: indexOnPage % rows,
  };
}

/** Top-left of an MC row: its number label's left edge at the row top. Bubbles hang off it. */
export function mcRowOriginMm(
  indexOnPage: number,
  columns: PaperGrid = DEFAULT_COLUMNS_PER_PAGE
): PointMm {
  const { column, row } = questionSlotOnPage(indexOnPage, columns);
  return {
    x: COLUMN_X_MM[columns === 'questions' ? 0 : column],
    y: rowTopMm(row, columns),
  };
}

/** Bubble rect for a row whose origin is known; page maps (layoutVersion 2) store the origin. */
export function bubbleRectAtOriginMm(
  origin: PointMm,
  choiceIndex: number,
  columns: PaperGrid,
  across = false,
  wrap?: number
): RectMm {
  if (choiceIndex < 0 || choiceIndex >= MAX_ROW_CHOICES) {
    throw new RangeError(`choice ${choiceIndex} out of range`);
  }
  if (columns === 'questions' && across) {
    const line = wrap ? Math.floor(choiceIndex / wrap) : 0;
    const at = wrap ? choiceIndex % wrap : choiceIndex;
    return {
      x: origin.x + ACROSS_TERM_W_MM + at * BUBBLE_PITCH_MM,
      y: origin.y + line * ACROSS_LINE_MM,
      w: BUBBLE_DIAMETER_MM,
      h: BUBBLE_DIAMETER_MM,
    };
  }
  if (columns === 'questions') {
    return {
      x: QUESTION_CHOICE_X_MM,
      y:
        origin.y +
        QUESTION_CHOICE_TOP_MM +
        choiceIndex * QUESTION_CHOICE_LINE_MM,
      w: BUBBLE_DIAMETER_MM,
      h: BUBBLE_DIAMETER_MM,
    };
  }
  const line = wrap ? Math.floor(choiceIndex / wrap) : 0;
  const at = wrap ? choiceIndex % wrap : choiceIndex;
  return {
    x: origin.x + NUMBER_WIDTH_MM + at * BUBBLE_PITCH_MM,
    y: origin.y + line * ROW_PITCH_MM,
    w: BUBBLE_DIAMETER_MM,
    h: BUBBLE_DIAMETER_MM,
  };
}

/** Row rect for a row whose origin is known; see `questionRowRectMm`. */
export function rowRectAtOriginMm(
  origin: PointMm,
  choiceCount: number,
  columns: PaperGrid,
  across = false,
  wrap?: number
): RectMm {
  const choices = Math.min(
    Math.max(choiceCount, MIN_CHOICE_COUNT),
    MAX_ROW_CHOICES
  );
  if (columns === 'questions' && across) {
    const perLine = wrap ? Math.min(wrap, choices) : choices;
    const lastOnLine = bubbleRectAtOriginMm(origin, perLine - 1, columns, true);
    const last = bubbleRectAtOriginMm(origin, choices - 1, columns, true, wrap);
    return {
      x: origin.x,
      y: origin.y,
      w: lastOnLine.x + lastOnLine.w - origin.x,
      h: last.y + last.h - origin.y,
    };
  }
  if (columns === 'questions') {
    // The choices block, text included, so review shows what each bubble meant.
    const first = bubbleRectAtOriginMm(origin, 0, columns);
    const last = bubbleRectAtOriginMm(origin, choices - 1, columns);
    return {
      x: COLUMN_X_MM[0],
      y: first.y,
      w: QUESTION_STEM_X_MM + QUESTION_STEM_W_MM - COLUMN_X_MM[0],
      h: last.y + last.h - first.y,
    };
  }
  const perLine = wrap ? Math.min(wrap, choices) : choices;
  const lines = Math.ceil(choices / perLine);
  return {
    x: origin.x,
    y: origin.y,
    w: NUMBER_WIDTH_MM + (perLine - 1) * BUBBLE_PITCH_MM + BUBBLE_DIAMETER_MM,
    h: (lines - 1) * ROW_PITCH_MM + BUBBLE_DIAMETER_MM,
  };
}

/** Bounding box of one answer bubble, for both drawing and pixel sampling. */
export function bubbleRectMm(
  indexOnPage: number,
  choiceIndex: number,
  columns: PaperGrid = DEFAULT_COLUMNS_PER_PAGE
): RectMm {
  if (choiceIndex < 0 || choiceIndex >= MAX_CHOICE_COUNT) {
    throw new RangeError(`choice ${choiceIndex} out of range`);
  }
  return bubbleRectAtOriginMm(
    mcRowOriginMm(indexOnPage, columns),
    choiceIndex,
    columns
  );
}

/** Rect enclosing a whole answer row, so review can crop exactly what was read. */
export function questionRowRectMm(
  indexOnPage: number,
  choiceCount: number,
  columns: PaperGrid = DEFAULT_COLUMNS_PER_PAGE
): RectMm {
  return rowRectAtOriginMm(
    mcRowOriginMm(indexOnPage, columns),
    choiceCount,
    columns
  );
}

/** Pages needed for `questionCount` questions; always at least one. */
export function pageCountForQuestions(
  questionCount: number,
  columns: PaperGrid = DEFAULT_COLUMNS_PER_PAGE
): number {
  return Math.max(1, Math.ceil(questionCount / questionsPerPage(columns)));
}

/** Top of row `row` on the page. */
export function rowTopMm(row: number, columns: PaperGrid): number {
  return columns === 'questions'
    ? QUESTION_GRID_TOP_MM + row * QUESTION_ROW_PITCH_MM
    : GRID_TOP_MM + row * ROW_PITCH_MM;
}

/** Box a question's stem prints in on the question-text layout. */
export function questionStemRectMm(indexOnPage: number): RectMm {
  const { row } = questionSlotOnPage(indexOnPage, 'questions');
  return {
    x: QUESTION_STEM_X_MM,
    y: rowTopMm(row, 'questions'),
    w: QUESTION_STEM_W_MM,
    h: QUESTION_STEM_H_MM,
  };
}

/** Box a choice's text prints in, just right of its bubble. */
export function questionChoiceTextRectMm(
  indexOnPage: number,
  choiceIndex: number
): RectMm {
  const b = bubbleRectMm(indexOnPage, choiceIndex, 'questions');
  const x = b.x + b.w + QUESTION_CHOICE_TEXT_GAP_MM;
  return {
    x,
    y: b.y,
    w: QUESTION_STEM_X_MM + QUESTION_STEM_W_MM - x,
    h: b.h,
  };
}
