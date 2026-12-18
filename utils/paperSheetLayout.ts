import type { PaperBatch, PaperColumns, PaperGrid } from '@/types';

export type { PaperColumns, PaperGrid };

export const PAGE_WIDTH_MM = 215.9;
export const PAGE_HEIGHT_MM = 279.4;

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
export const MARKER_CELL_COUNT = MARKER_GRID_ROWS * MARKER_GRID_COLS;
export const MARKER_CELL_PITCH_MM = 4;
export const MARKER_CELL_SIZE_MM = 3;
export const MARKER_ORIGIN_MM: PointMm = { x: 140, y: 22 };

export const HEADER_RECT_MM: RectMm = { x: 20, y: 20, w: 115, h: 26 };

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
export const QUESTIONS_PER_PAGE = ROWS_PER_COLUMN * COLUMNS_PER_PAGE;

export const DEFAULT_COLUMNS_PER_PAGE: PaperColumns = COLUMNS_PER_PAGE;

export const QUESTION_GRID_TOP_MM = 54;
export const QUESTION_ROW_PITCH_MM = 42;
export const QUESTION_ROWS_PER_PAGE = 5;
export const QUESTION_STEM_X_MM = 36;
export const QUESTION_STEM_W_MM = 144;
export const QUESTION_STEM_H_MM = 10.8;
export const QUESTION_CHOICE_TOP_MM = 12;
export const QUESTION_CHOICE_LINE_MM = 6;
export const QUESTION_STEM_LINE_MM = 3.6;
export const QUESTION_STEM_MAX_LINES = 3;
export const QUESTION_ROW_GAP_MM = 5;
export const QUESTION_GRID_BOTTOM_MM = 263;
export const QUESTION_CHOICE_X_MM = 36;
export const QUESTION_CHOICE_TEXT_GAP_MM = 2;

export function paperGridOf(
  batch: Pick<PaperBatch, 'columnsPerPage' | 'sheetLayout'>
): PaperGrid {
  return batch.sheetLayout === 'questions'
    ? 'questions'
    : (batch.columnsPerPage ?? DEFAULT_COLUMNS_PER_PAGE);
}

const rowsPerColumn = (grid: PaperGrid): number =>
  grid === 'questions' ? QUESTION_ROWS_PER_PAGE : ROWS_PER_COLUMN;

export function questionsPerPage(
  columns: PaperGrid = DEFAULT_COLUMNS_PER_PAGE
): number {
  return columns === 'questions'
    ? QUESTION_ROWS_PER_PAGE
    : ROWS_PER_COLUMN * columns;
}

export const STIMULUS_RECT_MM: RectMm = { x: 84, y: 52, w: 94, h: 204 };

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

export const WRITTEN_LINE_PITCH_MM = ROW_PITCH_MM;
export const WRITTEN_HEADER_ROWS_WITH_STEM = 2;
export const WRITTEN_HEADER_ROWS_NUMBER_ONLY = 1;
export const WRITTEN_BLOCK_GAP_MM = 3;
export const WRITTEN_BOX_X_MM = 35;
export const WRITTEN_BOX_W_MM = 146;
export const OWN_PAGE_TOP_MM = 48;
export const WRITTEN_BOX_BOTTOM_MM = 263;
export const WRITTEN_HEADER_X_MM = 24;
export const WRITTEN_ONE_COLUMN_X_MM = 24;
export const WRITTEN_ONE_COLUMN_W_MM = 58;

export const PROMPT_BASE_PT = 11;
export const PT_CHAR_MM = 0.19;
export const PT_LINE_MM = 0.48;
export const PROMPT_FIGURE_W_MM = 64;
export const PROMPT_FIGURE_MIN_H_MM = 56;
export const PROMPT_GUTTER_MM = 4;
export const PROMPT_LABEL_MM = 7;
export const PROMPT_MAX_ROWS = 14;
export const PROMPT_MAX_ROWS_WITH_STIMULUS = 20;

export const COLUMN_X_MM: readonly number[] = [24, 116];
export const NUMBER_WIDTH_MM = 12;
export const BUBBLE_PITCH_MM = 8;
export const BUBBLE_DIAMETER_MM = 5;

export const MIN_CHOICE_COUNT = 2;
export const MAX_CHOICE_COUNT = 5;

export const MAX_ROW_CHOICES = 20;

export const ROW_LINE_CHOICES = 10;

export const ACROSS_LINE_MM = 6.5;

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

export const ONE_COLUMN_ROW_CHOICES = 6;

export const ACROSS_TERM_W_MM = 50;

export const BLANK_TERM_W_MM = 18;

export const BUBBLE_LETTER_GREY = 0xd0;

export const MIN_BUBBLE_LETTER_GREY = 0xc8;

export const BUBBLE_LETTER_SIZE_PT = 8;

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

export function pageCountForQuestions(
  questionCount: number,
  columns: PaperGrid = DEFAULT_COLUMNS_PER_PAGE
): number {
  return Math.max(1, Math.ceil(questionCount / questionsPerPage(columns)));
}

export function rowTopMm(row: number, columns: PaperGrid): number {
  return columns === 'questions'
    ? QUESTION_GRID_TOP_MM + row * QUESTION_ROW_PITCH_MM
    : GRID_TOP_MM + row * ROW_PITCH_MM;
}

export function questionStemRectMm(indexOnPage: number): RectMm {
  const { row } = questionSlotOnPage(indexOnPage, 'questions');
  return {
    x: QUESTION_STEM_X_MM,
    y: rowTopMm(row, 'questions'),
    w: QUESTION_STEM_W_MM,
    h: QUESTION_STEM_H_MM,
  };
}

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
