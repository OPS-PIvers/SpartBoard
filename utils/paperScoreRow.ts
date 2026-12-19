import type { PaperRectMm, PaperScoreRow } from '@/types';
import { BUBBLE_DIAMETER_MM, type PointMm } from './paperSheetLayout';
import { classifyRow, type RowDoubt } from './paperSheetReader';

export const SCORE_BUBBLE_MM = BUBBLE_DIAMETER_MM;
export const SCORE_PITCH_MM = 6.5;
export const SCORE_LABEL_W_MM = 19;
export const SCORE_DIVIDER_MM = 0.8;
export const SCORE_GAP_ABOVE_MM = 3;
export const SCORE_LINE_GAP_MM = 1.5;
export const MAX_SCORE_ROW_POINTS = 99;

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

export function scoreRowHeightMm(lines: number): number {
  return (
    SCORE_GAP_ABOVE_MM +
    lines * SCORE_BUBBLE_MM +
    (lines - 1) * SCORE_LINE_GAP_MM
  );
}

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

export function scoreRowLines(row: {
  tens: number;
  ones: number;
  wrap?: number;
}): number {
  return row.wrap ? Math.ceil(bubbleCount(row) / row.wrap) : 1;
}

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
  value: number;
  label: string;
  centerMm: PointMm;
}

export function scoreBubbles(row: PaperScoreRow): ScoreBubble[] {
  const r = SCORE_BUBBLE_MM / 2;
  const first = row.originMm.x + SCORE_LABEL_W_MM + r;
  const list: Omit<ScoreBubble, 'centerMm'>[] = [];
  for (let t = 1; t <= row.tens; t++)
    list.push({ segment: 'tens', value: t * 10, label: String(t) });
  for (let o = 0; o < row.ones; o++)
    list.push({ segment: 'ones', value: o, label: String(o) });
  list.push({ segment: 'half', value: 0.5, label: '.5' });
  if (row.wrap) {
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

export function isValidPaperScore(score: unknown, points: number): boolean {
  return (
    typeof score === 'number' &&
    Number.isFinite(score) &&
    score >= 0 &&
    score <= points &&
    Number.isInteger(score * 2)
  );
}
