import { describe, expect, it } from 'vitest';
import type { PaperScoreRow } from '@/types';
import {
  SCORE_BUBBLE_MM,
  isValidPaperScore,
  placeScoreRow,
  readScoreRow,
  scoreBubbles,
  scoreRowCounts,
  scoreRowHeightMm,
  scoreRowLayout,
} from './paperScoreRow';
import { READER_THRESHOLDS } from './paperSheetReader';

const MARK = Math.max(READER_THRESHOLDS.mark + 0.2, 0.8);

/** Fills with `values` marked (by bubble value and segment), everything else clean. */
const fillsFor = (
  row: PaperScoreRow,
  marked: { tens?: number; ones?: number; half?: boolean }
): number[] =>
  scoreBubbles(row).map((b) =>
    (b.segment === 'tens' && b.value === marked.tens) ||
    (b.segment === 'ones' && b.value === marked.ones) ||
    (b.segment === 'half' && marked.half)
      ? MARK
      : 0
  );

const rowFor = (points: number, width = 146): PaperScoreRow => {
  const layout = scoreRowLayout(points, width);
  if (!layout) throw new Error('no row');
  return placeScoreRow(layout, { x: 35, y: 95, w: width, h: 56 });
};

describe('scoreRowCounts', () => {
  it('sizes the row to the question', () => {
    expect(scoreRowCounts(4)).toEqual({ tens: 0, ones: 5 });
    expect(scoreRowCounts(2.5)).toEqual({ tens: 0, ones: 3 });
    expect(scoreRowCounts(0.5)).toEqual({ tens: 0, ones: 1 });
    expect(scoreRowCounts(9)).toEqual({ tens: 0, ones: 10 });
    expect(scoreRowCounts(10)).toEqual({ tens: 1, ones: 10 });
    expect(scoreRowCounts(12)).toEqual({ tens: 1, ones: 10 });
    expect(scoreRowCounts(99)).toEqual({ tens: 9, ones: 10 });
  });

  it('prints no row for zero, negative, over 99 or bad points', () => {
    for (const p of [0, -1, 100, NaN, Infinity])
      expect(scoreRowCounts(p)).toBeNull();
  });
});

describe('scoreRowLayout', () => {
  it('stays on one line in a two-column box below 90 points and wraps in a one-column box', () => {
    for (let p = 0.5; p < 90; p += 0.5) {
      const wide = scoreRowLayout(p, 146);
      expect(wide?.wrap).toBeUndefined();
      expect(wide?.heightMm).toBe(scoreRowHeightMm(1));
    }
    expect(scoreRowLayout(95, 146)?.heightMm).toBe(scoreRowHeightMm(2));
    expect(scoreRowLayout(4, 58)?.wrap).toBeUndefined();
    expect(scoreRowLayout(12, 58)?.wrap).toBe(6);
    expect(scoreRowLayout(12, 58)?.heightMm).toBe(scoreRowHeightMm(2));
    expect(scoreRowLayout(99, 58)?.heightMm).toBe(scoreRowHeightMm(4));
  });

  it('every bubble of every row stays inside the box width', () => {
    for (const width of [58, 146]) {
      for (let p = 0.5; p <= 99; p += 0.5) {
        const row = rowFor(p, width);
        for (const b of scoreBubbles(row)) {
          expect(b.centerMm.x + SCORE_BUBBLE_MM / 2).toBeLessThanOrEqual(
            35 + width + 1e-9
          );
          expect(b.centerMm.y + SCORE_BUBBLE_MM / 2).toBeLessThanOrEqual(
            row.originMm.y -
              3 +
              (scoreRowLayout(p, width)?.heightMm ?? 0) +
              1e-9
          );
        }
      }
    }
  });

  it('places the row under the shortened box, clear of the crop margin', () => {
    const row = rowFor(4);
    expect(row.originMm.y).toBe(95 + 56 + 3);
    // Right-aligned: the last bubble ends at the box's right edge.
    const last = scoreBubbles(row).at(-1);
    expect((last?.centerMm.x ?? 0) + SCORE_BUBBLE_MM / 2).toBeCloseTo(35 + 146);
    expect(row.originMm.y - (95 + 56)).toBeGreaterThan(
      READER_THRESHOLDS.writtenCropMarginMm
    );
  });
});

describe('scoreBubbles', () => {
  it('lists tens, ones, then .5 with labels', () => {
    const labels = scoreBubbles(rowFor(12)).map((b) => b.label);
    expect(labels).toEqual([
      '10',
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '.5',
    ]);
  });

  it('never overlaps two bubbles', () => {
    for (const width of [58, 146]) {
      for (const p of [0.5, 4, 9, 10, 12, 35, 99]) {
        const centers = scoreBubbles(rowFor(p, width)).map((b) => b.centerMm);
        for (let i = 0; i < centers.length; i++)
          for (let j = i + 1; j < centers.length; j++)
            expect(
              Math.hypot(
                centers[i].x - centers[j].x,
                centers[i].y - centers[j].y
              )
            ).toBeGreaterThanOrEqual(SCORE_BUBBLE_MM);
      }
    }
  });
});

describe('readScoreRow', () => {
  const row4 = rowFor(4);
  const row12 = rowFor(12);

  it('reads ones, tens, and .5', () => {
    expect(
      readScoreRow(row4, fillsFor(row4, { ones: 3, half: true }), 4)
    ).toEqual({ score: 3.5 });
    expect(
      readScoreRow(row12, fillsFor(row12, { tens: 10, ones: 1 }), 12)
    ).toEqual({ score: 11 });
    expect(readScoreRow(row12, fillsFor(row12, { tens: 10 }), 12)).toEqual({
      score: 10,
    });
    expect(readScoreRow(row4, fillsFor(row4, { half: true }), 4)).toEqual({
      score: 0.5,
    });
    expect(readScoreRow(row4, fillsFor(row4, { ones: 0 }), 4)).toEqual({
      score: 0,
    });
  });

  it('reads nothing marked as ungraded', () => {
    expect(readScoreRow(row4, fillsFor(row4, {}), 4)).toEqual({ score: null });
  });

  it('doubts two marks in one segment', () => {
    const fills = fillsFor(row4, { ones: 2 });
    fills[
      scoreBubbles(row4).findIndex((b) => b.segment === 'ones' && b.value === 3)
    ] = MARK;
    expect(readScoreRow(row4, fills, 4)).toEqual({
      score: null,
      doubt: 'multiple',
    });
  });

  it('doubts a faint mark', () => {
    const fills = fillsFor(row4, {});
    const faint = (READER_THRESHOLDS.faint + READER_THRESHOLDS.mark) / 2;
    fills[2] = faint;
    expect(readScoreRow(row4, fills, 4)).toEqual({
      score: null,
      doubt: 'unclear',
    });
  });

  it('doubts a score over the points', () => {
    expect(
      readScoreRow(row4, fillsFor(row4, { ones: 4, half: true }), 4)
    ).toEqual({
      score: null,
      doubt: 'over-max',
    });
  });

  it('reads a wrapped row', () => {
    const row = rowFor(12, 58);
    expect(row.wrap).toBe(6);
    expect(
      readScoreRow(row, fillsFor(row, { tens: 10, ones: 2, half: true }), 12)
    ).toEqual({
      score: null,
      doubt: 'over-max',
    });
    expect(
      readScoreRow(row, fillsFor(row, { tens: 10, ones: 1, half: true }), 12)
    ).toEqual({
      score: 11.5,
    });
  });
});

describe('isValidPaperScore', () => {
  it('accepts halves within the points only', () => {
    expect(isValidPaperScore(0, 4)).toBe(true);
    expect(isValidPaperScore(3.5, 4)).toBe(true);
    expect(isValidPaperScore(4, 4)).toBe(true);
    expect(isValidPaperScore(4.5, 4)).toBe(false);
    expect(isValidPaperScore(-0.5, 4)).toBe(false);
    expect(isValidPaperScore(1.25, 4)).toBe(false);
    expect(isValidPaperScore('3', 4)).toBe(false);
    expect(isValidPaperScore(NaN, 4)).toBe(false);
  });
});
