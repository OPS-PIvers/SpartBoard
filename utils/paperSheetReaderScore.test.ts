import { describe, expect, it } from 'vitest';
import type { PaperPageItem, PaperPageMap } from '@/types';
import {
  paintSyntheticSheet,
  type SyntheticScoreMark,
  type SyntheticSheetOptions,
} from '@/tests/testHelpers/paperSheetRaster';
import { planPaperPages, type PaperSheetEntry } from './paperPageMap';
import type { PaperGrid } from './paperSheetLayout';
import { paperBatchTag } from './paperSheetMarker';
import { placeScoreRow, scoreBubbles, scoreRowLayout } from './paperScoreRow';
import {
  readPaperPage,
  type PageRead,
  type PageReadResult,
} from './paperSheetReader';

const TAG = paperBatchTag('batch-score');

const ok = (result: PageReadResult): PageRead => {
  if (result.status !== 'ok') throw new Error(`read failed: ${result.status}`);
  return result;
};

const mc = (n: number): PaperSheetEntry => ({
  kind: 'mc',
  questionId: `q${n}`,
  label: String(n),
});
const written = (n: number, size: 'S' | 'M' | 'L' = 'M'): PaperSheetEntry => ({
  kind: 'written',
  questionId: `q${n}`,
  label: String(n),
  size,
});

/** Plans the sheet, then puts a score row under each box as S1's planner will (D2, D3). */
const plan = (
  entries: PaperSheetEntry[],
  grid: PaperGrid,
  points: Record<string, number>
): PaperPageMap[] => {
  const result = planPaperPages({
    entries,
    grid,
    stems: true,
    choiceCount: 4,
    stemLines: Object.fromEntries(entries.map((e) => [e.questionId, 1])),
  });
  if (!result.ok) throw new Error('plan refused');
  return result.pageMaps.map((m) => ({
    ...m,
    items: m.items.map((item): PaperPageItem => {
      if (item.kind !== 'written' || !(item.questionId in points)) return item;
      const layout = scoreRowLayout(points[item.questionId], item.boxMm.w);
      if (!layout) return item;
      const boxMm = { ...item.boxMm, h: item.boxMm.h - layout.heightMm };
      return { ...item, boxMm, score: placeScoreRow(layout, boxMm) };
    }),
  }));
};

const read = (
  maps: PaperPageMap[],
  over: Partial<SyntheticSheetOptions> = {}
): PageRead => {
  const map = maps[0];
  return ok(
    readPaperPage(
      paintSyntheticSheet({
        marker: {
          batchTag: TAG,
          seat: 2,
          page: map.page,
          isKeySheet: false,
          readByMap: true,
        },
        questionCount: 0,
        choiceCount: 4,
        pageMap: map,
        printedLetters: true,
        ...over,
      }),
      {
        questionCount: 0,
        choiceCount: 4,
        columnsPerPage: map.grid,
        pageMaps: maps,
      }
    )
  );
};

const scoreOf = (result: PageRead, questionId: string) =>
  result.written.find((w) => w.questionId === questionId)?.score;

const ENTRIES = [mc(1), mc(2), written(3), mc(4), written(5)];
const POINTS = { q3: 4, q5: 25 };

describe('reading score bubbles from a scanned sheet', () => {
  it.each<PaperGrid>([2, 'questions', 1])(
    'reads bubbled scores back exactly on a %s grid',
    (grid) => {
      const maps = plan(ENTRIES, grid, POINTS);
      const marks: SyntheticScoreMark[] = [
        { questionId: 'q3', values: [3] },
        { questionId: 'q5', values: [20, 4, 0.5] },
      ];
      // Every page, so a box that moved to page 2 on a narrow grid is still read.
      const pages = maps.map((_, i) =>
        read(maps.slice(i).concat(maps.slice(0, i)), {
          scoreMarks: marks,
          ...(i === 0
            ? {
                marks: [{ row: 0, choice: 2 }],
                writing: [{ questionId: 'q3' }],
              }
            : { writing: [{ questionId: 'q3' }] }),
        })
      );
      const all = pages.flatMap((p) => p.written);
      const score = (id: string) => all.find((w) => w.questionId === id)?.score;
      expect(score('q3')).toEqual(expect.objectContaining({ value: 3 }));
      expect(score('q3')?.doubt).toBeUndefined();
      expect(score('q5')).toEqual(expect.objectContaining({ value: 24.5 }));
      expect(pages[0].rows[0].choice).toBe(2);
      expect(all.find((w) => w.questionId === 'q3')?.state).toBe('ink');
    }
  );

  it('reads a row with nothing marked as no score and no doubt', () => {
    const result = read(plan(ENTRIES, 2, POINTS));
    expect(scoreOf(result, 'q3')).toMatchObject({ value: null });
    expect(scoreOf(result, 'q3')?.doubt).toBeUndefined();
    const item = plan(ENTRIES, 2, POINTS)[0].items.find(
      (i) => i.kind === 'written' && i.questionId === 'q3'
    );
    if (item?.kind !== 'written' || !item.score) throw new Error('no row');
    expect(scoreOf(result, 'q3')?.fills).toHaveLength(
      scoreBubbles(item.score).length
    );
  });

  it('reads tens alone as tens plus zero, and .5 alone as 0.5', () => {
    const result = read(plan(ENTRIES, 2, POINTS), {
      scoreMarks: [
        { questionId: 'q5', values: [10] },
        { questionId: 'q3', values: [0.5] },
      ],
    });
    expect(scoreOf(result, 'q5')?.value).toBe(10);
    expect(scoreOf(result, 'q3')?.value).toBe(0.5);
  });

  it('puts two ones bubbles in doubt', () => {
    const result = read(plan(ENTRIES, 2, POINTS), {
      scoreMarks: [{ questionId: 'q3', values: [2, 3] }],
    });
    expect(scoreOf(result, 'q3')).toMatchObject({
      value: null,
      doubt: 'multiple',
    });
  });

  it('puts a faint mark in doubt', () => {
    const result = read(plan(ENTRIES, 2, POINTS), {
      scoreMarks: [{ questionId: 'q3', values: [2], density: 0.08 }],
    });
    expect(scoreOf(result, 'q3')).toMatchObject({
      value: null,
      doubt: 'unclear',
    });
  });

  it('reports an over-max score as read; assembly judges it against the points', () => {
    const result = read(plan(ENTRIES, 2, POINTS), {
      scoreMarks: [{ questionId: 'q5', values: [20, 9] }],
    });
    expect(scoreOf(result, 'q5')).toMatchObject({ value: 29 });
  });

  it('reads scores on a page fed upside down and a little crooked', () => {
    const result = read(plan(ENTRIES, 2, POINTS), {
      rotated: true,
      skewDeg: 0.6,
      offsetPx: { x: 18, y: 12 },
      noise: 0.0005,
      scoreMarks: [
        { questionId: 'q3', values: [4] },
        { questionId: 'q5', values: [20, 1] },
      ],
    });
    expect(result.rotated).toBe(true);
    expect(scoreOf(result, 'q3')?.value).toBe(4);
    expect(scoreOf(result, 'q5')?.value).toBe(21);
  });

  it('reads a wrapped row in a narrow box', () => {
    const maps = plan(ENTRIES, 2, { q3: 99, q5: 25 });
    const item = maps[0].items.find(
      (i) => i.kind === 'written' && i.questionId === 'q3'
    ) as Extract<PaperPageItem, { kind: 'written' }>;
    // Force a narrow row so the bubbles flow onto two lines (D3).
    const narrow = scoreRowLayout(99, 60);
    if (!narrow?.wrap) throw new Error('expected a wrapped row');
    const boxMm = { ...item.boxMm, h: item.boxMm.h - narrow.heightMm };
    const wrapped: PaperPageMap[] = [
      {
        ...maps[0],
        items: maps[0].items.map((i) =>
          i === item
            ? { ...item, boxMm, score: placeScoreRow(narrow, boxMm) }
            : i
        ),
      },
      ...maps.slice(1),
    ];
    const result = read(wrapped, {
      scoreMarks: [{ questionId: 'q3', values: [90, 9, 0.5] }],
    });
    expect(scoreOf(result, 'q3')?.value).toBe(99.5);
  });

  it('keeps the score read right under a box full of heavy writing', () => {
    const result = read(plan(ENTRIES, 2, POINTS), {
      writing: [
        {
          questionId: 'q3',
          density: 1,
          tone: 10,
          strokes: [{ x: 1, y: 1, w: 136, h: 20 }],
        },
      ],
      scoreMarks: [{ questionId: 'q3', values: [1] }],
    });
    expect(scoreOf(result, 'q3')).toMatchObject({ value: 1 });
    expect(scoreOf(result, 'q3')?.doubt).toBeUndefined();
  });

  it('reads no score on a box the map printed without a row', () => {
    const result = read(plan(ENTRIES, 2, {}));
    expect(result.written.every((w) => w.score === undefined)).toBe(true);
  });
});
