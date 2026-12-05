/**
 * Page maps for sheets that carry handwritten answer boxes or question text (layoutVersion 2).
 * Pure: turns the sheet's entries in test order into where every MC row and
 * written box prints. See docs/plans/shipped/QUIZ_PAPER_HANDWRITTEN_RESPONSES.md D9-D16, §3.2.
 */

import type {
  PaperRowGroup,
  PaperBoxSize,
  PaperBoxStyle,
  PaperGrid,
  PaperPageItem,
  PaperPageMap,
} from '@/types';
import {
  PAPER_BOX_LINES,
  PAPER_FULL_PAGE_LINES,
  paperBoxLines,
  paperBoxPages,
} from './paperWritten';
import {
  COLUMN_X_MM,
  CORNER_WINDOW_H_MM,
  GRID_TOP_MM,
  PAGE_HEIGHT_MM,
  BUBBLE_DIAMETER_MM,
  MAX_CHOICE_COUNT,
  MIN_CHOICE_COUNT,
  NUMBER_WIDTH_MM,
  PROMPT_BASE_PT,
  PROMPT_FIGURE_MIN_H_MM,
  PROMPT_FIGURE_W_MM,
  PROMPT_GUTTER_MM,
  PROMPT_LABEL_MM,
  PROMPT_MAX_ROWS,
  PROMPT_MAX_ROWS_WITH_STIMULUS,
  PT_CHAR_MM,
  PT_LINE_MM,
  QUESTION_CHOICE_LINE_MM,
  QUESTION_CHOICE_TOP_MM,
  QUESTION_GRID_BOTTOM_MM,
  QUESTION_GRID_TOP_MM,
  QUESTION_ROW_GAP_MM,
  QUESTION_ROW_PITCH_MM,
  QUESTION_STEM_H_MM,
  QUESTION_STEM_LINE_MM,
  QUESTION_STEM_MAX_LINES,
  QUESTION_STEM_W_MM,
  QUESTION_STEM_X_MM,
  ACROSS_TERM_W_MM,
  BLANK_TERM_W_MM,
  ROW_PITCH_MM,
  ROWS_PER_COLUMN,
  STIMULUS_RECT_MM,
  WRITTEN_BLOCK_GAP_MM,
  WRITTEN_BOX_W_MM,
  WRITTEN_BOX_X_MM,
  WRITTEN_BOX_BOTTOM_MM,
  OWN_PAGE_TOP_MM,
  WRITTEN_HEADER_ROWS_NUMBER_ONLY,
  WRITTEN_HEADER_ROWS_WITH_STEM,
  WRITTEN_HEADER_X_MM,
  WRITTEN_LINE_PITCH_MM,
  WRITTEN_ONE_COLUMN_W_MM,
  WRITTEN_ONE_COLUMN_X_MM,
  bubbleRectAtOriginMm,
  rowRectAtOriginMm,
  cornerWindowsMm,
  ONE_COLUMN_ROW_CHOICES,
  ROW_LINE_CHOICES,
  ACROSS_LINE_MM,
  type RectMm,
} from './paperSheetLayout';
import { MAX_SHEET_PAGE } from './paperSheetMarker';
import { placeScoreRow, scoreRowLayout } from './paperScoreRow';
import { planRubricPages, type RubricPageInput } from './paperRubricPage';

/** One thing the sheet prints, in test order. */
export type PaperSheetEntry =
  | {
      kind: 'mc';
      questionId: string;
      label: string;
      /** Matching, ordering and choose all: the question prints `parts` rows of `choices` bubbles. */
      group?: PaperRowGroup;
      parts?: number;
      choices?: number;
      /** Drop-down blanks: each row's own bubble count. */
      partChoices?: readonly number[];
    }
  | {
      kind: 'written';
      questionId: string;
      label: string;
      size: PaperBoxSize;
      /** Absent = lines. */
      style?: PaperBoxStyle;
      /** Fill in the blank: one line per blank. */
      blanks?: number;
      /** Score bubbles: the question's points; absent prints no row. */
      points?: number;
    };

export interface PlanPaperPagesInput {
  entries: readonly PaperSheetEntry[];
  grid: PaperGrid;
  /** Plain sheets: headers print the stem, or the number only (stubs). Question-text sheets always use the slot stem rect; stubs never print on them. */
  stems: boolean;
  /** Question-text sheets: bubbles printed per row, so each row is only as tall as it needs. */
  choiceCount?: number;
  /** Question-text sheets: width of a blank's row label ("Blank a") in the printed language. */
  blankTermMm?: number;
  /** Question-text sheets: printed stem lines per question id; a missing id takes the most. */
  stemLines?: Readonly<Record<string, number>>;
  /** Header rows per written question that prints its whole prompt above its box, on a page of its own. */
  promptRows?: Readonly<Record<string, number>>;
  /** Question-text sheets: height in mm of the stimuli a question prints between its stem and its answers. */
  stimulusMm?: Readonly<Record<string, number>>;
  /** Question-text sheets: height in mm of the section heading printed above a question. */
  headingMm?: Readonly<Record<string, number>>;
  /** Rubric pages printed after the answer pages, one or more per rubric (QUIZ_PAPER_RUBRIC_PAGES.md D1). */
  rubrics?: readonly RubricPageInput[];
}

/** Room a stimulus block adds to a question-text row: the block and a gap on each side, less the gap the row had. */
const stimulusRoom = (mmTall: number | undefined): number =>
  mmTall ? mmTall + 2 * STIMULUS_GAP_MM - STEM_TO_CHOICES_MM : 0;
/** Mirrors `BLOCK_GAP_MM` in `paperSheetStimulusBlocks.ts`. */
const STIMULUS_GAP_MM = 1.5;
/** The gap a plain row leaves between its stem box and its first choice. */
const STEM_TO_CHOICES_MM = QUESTION_CHOICE_TOP_MM - QUESTION_STEM_H_MM;

/** Question-text sheets: the instruction line under a grouped question's stem. */
export const GROUP_INSTRUCTION_MM = 5;
/** Question-text sheets: each lettered answer a matching question lists above its rows. */
export const GROUP_LIST_LINE_MM = 5;
/** Question-text sheets: the letters or numbers over a block of rows that run across. */
export const GROUP_LEGEND_MM = 5;
/** Question-text sheets: pitch of rows that run across. */
export const GROUP_ROW_MM = ACROSS_LINE_MM;
/** Drop-down blanks: the "Blank a" line over each blank's choices, and the gap after them. */
export const BLANK_LABEL_MM = 5.5;
export const BLANK_GAP_MM = 2.5;

/** The fields a grouped question's answer row carries. */
function groupFields(
  entry: Extract<PaperSheetEntry, { kind: 'mc' }>,
  part: number
): Pick<McItem, 'group' | 'part' | 'choices'> {
  return {
    ...(entry.group ? { group: entry.group } : {}),
    ...(entry.group && entry.group !== 'all' ? { part } : {}),
    ...(entry.choices
      ? { choices: entry.partChoices?.[part] ?? entry.choices }
      : {}),
  };
}

const rectsOverlap = (a: RectMm, b: RectMm): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Height of a grouped question's head on a question-text sheet: stem, instruction, list and legend. */
export function groupHeadMm(
  entry: Pick<
    Extract<PaperSheetEntry, { kind: 'mc' }>,
    'group' | 'choices' | 'partChoices'
  >,
  stemLines: number
): number {
  const stem = stemLines * QUESTION_STEM_LINE_MM + GROUP_INSTRUCTION_MM;
  if (entry.group === 'all') return stem + 1;
  // Drop-down blanks list each blank's choices beside its own row.
  if (entry.partChoices) return stem + 2;
  const list =
    entry.group === 'match' || entry.group === 'blank'
      ? (entry.choices ?? 0) * GROUP_LIST_LINE_MM
      : 0;
  return stem + list + GROUP_LEGEND_MM;
}

export type PlanPaperPagesResult =
  | { ok: true; pageMaps: PaperPageMap[] }
  | { ok: false; reason: 'too-many-pages'; pageCount: number };

type WrittenItem = Extract<PaperPageItem, { kind: 'written' }>;
export type McItem = Extract<PaperPageItem, { kind: 'mc' }>;

/** Lowest y a one-column box may reach: the top of the bottom-left corner window. */
const ONE_COLUMN_BOX_BOTTOM_MM = PAGE_HEIGHT_MM - CORNER_WINDOW_H_MM;

const headerRows = (stems: boolean): number =>
  stems ? WRITTEN_HEADER_ROWS_WITH_STEM : WRITTEN_HEADER_ROWS_NUMBER_ONLY;

/** A non-lines style and a blank count ride on the item; absent keeps older maps unchanged. */
const styleOf = (
  entry: Extract<PaperSheetEntry, { kind: 'written' }>
): { style?: PaperBoxStyle; blanks?: number } => ({
  ...(entry.style && entry.style !== 'lines' ? { style: entry.style } : {}),
  ...(entry.blanks ? { blanks: entry.blanks } : {}),
});

/** Header then box, starting at `top`; the block leaves a bubble-sized gap before the next row. */
function writtenBlock(
  entry: Extract<PaperSheetEntry, { kind: 'written' }>,
  top: number,
  lines: number,
  stems: boolean,
  box: { x: number; w: number },
  rows = headerRows(stems)
): WrittenItem {
  const headerH = rows * ROW_PITCH_MM - WRITTEN_BLOCK_GAP_MM;
  const headerRight = box.x + box.w;
  return {
    kind: 'written',
    questionId: entry.questionId,
    label: entry.label,
    headerMm: {
      x: WRITTEN_HEADER_X_MM,
      y: top,
      w: headerRight - WRITTEN_HEADER_X_MM,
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

/** The box gives up whole lines for its score row (QUIZ_PAPER_SCORE_BUBBLES.md D2); a box too short keeps no row. */
export function withScoreRow(item: WrittenItem, points: number): WrittenItem {
  const layout = scoreRowLayout(points, item.boxMm.w);
  if (!layout) return item;
  const lines = item.lines - Math.ceil(layout.heightMm / WRITTEN_LINE_PITCH_MM);
  if (lines < 1) return item;
  const boxMm = { ...item.boxMm, h: lines * WRITTEN_LINE_PITCH_MM };
  return {
    ...item,
    boxMm,
    lines,
    score: { ...placeScoreRow(layout, boxMm), points },
  };
}

/** Each scored question's row prints under the last page of its box. */
function addScoreRows(
  pages: PaperPageItem[][],
  entries: readonly PaperSheetEntry[]
): void {
  const points = new Map(
    entries.flatMap((e) =>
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

/** A box that gets a page of its own: Full everywhere, and L on one-column sheets (D10). */
const ownsPage = (size: PaperBoxSize, grid: PaperGrid): boolean =>
  paperBoxLines(size) >= PAPER_FULL_PAGE_LINES ||
  (grid === 1 && paperBoxLines(size) >= PAPER_BOX_LINES.L);

/** Lines a box gets on a page of its own, under a header of `rows` grid rows. */
export const ownPageLines = (rows: number): number =>
  Math.floor(
    (WRITTEN_BOX_BOTTOM_MM -
      OWN_PAGE_TOP_MM -
      (rows * ROW_PITCH_MM - WRITTEN_BLOCK_GAP_MM)) /
      WRITTEN_LINE_PITCH_MM
  );

/** A prompt and its box on one page; a Full box takes every row the prompt leaves. */
function promptBlock(
  entry: Extract<PaperSheetEntry, { kind: 'written' }>,
  rows: number
): WrittenItem {
  const header = Math.min(
    Math.max(rows, WRITTEN_HEADER_ROWS_WITH_STEM),
    PROMPT_MAX_ROWS_WITH_STIMULUS
  );
  const room = ownPageLines(header);
  const lines =
    paperBoxLines(entry.size) >= PAPER_FULL_PAGE_LINES
      ? room
      : Math.min(paperBoxLines(entry.size), room);
  return writtenBlock(entry, OWN_PAGE_TOP_MM, lines, true, FULL_WIDTH, header);
}

/** The extra whole pages a multi-page box runs onto, after its first. */
function continuationBlocks(
  entry: Extract<PaperSheetEntry, { kind: 'written' }>
): WrittenItem[] {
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

/** Header rows a whole prompt needs at 11 pt, beside its figures when it has any. */
export function promptHeaderRows(
  text: string,
  figures: number,
  labelled: boolean,
  stimulusMm = 0
): number {
  const left = WRITTEN_HEADER_X_MM + NUMBER_WIDTH_MM;
  const right =
    WRITTEN_BOX_X_MM +
    WRITTEN_BOX_W_MM -
    (figures > 0 ? PROMPT_FIGURE_W_MM + PROMPT_GUTTER_MM : 0);
  const charsPerLine = Math.max(
    1,
    Math.floor((right - left) / (PROMPT_BASE_PT * PT_CHAR_MM))
  );
  const textLines = text
    .split('\n')
    .reduce((n, p) => n + Math.max(1, Math.ceil(p.length / charsPerLine)), 0);
  const textH =
    textLines * PROMPT_BASE_PT * PT_LINE_MM + (labelled ? PROMPT_LABEL_MM : 0);
  const h =
    Math.max(textH, figures > 0 ? PROMPT_FIGURE_MIN_H_MM : 0) +
    (stimulusMm > 0 ? stimulusMm + STIMULUS_GAP_MM : 0);
  const rows = Math.ceil((h + WRITTEN_BLOCK_GAP_MM) / ROW_PITCH_MM);
  return Math.min(
    Math.max(rows, WRITTEN_HEADER_ROWS_WITH_STEM),
    stimulusMm > 0 ? PROMPT_MAX_ROWS_WITH_STIMULUS : PROMPT_MAX_ROWS
  );
}

/** Lines a question-text box gets in `slots` whole 42 mm slots; every slot is ruled. */
export function questionSlotLines(slots: number): number {
  return Math.floor(
    (slots * QUESTION_ROW_PITCH_MM -
      QUESTION_CHOICE_TOP_MM -
      WRITTEN_BLOCK_GAP_MM) /
      WRITTEN_LINE_PITCH_MM
  );
}

/** Whole slots a box of `size` needs on the question-text layout. */
export function questionSlotsFor(size: PaperBoxSize): number {
  const want = paperBoxLines(size);
  let slots = 1;
  while (questionSlotLines(slots) < want) slots += 1;
  return slots;
}

/**
 * Lay a sheet out page by page (D9-D13). Boxes never split across pages, never
 * enter the corner windows and never overlap the stimulus band. A run of MC rows
 * followed by a box fills a balanced two-column block; a run with nothing after
 * it fills columns top to bottom, so a sheet with no written questions lands
 * exactly where today's arithmetic puts it.
 */
export function planPaperPages(
  input: PlanPaperPagesInput
): PlanPaperPagesResult {
  const answers = planAnswerPages(input);
  if (!answers.ok || !input.rubrics?.length) return answers;
  const rubricItems = input.rubrics.flatMap((r) => planRubricPages(r));
  const pageCount = answers.pageMaps.length + rubricItems.length;
  if (pageCount > MAX_SHEET_PAGE)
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

function planAnswerPages(input: PlanPaperPagesInput): PlanPaperPagesResult {
  if (input.grid === 'questions') return planQuestionTextPages(input);
  const { entries, stems } = input;
  const grid = input.grid;
  const pages: PaperPageItem[][] = [[]];
  let sheetRow = 0;
  // Cursor in 8 mm grid rows.
  let cursor = 0;
  const capacity = ROWS_PER_COLUMN;
  const current = (): PaperPageItem[] => pages[pages.length - 1];
  const newPage = (): void => {
    pages.push([]);
  };
  const mcItem = (
    entry: Extract<PaperSheetEntry, { kind: 'mc' }>,
    originMm: McItem['originMm']
  ): McItem => ({
    kind: 'mc',
    questionId: entry.questionId,
    sheetRow: sheetRow++,
    label: entry.label,
    originMm,
  });
  const placeOwnPage = (
    entry: Extract<PaperSheetEntry, { kind: 'written' }>
  ): void => {
    if (current().length > 0) newPage();
    const lines =
      paperBoxLines(entry.size) >= PAPER_FULL_PAGE_LINES
        ? ownPageLines(headerRows(stems))
        : paperBoxLines(entry.size);
    current().push(
      writtenBlock(entry, OWN_PAGE_TOP_MM, lines, stems, FULL_WIDTH)
    );
    for (const block of continuationBlocks(entry)) pages.push([block]);
    // Nothing shares a page with it; the next entry starts a fresh one.
    cursor = Number.POSITIVE_INFINITY;
  };

  const ensureRoom = (units: number): void => {
    if (cursor + units > capacity) {
      if (current().length > 0) newPage();
      cursor = 0;
    }
  };

  // A run with matching, ordering or choose all fills each column top to bottom; a question's title row and its rows stay in one column.
  const flowGroupedRun = (
    run: readonly Extract<PaperSheetEntry, { kind: 'mc' }>[],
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
    const wrapOf = (
      entry: Extract<PaperSheetEntry, { kind: 'mc' }>
    ): number | undefined =>
      grid === 1 && (entry.choices ?? 0) > ONE_COLUMN_ROW_CHOICES
        ? ONE_COLUMN_ROW_CHOICES
        : (entry.choices ?? 0) > ROW_LINE_CHOICES
          ? ROW_LINE_CHOICES
          : undefined;
    // Grid rows one answer row takes, wrapped lines included.
    const linesOf = (
      entry: Extract<PaperSheetEntry, { kind: 'mc' }>
    ): number => {
      const wrap = wrapOf(entry);
      return wrap ? Math.ceil((entry.choices ?? 0) / wrap) : 1;
    };
    // The row's bubbles, and its title row above when it has one, stay out of the corner windows.
    const clearAt = (
      entry: Extract<PaperSheetEntry, { kind: 'mc' }>,
      at: number,
      title: boolean
    ): boolean => {
      const r = rowRectAtOriginMm(
        { x: COLUMN_X_MM[column], y: GRID_TOP_MM + at * ROW_PITCH_MM },
        entry.choices ?? 2,
        grid,
        false,
        wrapOf(entry)
      );
      const rect = title
        ? { ...r, y: r.y - ROW_PITCH_MM, h: r.h + ROW_PITCH_MM }
        : r;
      return !cornerWindowsMm().some((c) => rectsOverlap(rect, c));
    };
    const fitsAt = (
      entry: Extract<PaperSheetEntry, { kind: 'mc' }>,
      at: number
    ): boolean => {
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
      // The title and letters print in the row above the first answer row.
      row += 1;
      for (let part = 0; part < (entry.parts ?? 1); part += 1) {
        // Only a question taller than a whole column splits; each row still keeps clear of the corners.
        if (row + lines > capacity || !clearAt(entry, row, part === 0)) {
          nextColumn();
          if (part === 0) row += 1;
        }
        current().push({
          ...mcItem(entry, {
            x: COLUMN_X_MM[column],
            y: GRID_TOP_MM + row * ROW_PITCH_MM,
          }),
          ...groupFields(entry, part),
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
      const prompt = input.promptRows?.[entry.questionId];
      if (prompt !== undefined) {
        if (current().length > 0) newPage();
        current().push(promptBlock(entry, prompt));
        for (const block of continuationBlocks(entry)) pages.push([block]);
        cursor = Number.POSITIVE_INFINITY;
        continue;
      }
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
      // An empty row below the box too, so the next question's number never sits on it.
      cursor = Math.min(cursor + rows + 1, capacity);
      continue;
    }

    // A run of consecutive MC rows.
    let end = i;
    while (end < entries.length && entries[end].kind === 'mc') end += 1;
    const run = entries.slice(i, end) as Extract<
      PaperSheetEntry,
      { kind: 'mc' }
    >[];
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
      // An empty row before a written question so its header does not sit on the bubbles.
      if (!tail) cursor = capacity;
      else if (boxFollows) cursor = Math.min(cursor + 1, capacity);
    }
  }

  addScoreRows(pages, entries);
  if (pages.length > MAX_SHEET_PAGE) {
    return { ok: false, reason: 'too-many-pages', pageCount: pages.length };
  }
  return {
    ok: true,
    pageMaps: pages.map((items, index) => ({ page: index + 1, grid, items })),
  };
}

/**
 * Question-text sheets stack rows by height: each row takes its stem's lines and
 * its bubbles, then a blank gap, so a short stem never leaves space above its choices.
 */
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
  // Top of the next printed thing on the current page, in mm.
  let y = QUESTION_GRID_TOP_MM;
  const current = (): PaperPageItem[] => pages[pages.length - 1];
  const newPage = (): void => {
    pages.push([]);
    y = QUESTION_GRID_TOP_MM;
  };
  // A section heading rides above the entry's first row and moves to the next page with it.
  let heading = 0;
  let sectionTop: number | undefined;
  // Starts a page when `height` from `y` would pass the grid's bottom.
  const place = (height: number): number => {
    const head = heading;
    heading = 0;
    if (y + head + height > QUESTION_GRID_BOTTOM_MM && current().length > 0)
      newPage();
    sectionTop = head ? y : undefined;
    const top = y + head;
    y = top + height + QUESTION_ROW_GAP_MM;
    return top;
  };
  const sectionField = (): { sectionTopMm?: number } => {
    const at = sectionTop;
    sectionTop = undefined;
    return at === undefined ? {} : { sectionTopMm: at };
  };
  const choicesH =
    QUESTION_CHOICE_TOP_MM +
    (choices - 1) * QUESTION_CHOICE_LINE_MM +
    BUBBLE_DIAMETER_MM;

  for (const entry of entries) {
    heading = input.headingMm?.[entry.questionId] ?? 0;
    sectionTop = undefined;
    if (entry.kind === 'mc' && entry.group) {
      const lines = Math.min(
        Math.max(
          Math.ceil(
            input.stemLines?.[entry.questionId] ?? QUESTION_STEM_MAX_LINES
          ),
          1
        ),
        QUESTION_STEM_MAX_LINES
      );
      const head = groupHeadMm(entry, lines);
      const stimMm = input.stimulusMm?.[entry.questionId];
      // A stimulus prints under the instruction, above the answers.
      const room = stimMm ? stimMm + 2 * STIMULUS_GAP_MM : 0;
      const stemMm = lines * QUESTION_STEM_LINE_MM;
      const parts = entry.parts ?? 1;
      // An across row with more than 10 bubbles wraps onto a second line.
      const wrap =
        (entry.choices ?? 0) > ROW_LINE_CHOICES ? ROW_LINE_CHOICES : undefined;
      const partMm =
        (wrap ? Math.ceil((entry.choices ?? 0) / wrap) : 1) * GROUP_ROW_MM;
      // One answer row's height; rows after the first may run onto the next page.
      const partBody = partMm - GROUP_ROW_MM + BUBBLE_DIAMETER_MM;
      const body =
        entry.group === 'all'
          ? ((entry.choices ?? 2) - 1) * QUESTION_CHOICE_LINE_MM +
            BUBBLE_DIAMETER_MM
          : partBody;
      // Drop-down blanks print like multiple choice: a label, then each choice down the page.
      const listed = entry.partChoices;
      const labelMm = listed && parts > 1 ? BLANK_LABEL_MM : 0;
      const extentOf = (part: number): number =>
        listed
          ? labelMm +
            ((listed[part] ?? 1) - 1) * QUESTION_CHOICE_LINE_MM +
            BUBBLE_DIAMETER_MM
          : partBody;
      const stepOf = (part: number): number =>
        listed ? extentOf(part) + BLANK_GAP_MM : partMm;
      const top = place(
        head + room + (entry.group === 'all' ? body : extentOf(0))
      );
      const rowsTop = top + head + room;
      if (entry.group === 'all') {
        current().push({
          kind: 'mc',
          questionId: entry.questionId,
          sheetRow: sheetRow++,
          label: entry.label,
          // Choices hang `QUESTION_CHOICE_TOP_MM` below the origin, as on a multiple choice row.
          originMm: { x: COLUMN_X_MM[0], y: rowsTop - QUESTION_CHOICE_TOP_MM },
          ...groupFields(entry, 0),
          headTopMm: top,
          stemMm,
          ...sectionField(),
        });
        continue;
      }
      let rowY = rowsTop;
      for (let part = 0; part < parts; part += 1) {
        if (part > 0) {
          rowY += stepOf(part - 1);
          if (rowY + extentOf(part) > QUESTION_GRID_BOTTOM_MM) {
            newPage();
            rowY = QUESTION_GRID_TOP_MM;
          }
        }
        current().push({
          kind: 'mc',
          questionId: entry.questionId,
          sheetRow: sheetRow++,
          label: entry.label,
          // A blank's label is short, so its origin moves left and its bubbles sit near it.
          originMm: listed
            ? {
                x: COLUMN_X_MM[0],
                y: rowY + labelMm - QUESTION_CHOICE_TOP_MM,
              }
            : {
                x:
                  entry.group === 'blank'
                    ? QUESTION_STEM_X_MM -
                      ACROSS_TERM_W_MM +
                      (input.blankTermMm ?? BLANK_TERM_W_MM)
                    : QUESTION_STEM_X_MM,
                y: rowY,
              },
          ...groupFields(entry, part),
          ...(listed ? {} : { across: true }),
          ...(wrap && !listed ? { wrap } : {}),
          ...(part === 0 ? { headTopMm: top, stemMm, ...sectionField() } : {}),
        });
      }
      y = rowY + extentOf(parts - 1) + QUESTION_ROW_GAP_MM;
      continue;
    }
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
      // The stem bottom-aligns in its box, so the row origin sits above the first printed line.
      const unused = QUESTION_STEM_H_MM - lines * QUESTION_STEM_LINE_MM;
      const room = stimulusRoom(input.stimulusMm?.[entry.questionId]);
      const top = place(choicesH - unused + room);
      current().push({
        kind: 'mc',
        questionId: entry.questionId,
        sheetRow: sheetRow++,
        label: entry.label,
        originMm: { x: COLUMN_X_MM[0], y: top - unused + room },
        ...sectionField(),
      });
      continue;
    }
    const prompt = input.promptRows?.[entry.questionId];
    if (prompt !== undefined) {
      if (current().length > 0) newPage();
      current().push(promptBlock(entry, prompt));
      for (const block of continuationBlocks(entry)) pages.push([block]);
      y = Number.POSITIVE_INFINITY;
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
      // Nothing shares a page with it; the next entry starts a fresh one.
      y = Number.POSITIVE_INFINITY;
      continue;
    }
    const size = entry.size;
    // A typed fill in the blank gets exactly one line per blank.
    const lines = entry.blanks ?? questionSlotLines(questionSlotsFor(size));
    const room = stimulusRoom(input.stimulusMm?.[entry.questionId]);
    const top = place(
      QUESTION_CHOICE_TOP_MM + room + lines * WRITTEN_LINE_PITCH_MM
    );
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
        y: top + QUESTION_CHOICE_TOP_MM + room,
        w: WRITTEN_BOX_W_MM,
        h: lines * WRITTEN_LINE_PITCH_MM,
      },
      lines,
      ...styleOf(entry),
      ...sectionField(),
    });
  }

  addScoreRows(pages, entries);
  if (pages.length > MAX_SHEET_PAGE) {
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

/** The page carries one box wider than the left column, so no stimulus prints on it (D10). */
export function isStimulusFreePage(map: PaperPageMap): boolean {
  return (
    map.items.length === 1 &&
    map.items[0].kind === 'written' &&
    map.items[0].boxMm.x + map.items[0].boxMm.w > STIMULUS_RECT_MM.x
  );
}

/** Bubbles an answer row prints: its own count, else the sheet's. */
export const itemChoiceCount = (
  item: Pick<McItem, 'choices'>,
  sheetChoices: number
): number => item.choices ?? sheetChoices;

/** Where bubble `choice` of an answer row sits, for print and reader alike. */
export const itemBubbleRectMm = (
  item: Pick<McItem, 'originMm' | 'across' | 'wrap'>,
  choice: number,
  grid: PaperGrid
): RectMm =>
  bubbleRectAtOriginMm(item.originMm, choice, grid, !!item.across, item.wrap);

/** The whole answer row, for the review crop. */
export const itemRowRectMm = (
  item: Pick<McItem, 'originMm' | 'across' | 'choices' | 'wrap'>,
  sheetChoices: number,
  grid: PaperGrid
): RectMm =>
  rowRectAtOriginMm(
    item.originMm,
    itemChoiceCount(item, sheetChoices),
    grid,
    !!item.across,
    item.wrap
  );

export function mcItemsOf(map: PaperPageMap): McItem[] {
  return map.items.filter((item): item is McItem => item.kind === 'mc');
}

export function writtenItemsOf(map: PaperPageMap): WrittenItem[] {
  return map.items.filter(
    (item): item is WrittenItem => item.kind === 'written'
  );
}

/** Y of each ruled line in a box, top to bottom; a line sits at the bottom of its 8 mm row. */
export function writtenRuleYsMm(
  item: Pick<WrittenItem, 'boxMm' | 'lines'>
): number[] {
  return Array.from(
    { length: item.lines },
    (_, i) => item.boxMm.y + (i + 1) * WRITTEN_LINE_PITCH_MM
  );
}

/** Rule line weight; it spans y - weight to y. Printed at the letter grey so the reader's cut drops it. */
export const WRITTEN_RULE_LINE_MM = 0.3;
/** Outline weight, drawn just inside the box edge. */
export const WRITTEN_OUTLINE_MM = 0.3;
/** Graph paper and coordinate grid spacing. */
export const WRITTEN_GRID_PITCH_MM = 5;
export const WRITTEN_GRID_LINE_MM = 0.2;
/** Coordinate grid axes, heavier than the grid so they read as axes. */
export const WRITTEN_AXIS_LINE_MM = 0.5;

/** A printed line inside a box: its centre and weight, in mm on the page. */
export interface WrittenBand {
  centreMm: number;
  weightMm: number;
}

/** Interior grid positions 5 mm apart from the box's start edge. */
const gridCentres = (start: number, length: number): number[] => {
  const out: number[] = [];
  for (let k = 1; k * WRITTEN_GRID_PITCH_MM < length - 0.01; k += 1) {
    out.push(start + k * WRITTEN_GRID_PITCH_MM);
  }
  return out;
};

/** Grid line nearest the box's middle, so the axis lands on a grid line. */
const axisCentre = (start: number, length: number): number =>
  start +
  Math.max(1, Math.round(length / 2 / WRITTEN_GRID_PITCH_MM)) *
    WRITTEN_GRID_PITCH_MM;

/** Lines a box prints inside its outline: horizontal (`rows`, y) and vertical (`cols`, x), shared by print and reader. */
export function writtenBoxBandsMm(
  item: Pick<WrittenItem, 'boxMm' | 'lines' | 'style'>
): { rows: WrittenBand[]; cols: WrittenBand[] } {
  const b = item.boxMm;
  const style = item.style ?? 'lines';
  if (style === 'blank' || style === 'image') return { rows: [], cols: [] };
  if (style === 'lines') {
    return {
      rows: writtenRuleYsMm(item).map((y) => ({
        centreMm: y - WRITTEN_RULE_LINE_MM / 2,
        weightMm: WRITTEN_RULE_LINE_MM,
      })),
      cols: [],
    };
  }
  const grid = (c: number): WrittenBand => ({
    centreMm: c,
    weightMm: WRITTEN_GRID_LINE_MM,
  });
  const rows = gridCentres(b.y, b.h).map(grid);
  const cols = gridCentres(b.x, b.w).map(grid);
  if (style === 'coordinate') {
    const withAxis = (bands: WrittenBand[], axis: number): WrittenBand[] =>
      bands.map((band) =>
        Math.abs(band.centreMm - axis) < 0.01
          ? { centreMm: axis, weightMm: WRITTEN_AXIS_LINE_MM }
          : band
      );
    return {
      rows: withAxis(rows, axisCentre(b.y, b.h)),
      cols: withAxis(cols, axisCentre(b.x, b.w)),
    };
  }
  return { rows, cols };
}

/** Every rect a page prints for its written items. */
export function writtenRectsOf(map: PaperPageMap): RectMm[] {
  return writtenItemsOf(map).flatMap((w) => [w.headerMm, w.boxMm]);
}
