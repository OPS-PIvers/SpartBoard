/**
 * Score bubbles under a written box (docs/plans/QUIZ_PAPER_SCORE_BUBBLES.md D2-D5).
 * The planner, printer and reader all take positions from here, so they cannot drift.
 */

import type { PaperRectMm, PaperScoreRow } from '@/types';
import { BUBBLE_DIAMETER_MM, type PointMm } from './paperSheetLayout';
import { classifyRow, type RowDoubt } from './paperSheetReader';

/** Bubble size matches the MC rows, so the reader's thresholds carry over. */
export const SCORE_BUBBLE_MM = BUBBLE_DIAMETER_MM;
export const SCORE_PITCH_MM = 6.5;
/** Width of the "Score of N" label before the first bubble. */
export const SCORE_LABEL_W_MM = 19;
/** Extra room for the divider between tens, ones and ".5". */
export const SCORE_DIVIDER_MM = 0.8;
/** Gap between the box and the row; clears the reader's 2 mm crop margin. */
export const SCORE_GAP_ABOVE_MM = 3;
/** Gap between the lines of a wrapped row. */
export const SCORE_LINE_GAP_MM = 1.5;
/** A question worth more than this prints no row (D15). */
export const MAX_SCORE_ROW_POINTS = 99;

/** Bubble counts for a question worth `points`, or null when it gets no row. */
export function scoreRowCounts(
  points: number
): { tens: number; ones: number } | null {
  if (!Number.isFinite(points) || points <= 0 || points > MAX_SCORE_ROW_POINTS)
    return null;
  return {
    tens: Math.floor(points / 10),
    ones: Math.min(10, Math.floor(points) + 1),
  };
}

const lineWidthMm = (count: number): number =>
  count > 0 ? (count - 1) * SCORE_PITCH_MM + SCORE_BUBBLE_MM : 0;

/** Width of an unwrapped row: label, tens, ones and ".5" with dividers. */
export function scoreRowWidthMm(counts: {
  tens: number;
  ones: number;
}): number {
  const dividers = (counts.tens > 0 ? 1 : 0) + 1;
  return (
    SCORE_LABEL_W_MM +
    lineWidthMm(counts.tens + counts.ones + 1) +
    dividers * SCORE_DIVIDER_MM
  );
}

/** Height the row takes under the box, gap included, for `lines` lines of bubbles. */
export function scoreRowHeightMm(lines: number): number {
  return (
    SCORE_GAP_ABOVE_MM +
    lines * SCORE_BUBBLE_MM +
    (lines - 1) * SCORE_LINE_GAP_MM
  );
}

/** Bubbles that fit on one line after the label in a box `widthMm` wide. */
export function scoreBubblesPerLine(widthMm: number): number {
  return Math.max(
    1,
    Math.floor(
      (widthMm - SCORE_LABEL_W_MM - SCORE_BUBBLE_MM) / SCORE_PITCH_MM
    ) + 1
  );
}

const bubbleCount = (row: { tens: number; ones: number }): number =>
  row.tens + row.ones + 1;

/** Lines a row prints on. */
export function scoreRowLines(row: {
  tens: number;
  ones: number;
  wrap?: number;
}): number {
  return row.wrap ? Math.ceil(bubbleCount(row) / row.wrap) : 1;
}

/**
 * The row for a question worth `points` under a box `widthMm` wide, before the planner places it.
 * Null when the question gets no row (D15). A row too wide for one line flows onto more (D3).
 */
export function scoreRowLayout(
  points: number,
  widthMm: number
): { tens: number; ones: number; wrap?: number; heightMm: number } | null {
  const counts = scoreRowCounts(points);
  if (!counts) return null;
  const wrap =
    scoreRowWidthMm(counts) > widthMm
      ? scoreBubblesPerLine(widthMm)
      : undefined;
  const lines = scoreRowLines({ ...counts, wrap });
  return {
    ...counts,
    ...(wrap ? { wrap } : {}),
    heightMm: scoreRowHeightMm(lines),
  };
}

/** Width a placed row takes, label included; a wrapped row is as wide as its fullest line. */
export function scoreRowSpanMm(layout: {
  tens: number;
  ones: number;
  wrap?: number;
}): number {
  if (!layout.wrap) return scoreRowWidthMm(layout);
  return (
    SCORE_LABEL_W_MM + lineWidthMm(Math.min(layout.wrap, bubbleCount(layout)))
  );
}

/** The row under `boxMm`, right-aligned to it; the box is already shortened by `scoreRowLayout(...).heightMm`. */
export function placeScoreRow(
  layout: { tens: number; ones: number; wrap?: number },
  boxMm: PaperRectMm
): PaperScoreRow {
  return {
    originMm: {
      x: Math.max(boxMm.x, boxMm.x + boxMm.w - scoreRowSpanMm(layout)),
      y: boxMm.y + boxMm.h + SCORE_GAP_ABOVE_MM,
    },
    tens: layout.tens,
    ones: layout.ones,
    ...(layout.wrap ? { wrap: layout.wrap } : {}),
  };
}

export type ScoreSegment = 'tens' | 'ones' | 'half';

export interface ScoreBubble {
  segment: ScoreSegment;
  /** Points this bubble adds: 10, 20, … for tens, 0..9 for ones, 0.5 for half. */
  value: number;
  /** Printed label. */
  label: string;
  centerMm: PointMm;
}

/** Every bubble of the row in reading order: tens, ones, then ".5". */
export function scoreBubbles(row: PaperScoreRow): ScoreBubble[] {
  const r = SCORE_BUBBLE_MM / 2;
  const first = row.originMm.x + SCORE_LABEL_W_MM + r;
  const list: Omit<ScoreBubble, 'centerMm'>[] = [];
  for (let t = 1; t <= row.tens; t++)
    list.push({ segment: 'tens', value: t * 10, label: String(t * 10) });
  for (let o = 0; o < row.ones; o++)
    list.push({ segment: 'ones', value: o, label: String(o) });
  list.push({ segment: 'half', value: 0.5, label: '.5' });
  if (row.wrap) {
    // Wrapped rows flow evenly with no dividers; each bubble carries its own label.
    const perLine = row.wrap;
    return list.map((b, i) => ({
      ...b,
      centerMm: {
        x: first + (i % perLine) * SCORE_PITCH_MM,
        y:
          row.originMm.y +
          r +
          Math.floor(i / perLine) * (SCORE_BUBBLE_MM + SCORE_LINE_GAP_MM),
      },
    }));
  }
  let x = first;
  return list.map((b, i) => {
    if (i > 0 && list[i - 1].segment !== b.segment) x += SCORE_DIVIDER_MM;
    const centerMm = { x, y: row.originMm.y + r };
    x += SCORE_PITCH_MM;
    return { ...b, centerMm };
  });
}

export type ScoreDoubt = RowDoubt | 'over-max';

/**
 * A bubbled score from `fills` (one per `scoreBubbles(row)`, same order).
 * Blank tens with marked ones reads as ones; marked tens with blank ones reads as tens + 0;
 * nothing marked is null (ungraded). Any doubt returns no score.
 */
export function readScoreRow(
  row: PaperScoreRow,
  fills: readonly number[],
  points: number
): { score: number | null; doubt?: ScoreDoubt } {
  const bubbles = scoreBubbles(row);
  if (fills.length !== bubbles.length)
    throw new Error('readScoreRow: one fill per bubble');
  let score = 0;
  let marked = false;
  for (const segment of ['tens', 'ones', 'half'] as const) {
    const idx = bubbles.flatMap((b, i) => (b.segment === segment ? [i] : []));
    const read = classifyRow(idx.map((i) => fills[i]));
    if (read.doubt) return { score: null, doubt: read.doubt };
    if (read.choice === null) continue;
    marked = true;
    score += bubbles[idx[read.choice]].value;
  }
  if (!marked) return { score: null };
  if (score > points) return { score: null, doubt: 'over-max' };
  return { score };
}

/** Server-side check of a payload score against the question's points (D6). */
export function isValidPaperScore(score: unknown, points: number): boolean {
  return (
    typeof score === 'number' &&
    Number.isFinite(score) &&
    score >= 0 &&
    score <= points &&
    Number.isInteger(score * 2)
  );
}
