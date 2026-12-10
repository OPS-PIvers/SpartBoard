/**
 * Server mirror of `utils/paperSheetPlan.ts` (plan §5.4).
 *
 * `functions/` has `rootDir: "src"`, so the client util cannot be imported —
 * this is a deliberate duplicate. `tests/utils/paperBatchPlanParity.test.ts`
 * imports both and asserts they agree; a silent divergence would mis-seat a
 * whole stack of paper, so edit the two together or that test fails.
 */

import type {
  PaperBoxPages,
  PaperBoxSize,
  PaperBoxStyle,
  PaperGrid,
  PaperPageItem,
  PaperPageMap,
  PaperRowGroup,
} from './paperWrittenTypes';
import { lastFirstOrUnnamed } from './studentName.gen';
import {
  paperRubricOf,
  planRubricPages,
  type PaperRubric,
  type RubricPageInput,
} from './paperRubricPlan';
import { inEditorOrder, keepsOptionOrder } from './quizChoiceOrder';

/** Mirrors `PaperColumns` in `types.ts`. */
export type PaperColumns = 1 | 2;

/** Mirrors `ROWS_PER_COLUMN` in `utils/paperSheetLayout.ts`. */
const ROWS_PER_COLUMN = 25;
/** Mirrors `DEFAULT_COLUMNS_PER_PAGE`; a batch without the field is two-column. */
const DEFAULT_COLUMNS_PER_PAGE: PaperColumns = 2;

export const MIN_CHOICE_COUNT = 2;
export const MAX_CHOICE_COUNT = 5;
/** Mirrors `MAX_SEAT` in `utils/paperSheetMarker.ts` — 10 seat bits. */
export const MAX_SEAT = 1023;

export interface PaperQuestion {
  id: string;
  type: string;
  text?: string;
  correctAnswer: string;
  incorrectAnswers?: string[];
  /** Mirrors `QuizQuestion.optionOrder`: editor order over `[correctAnswer, ...incorrectAnswers]`. */
  optionOrder?: number[];
  /** Mirrors `QuizQuestion.paperOwnTest`: letters follow `optionOrder`, never shuffled. */
  paperOwnTest?: boolean;
  /** Mirrors `QuizQuestion.keepOptionOrder`: MC/MA letters follow the editor order. */
  keepOptionOrder?: boolean;
  /** Any truthy value marks a recording question, which never prints. */
  recording?: unknown;
  /** Mirrors `QuizQuestion.answerImages`; only the test paper reads it. */
  answerImages?: { text: string; url: string }[];
  /** Mirrors `QuizQuestion.imageOnlyAnswers`; only the test paper reads it. */
  imageOnlyAnswers?: { text: string; alt?: string }[];
  maxWords?: number;
  /** Mirrors `QuizQuestion.points`; sizes a score row. */
  points?: number;
  /** Mirrors `QuizQuestion.rubricSnapshot`, read tolerantly; prints a rubric page. */
  rubricSnapshot?: unknown;
  paperBoxSize?: PaperBoxSize;
  paperBoxStyle?: PaperBoxStyle;
  /** Mirrors `QuizQuestion.matchingDistractors`: extra lettered answers. */
  matchingDistractors?: string[];
  /** Mirrors `QuizQuestion.paperBoxImage`; only its presence matters here. */
  paperBoxImage?: {
    id?: string;
    source?: string;
    driveFileId?: string;
    url?: string;
  };
}

export interface PaperSeatAssignment {
  rosterId: string;
  studentId: string;
}

export interface PaperBatchStudent {
  id: string;
  firstName: string;
  lastName: string;
}

export interface PaperBatchRoster {
  id: string;
  name: string;
}

export interface PaperBatchSelection {
  roster: PaperBatchRoster;
  students: PaperBatchStudent[];
}

export interface PaperSheetPlan {
  seat: number;
  student: PaperSeatAssignment | null;
  displayName: string;
  className: string;
  isKeySheet: boolean;
}

export interface PaperBatchDoc {
  id: string;
  quizId: string;
  rosterIds: string[];
  questionCount: number;
  choiceCount: number;
  seats: Record<number, PaperSeatAssignment>;
  spareSeats: number[];
  keySheetSeat?: number;
  choiceOrder?: Record<string, string[]>;
  pagesPerSheet: number;
  columnsPerPage?: PaperColumns;
  /** Response sheet only: no question text, stimuli or test paper. */
  answersOnly?: true;
  /** Mirrors `PaperBatch.editorLetters`. */
  editorLetters?: true;
  layoutVersion?: 2;
  /** Mirrors `PaperBatch.scoreBubbles`. */
  scoreBubbles?: true;
  /** Mirrors `PaperBatch.rubricPages`. */
  rubricPages?: true;
  pageMaps?: PaperPageMap[];
  createdAt: number;
}

export interface PaperBatchInput {
  batchId: string;
  quizId: string;
  selections: PaperBatchSelection[];
  questionCount: number;
  choiceCount: number;
  spareCount: number;
  includeKeySheet: boolean;
  questions?: readonly PaperQuestion[];
  columnsPerPage?: PaperColumns;
  answersOnly?: true;
  /** From `planPaperPages`; stamps the batch layoutVersion 2 so every reader uses the maps. */
  pageMaps?: PaperPageMap[];
  createdAt: number;
}

export interface PaperBatchPlan {
  batch: PaperBatchDoc;
  sheets: PaperSheetPlan[];
}

export interface PaperQuestionPlan {
  row: number;
  questionId: string;
  choiceCount: number;
}

export interface PaperWrittenPlan {
  questionId: string;
  label: string;
  size: PaperBoxSize;
}

/** One thing the sheet prints, in test order. Mirrors `PaperSheetEntry`. */
export type PaperSheetEntry =
  | {
      kind: 'mc';
      questionId: string;
      label: string;
      /** Matching, ordering or choose all: its rows and bubbles. */
      group?: PaperRowGroup;
      parts?: number;
      choices?: number;
    }
  | {
      kind: 'written';
      questionId: string;
      label: string;
      size: PaperBoxSize;
      style?: PaperBoxStyle;
      /** Fill in the blank: one line per blank. */
      blanks?: number;
      /** Score bubbles: the question's points; absent prints no row. */
      points?: number;
    };

export interface PaperQuizAnalysis {
  rows: PaperQuestionPlan[];
  sheetChoiceCount: number;
  shortRows: number[];
  written: PaperWrittenPlan[];
  /** Labels of written questions inside a choose-N section; printing is refused while any remain. */
  writtenRefusals: string[];
  entries: PaperSheetEntry[];
  /** Matching, ordering and choose all questions that print; only with `groups`. */
  groups: PaperGroupPlan[];
  /** Mirrors `PaperQuizAnalysis.rubrics`; only with `rubricPages`. */
  rubrics: { questionId: string; label: string; rubric: PaperRubric }[];
}

/** Mirrors `PaperGroupPlan` in `utils/paperSheetPlan.ts`. */
export interface PaperGroupPlan {
  questionId: string;
  label: string;
  group: PaperRowGroup;
  parts: number;
  choices: number;
}

export interface AnalyzePaperQuizOptions {
  /** Print free-response questions as handwritten boxes. */
  written?: boolean;
  /** With `written`: fill in the blank prints a write-in line per blank. */
  fib?: boolean;
  /** The quiz's raw `sections` and `order`, read tolerantly for choose-N sections. */
  sections?: unknown;
  order?: unknown;
  /** Print matching, ordering and choose all as bubble rows; the caller's client must draw them. */
  groups?: boolean;
  /** With `written`: free-response boxes print score bubbles. */
  scoreBubbles?: boolean;
  /** With `written`: a rubric-graded box gets a rubric page instead of score bubbles. */
  rubricPages?: boolean;
}

/** Mirrors `MAX_ROW_CHOICES` in `utils/paperSheetLayout.ts`. */
const MAX_ROW_CHOICES = 20;

const GROUP_OF: Readonly<Record<string, PaperRowGroup>> = {
  MA: 'all',
  Matching: 'match',
  Ordering: 'order',
};

/** Mirrors `matchingPairs` in `utils/paperSheetPlan.ts`. */
export function matchingPairs(correctAnswer: string): [string, string][] {
  return (correctAnswer ?? '')
    .split('|')
    .filter((p) => p.trim().length > 0)
    .map((p) => {
      const sep = p.indexOf(':');
      return sep < 0 ? [p, ''] : [p.slice(0, sep), p.slice(sep + 1)];
    });
}

/** Mirrors `paperGroupOptions` in `utils/paperSheetPlan.ts`. */
function paperGroupOptions(question: PaperQuestion): string[] {
  const unique = (list: string[]) => [
    ...new Set(list.filter((t) => t.trim().length > 0)),
  ];
  if (question.type === 'MA') {
    // Mirrors `multiAnswerOptions`: right options, then the wrong ones.
    return unique([
      ...(question.correctAnswer ?? '')
        .split('|')
        .filter((t) => t.trim().length > 0),
      ...(question.incorrectAnswers ?? []).filter(
        (t) => t && t.trim().length > 0
      ),
    ]);
  }
  if (question.type === 'Ordering') {
    return unique((question.correctAnswer ?? '').split('|'));
  }
  return unique([
    ...matchingPairs(question.correctAnswer).map(([, right]) => right),
    ...(question.matchingDistractors ?? []),
  ]);
}

/** Mirrors `paperGroupShape` in `utils/paperSheetPlan.ts`. */
function paperGroupShape(
  question: PaperQuestion
): { group: PaperRowGroup; parts: number; choices: number } | null {
  const group = GROUP_OF[question.type];
  if (!group) return null;
  const options = paperGroupOptions(question);
  if (options.length < 2) return null;
  if (group === 'all') return { group, parts: 1, choices: options.length };
  if (group === 'order') {
    return { group, parts: options.length, choices: options.length };
  }
  const terms = matchingPairs(question.correctAnswer).length;
  return terms > 0 ? { group, parts: terms, choices: options.length } : null;
}

const questionsPerPage = (
  columns: PaperColumns = DEFAULT_COLUMNS_PER_PAGE
): number => ROWS_PER_COLUMN * columns;

const pageCountForQuestions = (
  questionCount: number,
  columns: PaperColumns = DEFAULT_COLUMNS_PER_PAGE
): number => Math.max(1, Math.ceil(questionCount / questionsPerPage(columns)));

const clampChoices = (n: number): number =>
  Math.min(Math.max(n, MIN_CHOICE_COUNT), MAX_CHOICE_COUNT);

/** Small deterministic PRNG so an option set always shuffles the same way. */
function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isTrueFalse = (choices: readonly string[]): boolean =>
  choices.length === 2 &&
  choices
    .map((c) => c.trim().toLowerCase())
    .sort()
    .join('|') === 'false|true';

/** Mirrors `CHOICE_LETTERS` in `utils/paperSheetLayout.ts`. */
const PLACEHOLDER_LETTERS = ['A', 'B', 'C', 'D', 'E'];

/** True when the options are only the bare letters a paper stub writes, in any order. */
export const isPlaceholderLetterChoices = (
  choices: readonly string[]
): boolean =>
  choices.length > 0 &&
  choices
    .map((c) => c.trim())
    .sort()
    .join('|') === PLACEHOLDER_LETTERS.slice(0, choices.length).join('|');

/** The lettered order a question's options print in; seeded by the option set alone, like the client's. */
export function paperChoiceOrder(
  question: Pick<
    PaperQuestion,
    | 'correctAnswer'
    | 'incorrectAnswers'
    | 'optionOrder'
    | 'paperOwnTest'
    | 'keepOptionOrder'
  >
): string[] {
  // A blank option prints nothing to letter, and a staff copy's save check drops it too.
  const choices = [question.correctAnswer, ...(question.incorrectAnswers ?? [])]
    .filter((c) => c.trim().length > 0)
    .slice(0, MAX_CHOICE_COUNT);
  // Shuffled letters would print "A. C" and bubble A would mean option C.
  if (isPlaceholderLetterChoices(choices)) {
    return [...choices].sort((a, b) => a.trim().localeCompare(b.trim()));
  }
  // Mirrors `rowsFromQuestion` (utils/quizChoiceRows.ts) for single-answer questions.
  if (question.paperOwnTest) {
    const rows = [
      ...(question.correctAnswer.trim() ? [question.correctAnswer] : []),
      ...(question.incorrectAnswers ?? []),
    ];
    const order = question.optionOrder;
    const isPermutation =
      !!order &&
      order.length === rows.length &&
      new Set(order).size === rows.length &&
      order.every((i) => Number.isInteger(i) && i >= 0 && i < rows.length);
    return (isPermutation ? order.map((i) => rows[i]) : rows).slice(
      0,
      MAX_CHOICE_COUNT
    );
  }
  if (question.keepOptionOrder === true)
    return inEditorOrder({ ...question, type: 'MC' }, choices);
  if (isTrueFalse(choices)) {
    return [...choices].sort((a) =>
      a.trim().toLowerCase() === 'true' ? -1 : 1
    );
  }
  choices.sort();
  const rand = seededRandom(choices.join('\u0001'));
  for (let i = choices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [choices[i], choices[j]] = [choices[j], choices[i]];
  }
  return choices;
}

/** Mirrors `paperGroupOrder` in `utils/paperSheetPlan.ts`; ordering never prints already in order. */
export function paperGroupOrder(question: PaperQuestion): string[] {
  const options = paperGroupOptions(question);
  if (keepsOptionOrder(question)) return inEditorOrder(question, options);
  const sorted = [...options].sort();
  const rand = seededRandom(`${question.type}\u0001${sorted.join('\u0001')}`);
  const shuffle = (): string[] => {
    const out = [...sorted];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  let order = shuffle();
  if (question.type === 'Ordering') {
    for (
      let tries = 0;
      tries < 8 && order.join('|') === options.join('|');
      tries += 1
    )
      order = shuffle();
    if (order.join('|') === options.join('|')) order = [...options].reverse();
  }
  return order;
}

const questionChoiceCount = (question: PaperQuestion): number =>
  clampChoices(1 + (question.incorrectAnswers?.length ?? 0));

/** Mirrors `PAPER_BOX_LINES` / `PAPER_FULL_PAGE_LINES` in `utils/paperWritten.ts`. */
const PAPER_BOX_LINES: Record<
  Exclude<PaperBoxSize, 'full' | PaperBoxPages | number>,
  number
> = {
  S: 3,
  M: 8,
  L: 12,
};
const PAPER_FULL_PAGE_LINES = 24;
const PAPER_WORDS_PER_LINE = 10;

const BOX_PAGES: Readonly<Record<PaperBoxPages, number>> = {
  'pages-2': 2,
  'pages-3': 3,
  'pages-4': 4,
};

const isBoxPages = (value: unknown): value is PaperBoxPages =>
  typeof value === 'string' && value in BOX_PAGES;

const paperBoxLines = (size: PaperBoxSize): number => {
  if (typeof size === 'number') return size;
  if (size === 'full' || isBoxPages(size)) return PAPER_FULL_PAGE_LINES;
  return PAPER_BOX_LINES[size];
};

/** Mirrors `paperBoxPages` in `utils/paperWritten.ts`. */
const paperBoxPages = (size: PaperBoxSize): number => {
  if (isBoxPages(size)) return BOX_PAGES[size];
  return paperBoxLines(size) >= PAPER_FULL_PAGE_LINES ? 1 : 0;
};

/** Mirrors `isPaperBoxSize`; a number is a custom line count up to a page. */
export const isPaperBoxSize = (value: unknown): value is PaperBoxSize =>
  typeof value === 'number'
    ? Number.isInteger(value) && value >= 1 && value <= PAPER_FULL_PAGE_LINES
    : value === 'S' ||
      value === 'M' ||
      value === 'L' ||
      value === 'full' ||
      isBoxPages(value);

/** Mirrors `isPaperBoxStyle` in `utils/paperWritten.ts`. */
export const isPaperBoxStyle = (value: unknown): value is PaperBoxStyle =>
  value === 'lines' ||
  value === 'blank' ||
  value === 'graph' ||
  value === 'coordinate' ||
  value === 'image';

/** Mirrors `paperBoxStyleOf`: an image box with no printable image is lines. */
export function paperBoxStyleOf(question: PaperQuestion): PaperBoxStyle {
  if (!isPaperBoxStyle(question.paperBoxStyle)) return 'lines';
  if (question.paperBoxStyle !== 'image') return question.paperBoxStyle;
  const img = question.paperBoxImage;
  return img &&
    img.source === 'image' &&
    !!img.id &&
    (!!img.driveFileId || !!img.url)
    ? 'image'
    : 'lines';
}

/** Mirrors `defaultPaperBoxSize` in `utils/paperWritten.ts`. */
export function defaultPaperBoxSize(maxWords?: number): PaperBoxSize {
  if (!maxWords || !Number.isFinite(maxWords) || maxWords <= 0) return 'M';
  const lines = Math.ceil(maxWords / PAPER_WORDS_PER_LINE);
  if (lines <= PAPER_BOX_LINES.S) return 'S';
  if (lines <= PAPER_BOX_LINES.M) return 'M';
  if (lines <= PAPER_BOX_LINES.L) return 'L';
  return 'full';
}

/**
 * The rows a sheet can carry, and with `written` the handwritten boxes.
 * Non-MC questions and bank slots are dropped, exactly as the client analysis
 * drops them — the exclusion labels it also builds are a UI concern and are
 * not mirrored here.
 */
export function analyzePaperQuiz(
  questions: readonly PaperQuestion[],
  options: AnalyzePaperQuizOptions = {}
): PaperQuizAnalysis {
  const rows: PaperQuestionPlan[] = [];
  const written: PaperWrittenPlan[] = [];
  const writtenRefusals: string[] = [];
  const entries: PaperSheetEntry[] = [];
  const groups: PaperGroupPlan[] = [];
  const rubrics: PaperQuizAnalysis['rubrics'] = [];
  questions.forEach((question, index) => {
    const label = String(index + 1);
    if (options.written && question.type === 'free-response') {
      if (question.recording) return;
      const size = isPaperBoxSize(question.paperBoxSize)
        ? question.paperBoxSize
        : defaultPaperBoxSize(question.maxWords);
      const style = paperBoxStyleOf(question);
      written.push({ questionId: question.id, label, size });
      const rubric = options.rubricPages
        ? paperRubricOf(question.rubricSnapshot)
        : null;
      if (rubric) rubrics.push({ questionId: question.id, label, rubric });
      entries.push({
        kind: 'written',
        questionId: question.id,
        label,
        size,
        ...(style !== 'lines' ? { style } : {}),
        ...(options.scoreBubbles && !rubric
          ? { points: question.points ?? 1 }
          : {}),
      });
      return;
    }
    if (options.written && options.fib && question.type === 'FIB') {
      // Mirrors `fibBlankCount`: blanks are joined by U+001F.
      const blanks = (question.correctAnswer ?? '').split('\u001F').length;
      written.push({ questionId: question.id, label, size: blanks });
      entries.push({
        kind: 'written',
        questionId: question.id,
        label,
        size: blanks,
        blanks,
      });
      return;
    }
    if (options.groups && GROUP_OF[question.type]) {
      const shape = paperGroupShape(question);
      if (!shape || shape.choices > MAX_ROW_CHOICES) return;
      groups.push({ questionId: question.id, label, ...shape });
      entries.push({ kind: 'mc', questionId: question.id, label, ...shape });
      return;
    }
    if (question.type !== 'MC') return;
    rows.push({
      row: rows.length + 1,
      questionId: question.id,
      choiceCount: questionChoiceCount(question),
    });
    entries.push({ kind: 'mc', questionId: question.id, label });
  });
  const sheetChoiceCount = rows.length
    ? Math.max(...rows.map((r) => r.choiceCount))
    : MIN_CHOICE_COUNT;
  return {
    rows,
    sheetChoiceCount,
    shortRows: rows
      .filter((r) => r.choiceCount < sheetChoiceCount)
      .map((r) => r.row),
    written,
    writtenRefusals,
    entries,
    groups,
    rubrics,
  };
}

// ---------------------------------------------------------------------------
// Page maps (layoutVersion 2) — mirror of `utils/paperPageMap.ts`
// ---------------------------------------------------------------------------

/** Mirrors `utils/paperSheetLayout.ts`; the parity test fails if any drifts. */
const PAGE_HEIGHT_MM = 279.4;
const PAGE_WIDTH_MM = 215.9;
const CORNER_WINDOW_H_MM = PAGE_HEIGHT_MM * 0.16;
const CORNER_WINDOW_W_MM = PAGE_WIDTH_MM * 0.16;
const NUMBER_WIDTH_MM = 12;
const BUBBLE_PITCH_MM = 8;
const ONE_COLUMN_ROW_CHOICES = 6;
const ROW_LINE_CHOICES = 10;
const GRID_TOP_MM = 58;
const ROW_PITCH_MM = 8;
const COLUMN_X_MM: readonly number[] = [24, 116];
const QUESTION_GRID_TOP_MM = 54;
const QUESTION_ROW_PITCH_MM = 42;
const QUESTION_STEM_X_MM = 36;
const QUESTION_STEM_W_MM = 144;
const QUESTION_STEM_H_MM = 10.8;
const QUESTION_CHOICE_TOP_MM = 12;
const QUESTION_CHOICE_LINE_MM = 6;
const QUESTION_STEM_LINE_MM = 3.6;
const QUESTION_STEM_MAX_LINES = 3;
const QUESTION_ROW_GAP_MM = 5;
const QUESTION_GRID_BOTTOM_MM = 263;
const BUBBLE_DIAMETER_MM = 5;
const WRITTEN_LINE_PITCH_MM = ROW_PITCH_MM;
const WRITTEN_HEADER_ROWS_WITH_STEM = 2;
const WRITTEN_HEADER_ROWS_NUMBER_ONLY = 1;
const WRITTEN_BLOCK_GAP_MM = 3;
const WRITTEN_BOX_X_MM = 35;
const WRITTEN_BOX_W_MM = 146;
const OWN_PAGE_TOP_MM = 48;
const WRITTEN_BOX_BOTTOM_MM = 263;
const WRITTEN_HEADER_X_MM = 24;
const WRITTEN_ONE_COLUMN_X_MM = 24;
const WRITTEN_ONE_COLUMN_W_MM = 58;
/** Mirrors `MAX_SHEET_PAGE` in `utils/paperSheetMarker.ts`: 6 page bits, the last kept for resource pages. */
export const MAX_PAGE = 62;

export interface PlanPaperPagesInput {
  entries: readonly PaperSheetEntry[];
  grid: PaperGrid;
  stems: boolean;
  choiceCount?: number;
  stemLines?: Readonly<Record<string, number>>;
  /** Mirrors `PlanPaperPagesInput.rubrics`. */
  rubrics?: readonly RubricPageInput[];
}

export type PlanPaperPagesResult =
  | { ok: true; pageMaps: PaperPageMap[] }
  | { ok: false; reason: 'too-many-pages'; pageCount: number };

type WrittenItem = Extract<PaperPageItem, { kind: 'written' }>;
type McItem = Extract<PaperPageItem, { kind: 'mc' }>;
type WrittenEntry = Extract<PaperSheetEntry, { kind: 'written' }>;
type McEntry = Extract<PaperSheetEntry, { kind: 'mc' }>;

const ONE_COLUMN_BOX_BOTTOM_MM = PAGE_HEIGHT_MM - CORNER_WINDOW_H_MM;

const headerRows = (stems: boolean): number =>
  stems ? WRITTEN_HEADER_ROWS_WITH_STEM : WRITTEN_HEADER_ROWS_NUMBER_ONLY;

/** Mirrors `styleOf` in `utils/paperPageMap.ts`: lines stays absent. */
const styleOf = (
  entry: WrittenEntry
): { style?: PaperBoxStyle; blanks?: number } => ({
  ...(entry.style && entry.style !== 'lines' ? { style: entry.style } : {}),
  ...(entry.blanks ? { blanks: entry.blanks } : {}),
});

function writtenBlock(
  entry: WrittenEntry,
  top: number,
  lines: number,
  stems: boolean,
  box: { x: number; w: number }
): WrittenItem {
  const headerH = headerRows(stems) * ROW_PITCH_MM - WRITTEN_BLOCK_GAP_MM;
  return {
    kind: 'written',
    questionId: entry.questionId,
    label: entry.label,
    headerMm: {
      x: WRITTEN_HEADER_X_MM,
      y: top,
      w: box.x + box.w - WRITTEN_HEADER_X_MM,
      h: headerH,
    },
    boxMm: {
      x: box.x,
      y: top + headerH,
      w: box.w,
      h: lines * WRITTEN_LINE_PITCH_MM,
    },
    lines,
    ...styleOf(entry),
  };
}

/** Mirrors the constants in `utils/paperScoreRow.ts`. */
const SCORE_PITCH_MM = 6.5;
const SCORE_LABEL_W_MM = 19;
const SCORE_DIVIDER_MM = 0.8;
const SCORE_GAP_ABOVE_MM = 3;
const SCORE_LINE_GAP_MM = 1.5;
const MAX_SCORE_ROW_POINTS = 99;

/** Mirrors `scoreRowLayout` in `utils/paperScoreRow.ts`. */
function scoreRowLayout(
  points: number,
  widthMm: number
): {
  tens: number;
  ones: number;
  wrap?: number;
  heightMm: number;
  spanMm: number;
} | null {
  if (!Number.isFinite(points) || points <= 0 || points > MAX_SCORE_ROW_POINTS)
    return null;
  const tens = Math.floor(points / 10);
  const ones = Math.min(10, Math.floor(points) + 1);
  const count = tens + ones + 1;
  const width =
    SCORE_LABEL_W_MM +
    (count - 1) * SCORE_PITCH_MM +
    BUBBLE_DIAMETER_MM +
    ((tens > 0 ? 1 : 0) + 1) * SCORE_DIVIDER_MM;
  const wrap =
    width > widthMm
      ? Math.max(
          1,
          Math.floor(
            (widthMm - SCORE_LABEL_W_MM - BUBBLE_DIAMETER_MM) / SCORE_PITCH_MM
          ) + 1
        )
      : undefined;
  const lines = wrap ? Math.ceil(count / wrap) : 1;
  return {
    tens,
    ones,
    ...(wrap ? { wrap } : {}),
    spanMm: wrap
      ? SCORE_LABEL_W_MM +
        (Math.min(wrap, count) - 1) * SCORE_PITCH_MM +
        BUBBLE_DIAMETER_MM
      : width,
    heightMm:
      SCORE_GAP_ABOVE_MM +
      lines * BUBBLE_DIAMETER_MM +
      (lines - 1) * SCORE_LINE_GAP_MM,
  };
}

/** Mirrors `withScoreRow` in `utils/paperPageMap.ts`. */
function withScoreRow(item: WrittenItem, points: number): WrittenItem {
  const layout = scoreRowLayout(points, item.boxMm.w);
  if (!layout) return item;
  const lines = item.lines - Math.ceil(layout.heightMm / WRITTEN_LINE_PITCH_MM);
  if (lines < 1) return item;
  const boxMm = { ...item.boxMm, h: lines * WRITTEN_LINE_PITCH_MM };
  return {
    ...item,
    boxMm,
    lines,
    score: {
      originMm: {
        x: Math.max(boxMm.x, boxMm.x + boxMm.w - layout.spanMm),
        y: boxMm.y + boxMm.h + SCORE_GAP_ABOVE_MM,
      },
      tens: layout.tens,
      ones: layout.ones,
      ...(layout.wrap ? { wrap: layout.wrap } : {}),
      points,
    },
  };
}

/** Mirrors `addScoreRows` in `utils/paperPageMap.ts`. */
function addScoreRows(
  pages: PaperPageItem[][],
  entries: readonly PaperSheetEntry[]
): void {
  const points = new Map(
    entries.flatMap((e): [string, number][] =>
      e.kind === 'written' && e.points ? [[e.questionId, e.points]] : []
    )
  );
  if (points.size === 0) return;
  const last = new Map<string, [number, number]>();
  pages.forEach((items, p) =>
    items.forEach((item, i) => {
      if (item.kind === 'written' && points.has(item.questionId))
        last.set(item.questionId, [p, i]);
    })
  );
  for (const [id, [p, i]] of last) {
    pages[p][i] = withScoreRow(pages[p][i] as WrittenItem, points.get(id) ?? 0);
  }
}

const FULL_WIDTH = { x: WRITTEN_BOX_X_MM, w: WRITTEN_BOX_W_MM };
const ONE_COLUMN = { x: WRITTEN_ONE_COLUMN_X_MM, w: WRITTEN_ONE_COLUMN_W_MM };

/** Mirrors `ownPageLines` in `utils/paperPageMap.ts`. */
const ownPageLines = (rows: number): number =>
  Math.floor(
    (WRITTEN_BOX_BOTTOM_MM -
      OWN_PAGE_TOP_MM -
      (rows * ROW_PITCH_MM - WRITTEN_BLOCK_GAP_MM)) /
      WRITTEN_LINE_PITCH_MM
  );

/** Mirrors `continuationBlocks` in `utils/paperPageMap.ts`. */
function continuationBlocks(entry: WrittenEntry): WrittenItem[] {
  return Array.from({ length: paperBoxPages(entry.size) - 1 }, () => ({
    ...writtenBlock(
      entry,
      OWN_PAGE_TOP_MM,
      ownPageLines(WRITTEN_HEADER_ROWS_NUMBER_ONLY),
      false,
      FULL_WIDTH
    ),
    continued: true as const,
  }));
}

const ownsPage = (size: PaperBoxSize, grid: PaperGrid): boolean =>
  paperBoxLines(size) >= PAPER_FULL_PAGE_LINES ||
  (grid === 1 && paperBoxLines(size) >= PAPER_BOX_LINES.L);

function questionSlotLines(slots: number): number {
  return Math.floor(
    (slots * QUESTION_ROW_PITCH_MM -
      QUESTION_CHOICE_TOP_MM -
      WRITTEN_BLOCK_GAP_MM) /
      WRITTEN_LINE_PITCH_MM
  );
}

function questionSlotsFor(size: PaperBoxSize): number {
  const want = paperBoxLines(size);
  let slots = 1;
  while (questionSlotLines(slots) < want) slots += 1;
  return slots;
}

/** Mirror of `planQuestionTextPages` in `utils/paperPageMap.ts`. */
function planQuestionTextPages(
  input: PlanPaperPagesInput
): PlanPaperPagesResult {
  const { entries, stems } = input;
  const choices = Math.min(
    Math.max(input.choiceCount ?? MAX_CHOICE_COUNT, MIN_CHOICE_COUNT),
    MAX_CHOICE_COUNT
  );
  const pages: PaperPageItem[][] = [[]];
  let sheetRow = 0;
  let y = QUESTION_GRID_TOP_MM;
  const current = (): PaperPageItem[] => pages[pages.length - 1];
  const newPage = (): void => {
    pages.push([]);
    y = QUESTION_GRID_TOP_MM;
  };
  const place = (height: number): number => {
    if (y + height > QUESTION_GRID_BOTTOM_MM && current().length > 0) newPage();
    const top = y;
    y = top + height + QUESTION_ROW_GAP_MM;
    return top;
  };
  const choicesH =
    QUESTION_CHOICE_TOP_MM +
    (choices - 1) * QUESTION_CHOICE_LINE_MM +
    BUBBLE_DIAMETER_MM;

  for (const entry of entries) {
    if (entry.kind === 'mc') {
      const lines = Math.min(
        Math.max(
          Math.ceil(
            input.stemLines?.[entry.questionId] ?? QUESTION_STEM_MAX_LINES
          ),
          1
        ),
        QUESTION_STEM_MAX_LINES
      );
      const unused = QUESTION_STEM_H_MM - lines * QUESTION_STEM_LINE_MM;
      const top = place(choicesH - unused);
      current().push({
        kind: 'mc',
        questionId: entry.questionId,
        sheetRow: sheetRow++,
        label: entry.label,
        originMm: { x: COLUMN_X_MM[0], y: top - unused },
      });
      continue;
    }
    if (ownsPage(entry.size, 'questions')) {
      if (current().length > 0) newPage();
      current().push(
        writtenBlock(
          entry,
          OWN_PAGE_TOP_MM,
          ownPageLines(headerRows(stems)),
          stems,
          FULL_WIDTH
        )
      );
      for (const block of continuationBlocks(entry)) pages.push([block]);
      y = Number.POSITIVE_INFINITY;
      continue;
    }
    const size = entry.size;
    // A typed fill in the blank gets exactly one line per blank.
    const lines = entry.blanks
      ? entry.blanks
      : questionSlotLines(questionSlotsFor(size));
    const top = place(QUESTION_CHOICE_TOP_MM + lines * WRITTEN_LINE_PITCH_MM);
    current().push({
      kind: 'written',
      questionId: entry.questionId,
      label: entry.label,
      headerMm: {
        x: WRITTEN_HEADER_X_MM,
        y: top,
        w: QUESTION_STEM_X_MM + QUESTION_STEM_W_MM - WRITTEN_HEADER_X_MM,
        h: QUESTION_STEM_H_MM,
      },
      boxMm: {
        x: WRITTEN_BOX_X_MM,
        y: top + QUESTION_CHOICE_TOP_MM,
        w: WRITTEN_BOX_W_MM,
        h: lines * WRITTEN_LINE_PITCH_MM,
      },
      lines,
      ...styleOf(entry),
    });
  }

  addScoreRows(pages, entries);
  if (pages.length > MAX_PAGE) {
    return { ok: false, reason: 'too-many-pages', pageCount: pages.length };
  }
  return {
    ok: true,
    pageMaps: pages.map((items, index) => ({
      page: index + 1,
      grid: 'questions' as const,
      items,
    })),
  };
}

/** Mirror of `planPaperPages` in `utils/paperPageMap.ts`; see it for the layout rules. */
export function planPaperPages(
  input: PlanPaperPagesInput
): PlanPaperPagesResult {
  const answers = planAnswerPages(input);
  if (!answers.ok || !input.rubrics?.length) return answers;
  const rubricItems = input.rubrics.flatMap((r) => planRubricPages(r));
  const pageCount = answers.pageMaps.length + rubricItems.length;
  if (pageCount > MAX_PAGE)
    return { ok: false, reason: 'too-many-pages', pageCount };
  return {
    ok: true,
    pageMaps: [
      ...answers.pageMaps,
      ...rubricItems.map((item, i) => ({
        page: answers.pageMaps.length + i + 1,
        grid: input.grid,
        orientation: 'landscape' as const,
        items: [item],
      })),
    ],
  };
}

/** Mirrors `paperRubricInputs`: levels print highest first. */
export function paperRubricInputs(
  analysis: Pick<PaperQuizAnalysis, 'rubrics'>
): RubricPageInput[] {
  return analysis.rubrics.map((r) => ({ ...r, order: 'high-first' }));
}

function planAnswerPages(input: PlanPaperPagesInput): PlanPaperPagesResult {
  if (input.grid === 'questions') return planQuestionTextPages(input);
  const { entries, stems } = input;
  const grid = input.grid;
  const pages: PaperPageItem[][] = [[]];
  let sheetRow = 0;
  let cursor = 0;
  const capacity = ROWS_PER_COLUMN;
  const current = (): PaperPageItem[] => pages[pages.length - 1];
  const newPage = (): void => {
    pages.push([]);
  };
  const mcItem = (entry: McEntry, originMm: McItem['originMm']): McItem => ({
    kind: 'mc',
    questionId: entry.questionId,
    sheetRow: sheetRow++,
    label: entry.label,
    originMm,
  });
  const placeOwnPage = (entry: WrittenEntry): void => {
    if (current().length > 0) newPage();
    const lines =
      paperBoxLines(entry.size) >= PAPER_FULL_PAGE_LINES
        ? ownPageLines(headerRows(stems))
        : paperBoxLines(entry.size);
    current().push(
      writtenBlock(entry, OWN_PAGE_TOP_MM, lines, stems, FULL_WIDTH)
    );
    for (const block of continuationBlocks(entry)) pages.push([block]);
    cursor = Number.POSITIVE_INFINITY;
  };
  const ensureRoom = (units: number): void => {
    if (cursor + units > capacity) {
      if (current().length > 0) newPage();
      cursor = 0;
    }
  };

  // Mirrors `flowGroupedRun` in `utils/paperPageMap.ts`.
  const flowGroupedRun = (
    run: readonly McEntry[],
    boxFollows: boolean
  ): void => {
    ensureRoom(1);
    let top = cursor;
    let column = 0;
    let row = top;
    let deepest = top;
    const nextColumn = (): void => {
      column += 1;
      if (column >= grid) {
        newPage();
        column = 0;
        top = 0;
        deepest = 0;
      }
      row = top;
    };
    const wrapOf = (entry: McEntry): number | undefined =>
      grid === 1 && (entry.choices ?? 0) > ONE_COLUMN_ROW_CHOICES
        ? ONE_COLUMN_ROW_CHOICES
        : (entry.choices ?? 0) > ROW_LINE_CHOICES
          ? ROW_LINE_CHOICES
          : undefined;
    const linesOf = (entry: McEntry): number => {
      const wrap = wrapOf(entry);
      return wrap ? Math.ceil((entry.choices ?? 0) / wrap) : 1;
    };
    const clearAt = (entry: McEntry, at: number, title: boolean): boolean => {
      const choices = Math.min(
        Math.max(entry.choices ?? 2, 2),
        MAX_ROW_CHOICES
      );
      const wrap = wrapOf(entry);
      const perLine = wrap ? Math.min(wrap, choices) : choices;
      const lines = Math.ceil(choices / perLine);
      const x = COLUMN_X_MM[column];
      const y = GRID_TOP_MM + at * ROW_PITCH_MM - (title ? ROW_PITCH_MM : 0);
      const w =
        NUMBER_WIDTH_MM + (perLine - 1) * BUBBLE_PITCH_MM + BUBBLE_DIAMETER_MM;
      const h =
        (lines - 1) * ROW_PITCH_MM +
        BUBBLE_DIAMETER_MM +
        (title ? ROW_PITCH_MM : 0);
      const cw = CORNER_WINDOW_W_MM;
      const ch = CORNER_WINDOW_H_MM;
      return ![
        { x: 0, y: 0 },
        { x: PAGE_WIDTH_MM - cw, y: 0 },
        { x: 0, y: PAGE_HEIGHT_MM - ch },
        { x: PAGE_WIDTH_MM - cw, y: PAGE_HEIGHT_MM - ch },
      ].some((c) => x < c.x + cw && c.x < x + w && y < c.y + ch && c.y < y + h);
    };
    const fitsAt = (entry: McEntry, at: number): boolean => {
      const parts = entry.parts ?? 1;
      const lines = linesOf(entry);
      if (at + 1 + parts * lines > capacity) return false;
      for (let part = 0; part < parts; part += 1) {
        if (!clearAt(entry, at + 1 + part * lines, part === 0)) return false;
      }
      return true;
    };
    for (const entry of run) {
      if (!entry.group) {
        if (row + 1 > capacity && row > top) nextColumn();
        current().push(
          mcItem(entry, {
            x: COLUMN_X_MM[column],
            y: GRID_TOP_MM + row * ROW_PITCH_MM,
          })
        );
        row += 1;
        deepest = Math.max(deepest, row);
        continue;
      }
      if (!fitsAt(entry, row) && row > top) nextColumn();
      if (!fitsAt(entry, row) && row > top) nextColumn();
      const lines = linesOf(entry);
      const wrap = wrapOf(entry);
      row += 1;
      for (let part = 0; part < (entry.parts ?? 1); part += 1) {
        if (row + lines > capacity || !clearAt(entry, row, part === 0)) {
          nextColumn();
          if (part === 0) row += 1;
        }
        current().push({
          ...mcItem(entry, {
            x: COLUMN_X_MM[column],
            y: GRID_TOP_MM + row * ROW_PITCH_MM,
          }),
          group: entry.group,
          ...(entry.group !== 'all' ? { part } : {}),
          ...(entry.choices ? { choices: entry.choices } : {}),
          ...(wrap ? { wrap } : {}),
        });
        row += lines;
      }
      deepest = Math.max(deepest, row);
    }
    cursor = column === 0 ? row : deepest;
    if (boxFollows) cursor = Math.min(cursor + 1, capacity);
  };

  let i = 0;
  while (i < entries.length) {
    const entry = entries[i];

    if (entry.kind === 'written') {
      i += 1;
      if (ownsPage(entry.size, grid)) {
        placeOwnPage(entry);
        continue;
      }
      const size = entry.size;
      const lines = paperBoxLines(size);
      const rows = headerRows(stems) + lines;
      const fits = (at: number): boolean =>
        at + rows <= capacity &&
        (grid !== 1 ||
          GRID_TOP_MM + (at + rows) * ROW_PITCH_MM - WRITTEN_BLOCK_GAP_MM <=
            ONE_COLUMN_BOX_BOTTOM_MM);
      if (!fits(cursor)) {
        if (current().length > 0) newPage();
        cursor = 0;
      }
      current().push(
        writtenBlock(
          entry,
          GRID_TOP_MM + cursor * ROW_PITCH_MM,
          lines,
          stems,
          grid === 1 ? ONE_COLUMN : FULL_WIDTH
        )
      );
      // Mirrors the client: an empty row below the box.
      cursor = Math.min(cursor + rows + 1, capacity);
      continue;
    }

    let end = i;
    while (end < entries.length && entries[end].kind === 'mc') end += 1;
    const run = entries.slice(i, end) as McEntry[];
    const boxFollows = end < entries.length;
    i = end;

    const columns = grid;
    if (run.some((e) => e.group)) {
      flowGroupedRun(run, boxFollows);
      continue;
    }
    let at = 0;
    while (at < run.length) {
      ensureRoom(1);
      const rowsLeft = capacity - cursor;
      const chunk = run.slice(at, at + rowsLeft * columns);
      at += chunk.length;
      const tail = at >= run.length;
      const height =
        tail && boxFollows ? Math.ceil(chunk.length / columns) : rowsLeft;
      chunk.forEach((mc, k) => {
        const column = Math.floor(k / height);
        const row = cursor + (k % height);
        current().push(
          mcItem(mc, {
            x: COLUMN_X_MM[column],
            y: GRID_TOP_MM + row * ROW_PITCH_MM,
          })
        );
      });
      cursor += Math.min(height, chunk.length);
      // Mirrors the client: an empty row before a written question.
      if (!tail) cursor = capacity;
      else if (boxFollows) cursor = Math.min(cursor + 1, capacity);
    }
  }

  addScoreRows(pages, entries);
  if (pages.length > MAX_PAGE) {
    return { ok: false, reason: 'too-many-pages', pageCount: pages.length };
  }
  return {
    ok: true,
    pageMaps: pages.map((items, index) => ({ page: index + 1, grid, items })),
  };
}

const studentLabel = (s: PaperBatchStudent): string => lastFirstOrUnnamed(s);

/** Allocate seats and build the batch record. */
export function planPaperBatch(input: PaperBatchInput): PaperBatchPlan {
  const columnsPerPage = input.columnsPerPage ?? DEFAULT_COLUMNS_PER_PAGE;
  const sheets: PaperSheetPlan[] = [];
  const seats: Record<number, PaperSeatAssignment> = {};
  const spareSeats: number[] = [];
  let nextSeat = 1;

  const takeSeat = (): number => {
    if (nextSeat > MAX_SEAT) {
      throw new RangeError(
        `A print run holds at most ${MAX_SEAT} sheets; split it across batches.`
      );
    }
    const seat = nextSeat;
    nextSeat += 1;
    return seat;
  };

  for (const { roster, students } of input.selections) {
    for (const student of students) {
      const seat = takeSeat();
      seats[seat] = { rosterId: roster.id, studentId: student.id };
      sheets.push({
        seat,
        student: seats[seat],
        displayName: studentLabel(student),
        className: roster.name,
        isKeySheet: false,
      });
    }
  }

  for (let i = 0; i < Math.max(0, input.spareCount); i += 1) {
    const seat = takeSeat();
    spareSeats.push(seat);
    sheets.push({
      seat,
      student: null,
      displayName: 'Name ______________________',
      className: '',
      isKeySheet: false,
    });
  }

  let keySheetSeat: number | undefined;
  if (input.includeKeySheet) {
    keySheetSeat = takeSeat();
    sheets.push({
      seat: keySheetSeat,
      student: null,
      displayName: 'ANSWER KEY',
      className: '',
      isKeySheet: true,
    });
  }

  const choiceOrder: Record<string, string[]> = {};
  for (const q of input.questions ?? []) {
    // No options print on a responses-only sheet, so its letters must match the teacher's own copy.
    const lettered = input.answersOnly ? { ...q, keepOptionOrder: true } : q;
    choiceOrder[q.id] = paperGroupShape(q)
      ? paperGroupOrder(lettered)
      : paperChoiceOrder(lettered);
  }

  const batch: PaperBatchDoc = {
    id: input.batchId,
    quizId: input.quizId,
    rosterIds: [...new Set(input.selections.map((s) => s.roster.id))],
    questionCount: input.questionCount,
    choiceCount: clampChoices(input.choiceCount),
    seats,
    spareSeats,
    ...(keySheetSeat !== undefined ? { keySheetSeat } : {}),
    ...(input.questions?.length ? { choiceOrder } : {}),
    pagesPerSheet: input.pageMaps
      ? input.pageMaps.length
      : pageCountForQuestions(input.questionCount, columnsPerPage),
    ...(input.pageMaps
      ? { layoutVersion: 2 as const, pageMaps: input.pageMaps }
      : {}),
    ...(columnsPerPage === DEFAULT_COLUMNS_PER_PAGE ? {} : { columnsPerPage }),
    ...(input.answersOnly
      ? { answersOnly: true as const, editorLetters: true as const }
      : {}),
    ...(input.pageMaps?.some((m) =>
      m.items.some((item) => item.kind === 'written' && item.score)
    )
      ? { scoreBubbles: true as const }
      : {}),
    ...(input.pageMaps?.some((m) => m.items.some((i) => i.kind === 'rubric'))
      ? { rubricPages: true as const }
      : {}),
    createdAt: input.createdAt,
  };

  return { batch, sheets };
}
