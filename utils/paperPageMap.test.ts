import { describe, expect, it } from 'vitest';
import type { PaperBoxSize, PaperGrid, PaperPageMap } from '@/types';
import {
  isStimulusFreePage,
  mcItemsOf,
  ownPageLines,
  planPaperPages,
  promptHeaderRows,
  questionSlotLines,
  questionSlotsFor,
  writtenItemsOf,
  writtenRectsOf,
  writtenRuleYsMm,
  type PaperSheetEntry,
  type PlanPaperPagesResult,
} from './paperPageMap';
import { SCORE_GAP_ABOVE_MM, scoreBubbles } from './paperScoreRow';
import {
  CORNER_WINDOW_FRACTION,
  FOOTER_RECT_MM,
  HEADER_RECT_MM,
  MARKER_CELL_COUNT,
  MAX_CHOICE_COUNT,
  PAGE_HEIGHT_MM,
  PROMPT_MAX_ROWS,
  PROMPT_MAX_ROWS_WITH_STIMULUS,
  QUESTION_GRID_BOTTOM_MM,
  QUESTION_GRID_TOP_MM,
  QUESTION_ROW_GAP_MM,
  QUESTION_STEM_H_MM,
  PAGE_WIDTH_MM,
  STIMULUS_RECT_MM,
  OWN_PAGE_TOP_MM,
  WRITTEN_HEADER_ROWS_NUMBER_ONLY,
  WRITTEN_HEADER_ROWS_WITH_STEM,
  bubbleRectAtOriginMm,
  bubbleRectMm,
  cornerWindowsMm,
  markerCellRectMm,
  mcRowOriginMm,
  questionsPerPage,
  type RectMm,
} from './paperSheetLayout';
import { MAX_SHEET_PAGE as MAX_PAGE } from './paperSheetMarker';
import { READER_THRESHOLDS } from './paperSheetReader';
import { paperBoxLines } from './paperWritten';

const overlaps = (a: RectMm, b: RectMm): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const mc = (n: number): PaperSheetEntry => ({
  kind: 'mc',
  questionId: `q${n}`,
  label: String(n),
});
const wr = (n: number, size: PaperBoxSize): PaperSheetEntry => ({
  kind: 'written',
  questionId: `q${n}`,
  label: String(n),
  size,
});

/** Entries numbered 1..n in order; `written` maps a number to its box size. */
const sheet = (
  n: number,
  written: Record<number, PaperBoxSize> = {}
): PaperSheetEntry[] =>
  Array.from({ length: n }, (_, i) =>
    written[i + 1] ? wr(i + 1, written[i + 1]) : mc(i + 1)
  );

const mapsOf = (result: PlanPaperPagesResult): PaperPageMap[] => {
  if (!result.ok) throw new Error(`refused: ${result.pageCount} pages`);
  return result.pageMaps;
};

const plan = (
  entries: PaperSheetEntry[],
  grid: PaperGrid,
  stems = true
): PaperPageMap[] => mapsOf(planPaperPages({ entries, grid, stems }));

const GRIDS: PaperGrid[] = [2, 1, 'questions'];

/** Every bubble and written rect a page prints, for overlap checks. */
const itemRects = (map: PaperPageMap): RectMm[] => [
  ...mcItemsOf(map).flatMap((m) =>
    Array.from({ length: MAX_CHOICE_COUNT }, (_, c) =>
      bubbleRectAtOriginMm(m.originMm, c, map.grid)
    )
  ),
  ...writtenRectsOf(map),
];

const MARKER_RECT: RectMm = (() => {
  const first = markerCellRectMm(0);
  const last = markerCellRectMm(MARKER_CELL_COUNT - 1);
  return {
    x: first.x,
    y: first.y,
    w: last.x + last.w - first.x,
    h: last.y + last.h - first.y,
  };
})();

/** Seeded so a failure reproduces. */
function randomSheet(seed: number): PaperSheetEntry[] {
  let s = seed;
  const rand = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
  const sizes: PaperBoxSize[] = ['S', 'M', 'L', 'full'];
  const n = 1 + Math.floor(rand() * 60);
  return Array.from({ length: n }, (_, i) =>
    rand() < 0.3 ? wr(i + 1, sizes[Math.floor(rand() * 4)]) : mc(i + 1)
  );
}

describe('planPaperPages geometry', () => {
  it('pins the corner windows to the reader', () => {
    expect(CORNER_WINDOW_FRACTION).toBe(
      READER_THRESHOLDS.registrationSearchFraction
    );
  });

  for (const grid of GRIDS) {
    for (const stems of [true, false]) {
      it(`keeps every page clear on grid ${grid}${stems ? '' : ', number-only'}`, () => {
        for (let seed = 1; seed <= 25; seed += 1) {
          const entries = randomSheet(seed);
          const maps = plan(entries, grid, stems);
          const placed = maps.flatMap((m) => m.items.map((i) => i.questionId));
          // Every entry placed exactly once, in test order.
          expect(placed).toEqual(entries.map((e) => e.questionId));
          maps.forEach((map, index) => {
            expect(map.page).toBe(index + 1);
            expect(map.grid).toBe(grid);
            const rects = itemRects(map);
            const clash: string[] = [];
            const forbidden: [string, RectMm][] = [
              ...cornerWindowsMm().map((w, n): [string, RectMm] => [
                `corner ${n}`,
                w,
              ]),
              ['header', HEADER_RECT_MM],
              ['footer', FOOTER_RECT_MM],
              ['marker', MARKER_RECT],
              ...(grid === 1 && !isStimulusFreePage(map)
                ? [['stimulus', STIMULUS_RECT_MM] as [string, RectMm]]
                : []),
            ];
            rects.forEach((r, a) => {
              if (
                r.x < 0 ||
                r.x + r.w > PAGE_WIDTH_MM ||
                r.y + r.h > PAGE_HEIGHT_MM
              )
                clash.push(`off page ${JSON.stringify(r)}`);
              for (const [name, f] of forbidden)
                if (overlaps(r, f)) clash.push(`${name} ${JSON.stringify(r)}`);
              for (let b = a + 1; b < rects.length; b += 1)
                if (overlaps(r, rects[b]))
                  clash.push(`overlap ${JSON.stringify([r, rects[b]])}`);
            });
            expect(clash).toEqual([]);
            for (const w of writtenItemsOf(map)) {
              // The header sits directly above its box, and the box is ruled throughout.
              expect(w.headerMm.y + w.headerMm.h).toBeLessThanOrEqual(
                w.boxMm.y
              );
              expect(w.boxMm.h).toBe(w.lines * 8);
              expect(writtenRuleYsMm(w).at(-1)).toBe(w.boxMm.y + w.boxMm.h);
            }
          });
        }
      });
    }
  }

  it('numbers MC rows 0..n-1 across the sheet, in order', () => {
    for (const grid of GRIDS) {
      const maps = plan(sheet(40, { 3: 'S', 9: 'M', 20: 'L' }), grid);
      const rows = maps.flatMap(mcItemsOf).map((m) => m.sheetRow);
      expect(rows).toEqual(Array.from({ length: 37 }, (_, i) => i));
    }
  });
});

describe('planPaperPages packing', () => {
  it('matches the arithmetic layout when nothing is written', () => {
    for (const grid of [2, 1] as const) {
      const perPage = questionsPerPage(grid);
      const maps = plan(sheet(perPage * 2 + 3), grid);
      expect(maps).toHaveLength(3);
      maps.flatMap(mcItemsOf).forEach((item) => {
        const k = item.sheetRow;
        expect(item.label).toBe(String(k + 1));
        const page = Math.floor(k / perPage) + 1;
        expect(maps[page - 1].items).toContain(item);
        const index = k % perPage;
        expect(item.originMm).toEqual(mcRowOriginMm(index, grid));
        for (let c = 0; c < MAX_CHOICE_COUNT; c += 1) {
          expect(bubbleRectAtOriginMm(item.originMm, c, grid)).toEqual(
            bubbleRectMm(index, c, grid)
          );
        }
      });
    }
  });

  it('plans one empty page for an empty sheet', () => {
    expect(plan([], 2)).toEqual([{ page: 1, grid: 2, items: [] }]);
  });

  it('skips written numbers in the bubble labels', () => {
    const maps = plan(sheet(9, { 7: 'S' }), 2);
    expect(mcItemsOf(maps[0]).map((m) => m.label)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '8',
      '9',
    ]);
    expect(writtenItemsOf(maps[0]).map((w) => w.label)).toEqual(['7']);
  });

  it('splits a run before a box into balanced columns, then puts the box below', () => {
    const [page] = plan(sheet(7, { 7: 'M' }), 2);
    const rows = mcItemsOf(page);
    expect(rows.map((r) => r.originMm.x)).toEqual([24, 24, 24, 116, 116, 116]);
    expect(rows.map((r) => r.originMm.y)).toEqual([58, 66, 74, 58, 66, 74]);
    const [box] = writtenItemsOf(page);
    // One empty row between the last bubbles and the box's header.
    expect(box.headerMm.y).toBe(90);
    expect(box.lines).toBe(paperBoxLines('M'));
  });

  it('starts both columns below a box for the run after it', () => {
    const [page] = plan(sheet(4, { 1: 'S' }), 2, false);
    const [box] = writtenItemsOf(page);
    const rows = mcItemsOf(page);
    const below = box.boxMm.y + box.boxMm.h;
    for (const r of rows) expect(r.originMm.y).toBeGreaterThan(below);
    // Header row, three lines, then one empty row.
    expect(rows[0].originMm.y).toBe(58 + (1 + 3 + 1) * 8);
  });

  it('never splits a box: one that does not fit starts the next page', () => {
    // 45 rows fill rows 0..22 of a two-column page; an L box needs 14.
    const maps = plan(sheet(46, { 46: 'L' }), 2);
    expect(maps).toHaveLength(2);
    expect(writtenItemsOf(maps[0])).toHaveLength(0);
    const [box] = writtenItemsOf(maps[1]);
    expect(box.headerMm.y).toBe(58);
  });

  it('continues a long run across pages without splitting the box after it', () => {
    const maps = plan(sheet(61, { 61: 'M' }), 2);
    expect(mcItemsOf(maps[0])).toHaveLength(50);
    expect(mcItemsOf(maps[1])).toHaveLength(10);
    // Tail of 10 before a box: five rows a column.
    expect(mcItemsOf(maps[1]).filter((r) => r.originMm.x === 24)).toHaveLength(
      5
    );
    expect(writtenItemsOf(maps[1])[0].headerMm.y).toBe(58 + 6 * 8);
  });

  it('gives a Full box its own page, with nothing after it on that page', () => {
    for (const grid of GRIDS) {
      const maps = plan(sheet(5, { 3: 'full' }), grid);
      expect(maps).toHaveLength(3);
      expect(maps[1].items).toHaveLength(1);
      const [full] = writtenItemsOf(maps[1]);
      expect(full.questionId).toBe('q3');
      expect(full.lines).toBe(ownPageLines(WRITTEN_HEADER_ROWS_WITH_STEM));
      expect(isStimulusFreePage(maps[1])).toBe(true);
      expect(mcItemsOf(maps[2]).map((m) => m.label)).toEqual(['4', '5']);
    }
  });

  it('runs a multi-page box onto continued pages of its own, then carries on', () => {
    for (const grid of GRIDS) {
      const maps = plan(sheet(5, { 3: 'pages-3' }), grid);
      expect(maps).toHaveLength(5);
      const boxes = maps.slice(1, 4).map((m) => {
        expect(m.items).toHaveLength(1);
        return writtenItemsOf(m)[0];
      });
      expect(boxes.map((b) => b.questionId)).toEqual(['q3', 'q3', 'q3']);
      expect(boxes.map((b) => !!b.continued)).toEqual([false, true, true]);
      const rest = ownPageLines(WRITTEN_HEADER_ROWS_NUMBER_ONLY);
      expect(boxes.map((b) => b.lines)).toEqual([
        ownPageLines(WRITTEN_HEADER_ROWS_WITH_STEM),
        rest,
        rest,
      ]);
      expect(mcItemsOf(maps[4]).map((m) => m.label)).toEqual(['4', '5']);
    }
  });

  it('runs a prompted multi-page box onto continued pages after its prompt page', () => {
    const maps = mapsOf(
      planPaperPages({
        entries: [wr(1, 'pages-2')],
        grid: 2,
        stems: true,
        promptRows: { q1: 6 },
      })
    );
    expect(maps).toHaveLength(2);
    expect(writtenItemsOf(maps[1])[0]).toMatchObject({
      questionId: 'q1',
      continued: true,
      lines: ownPageLines(WRITTEN_HEADER_ROWS_NUMBER_ONLY),
    });
  });

  it('keeps boxes in the left column on stimulus sheets, and promotes L to its own page', () => {
    const maps = plan(sheet(4, { 2: 'M', 4: 'L' }), 1);
    const [m] = writtenItemsOf(maps[0]);
    expect(m.boxMm.x + m.boxMm.w).toBeLessThan(STIMULUS_RECT_MM.x);
    expect(isStimulusFreePage(maps[0])).toBe(false);
    expect(maps).toHaveLength(2);
    expect(isStimulusFreePage(maps[1])).toBe(true);
    expect(writtenItemsOf(maps[1])[0].lines).toBe(paperBoxLines('L'));
  });

  it('pushes a stimulus-sheet box past the bottom corner window onto the next page', () => {
    // 16 rows leave 9, enough rows for a header and 6 lines but not above the corner window.
    const maps = plan(sheet(17, { 17: 'M' }), 1);
    expect(maps).toHaveLength(2);
    expect(writtenItemsOf(maps[1])[0].headerMm.y).toBe(58);
  });

  it('fills whole question-text slots with ruled lines', () => {
    expect([1, 2, 3].map(questionSlotLines)).toEqual([3, 8, 13]);
    expect(questionSlotsFor('S')).toBe(1);
    expect(questionSlotsFor('M')).toBe(2);
    expect(questionSlotsFor('L')).toBe(3);
    const [page, next] = plan(sheet(4, { 2: 'M', 4: 'L' }), 'questions');
    const [m] = writtenItemsOf(page);
    expect(m.lines).toBe(8);
    // Full-stem row, gap, then the M box's header.
    expect(m.headerMm.y).toBe(QUESTION_GRID_TOP_MM + 41 + QUESTION_ROW_GAP_MM);
    expect(mcItemsOf(page)).toHaveLength(2);
    // The L box no longer fits under the M box and row 3.
    expect(writtenItemsOf(next)[0].headerMm.y).toBe(QUESTION_GRID_TOP_MM);
  });

  it('sizes each question-text row to its stem and leaves the same gap after every row', () => {
    const entries = sheet(24);
    const stemLines = Object.fromEntries(
      entries.map((e, i) => [e.questionId, (i % 3) + 1])
    );
    for (const choiceCount of [2, 4, 5]) {
      const maps = mapsOf(
        planPaperPages({
          entries,
          grid: 'questions',
          stems: true,
          choiceCount,
          stemLines,
        })
      );
      for (const map of maps) {
        const rows = mcItemsOf(map);
        const stemTop = (r: (typeof rows)[number]): number =>
          r.originMm.y + QUESTION_STEM_H_MM - stemLines[r.questionId] * 3.6;
        const lastBubble = (r: (typeof rows)[number]): RectMm =>
          bubbleRectAtOriginMm(r.originMm, choiceCount - 1, 'questions');
        expect(stemTop(rows[0])).toBeCloseTo(QUESTION_GRID_TOP_MM);
        rows.forEach((r, k) => {
          const b = lastBubble(r);
          expect(b.y + b.h).toBeLessThanOrEqual(QUESTION_GRID_BOTTOM_MM);
          if (k > 0) {
            const prev = lastBubble(rows[k - 1]);
            expect(stemTop(r) - (prev.y + prev.h)).toBeCloseTo(
              QUESTION_ROW_GAP_MM
            );
          }
        });
      }
    }
  });

  it('assumes a full stem for a question with no measured lines', () => {
    const maps = plan(sheet(8), 'questions');
    // 41 mm rows with 5 mm gaps: four to a page.
    expect(maps.map((m) => m.items.length)).toEqual([4, 4]);
    expect(mcItemsOf(maps[0])[1].originMm.y).toBe(QUESTION_GRID_TOP_MM + 46);
  });

  it('fits more short questions on a page than the fixed grid did', () => {
    const entries = sheet(12);
    const stemLines = Object.fromEntries(entries.map((e) => [e.questionId, 1]));
    const maps = mapsOf(
      planPaperPages({
        entries,
        grid: 'questions',
        stems: true,
        choiceCount: 4,
        stemLines,
      })
    );
    expect(maps[0].items.length).toBeGreaterThan(5);
  });

  it('pins the question-text bottom to where the fifth fixed row ended', () => {
    const b = bubbleRectMm(4, MAX_CHOICE_COUNT - 1, 'questions');
    expect(b.y + b.h).toBe(QUESTION_GRID_BOTTOM_MM);
  });

  it('refuses a sheet past the marker page limit', () => {
    const fits = planPaperPages({
      entries: sheet(
        MAX_PAGE,
        Object.fromEntries(
          Array.from({ length: MAX_PAGE }, (_, i) => [i + 1, 'full' as const])
        )
      ),
      grid: 2,
      stems: true,
    });
    expect(fits.ok).toBe(true);
    const tooMany = planPaperPages({
      entries: sheet(
        MAX_PAGE + 1,
        Object.fromEntries(
          Array.from({ length: MAX_PAGE + 1 }, (_, i) => [
            i + 1,
            'full' as const,
          ])
        )
      ),
      grid: 2,
      stems: true,
    });
    expect(tooMany).toEqual({
      ok: false,
      reason: 'too-many-pages',
      pageCount: MAX_PAGE + 1,
    });
  });
});

describe('custom box sizes and prompts on the box page', () => {
  it('rules a custom line count, and gives a page-tall one its own page', () => {
    const maps = plan(sheet(3, { 2: 15 }), 2);
    expect(writtenItemsOf(maps[0])[0].lines).toBe(15);
    const tall = plan(sheet(3, { 2: 24 }), 2);
    expect(tall).toHaveLength(3);
    expect(writtenItemsOf(tall[1])[0].lines).toBe(
      ownPageLines(WRITTEN_HEADER_ROWS_WITH_STEM)
    );
  });

  it.each(GRIDS)(
    'puts a prompt above its box on one page on grid %s',
    (grid) => {
      const maps = mapsOf(
        planPaperPages({
          entries: sheet(3, { 2: 'full' }),
          grid,
          stems: true,
          promptRows: { q2: 6 },
        })
      );
      expect(maps).toHaveLength(3);
      const [box] = writtenItemsOf(maps[1]);
      expect(maps[1].items).toHaveLength(1);
      expect(box.headerMm.y).toBe(OWN_PAGE_TOP_MM);
      expect(box.headerMm.h).toBe(6 * 8 - 3);
      expect(box.boxMm.y).toBe(OWN_PAGE_TOP_MM + 6 * 8 - 3);
      // A 1 page box takes every row the prompt leaves.
      expect(box.lines).toBe(ownPageLines(6));
    }
  );

  it('keeps a short box short under a prompt, and caps a long prompt', () => {
    const short = mapsOf(
      planPaperPages({
        entries: [wr(1, 'S')],
        grid: 2,
        stems: true,
        promptRows: { q1: 6 },
      })
    );
    expect(writtenItemsOf(short[0])[0].lines).toBe(3);
    const long = mapsOf(
      planPaperPages({
        entries: [wr(1, 'full')],
        grid: 2,
        stems: true,
        promptRows: { q1: 40 },
      })
    );
    expect(writtenItemsOf(long[0])[0].lines).toBe(
      ownPageLines(PROMPT_MAX_ROWS_WITH_STIMULUS)
    );
  });

  it('sizes a prompt header from its text and figures', () => {
    expect(promptHeaderRows('Short prompt', 0, false)).toBe(2);
    const long = 'word '.repeat(120);
    expect(promptHeaderRows(long, 0, false)).toBeGreaterThan(2);
    // Figures need room of their own even beside a short prompt.
    expect(promptHeaderRows('Short prompt', 1, false)).toBe(8);
    expect(promptHeaderRows('word '.repeat(2000), 0, true)).toBe(
      PROMPT_MAX_ROWS
    );
  });
});

describe('planPaperPages score rows', () => {
  const scored = (
    n: number,
    size: PaperBoxSize,
    points: number
  ): PaperSheetEntry => ({
    kind: 'written',
    questionId: `w${n}`,
    label: String(n),
    size,
    points,
  });
  const plan = (
    entries: PaperSheetEntry[],
    grid: PaperGrid
  ): PaperPageMap[] => {
    const result = planPaperPages({ entries, grid, stems: true });
    if (!result.ok) throw new Error('expected a layout');
    return result.pageMaps;
  };
  const unscored = (entries: PaperSheetEntry[]): PaperSheetEntry[] =>
    entries.map((e) => {
      if (e.kind !== 'written') return e;
      const { points: _points, ...rest } = e;
      return rest;
    });
  const SHEET: PaperSheetEntry[] = [
    scored(1, 'S', 4),
    scored(2, 'M', 12),
    scored(3, 'L', 2.5),
    scored(4, 'full', 20),
    scored(5, 'pages-2', 10),
  ];

  for (const grid of [1, 2, 'questions'] as PaperGrid[]) {
    it(`takes the row out of each box, so nothing else moves (grid ${grid})`, () => {
      const withRows = plan(SHEET, grid);
      const without = plan(unscored(SHEET), grid);
      expect(withRows.length).toBe(without.length);
      withRows.forEach((map, p) => {
        writtenItemsOf(map).forEach((item, i) => {
          const before = writtenItemsOf(without[p])[i];
          expect(item.headerMm).toEqual(before.headerMm);
          expect(item.boxMm.y).toBe(before.boxMm.y);
          if (!item.score) {
            expect(item.boxMm).toEqual(before.boxMm);
            return;
          }
          const bubbles = scoreBubbles(item.score);
          const bottom = Math.max(...bubbles.map((b) => b.centerMm.y)) + 2.5;
          // The row sits clear of the crop margin and inside the box's old footprint.
          expect(item.score.originMm.y - (item.boxMm.y + item.boxMm.h)).toBe(
            SCORE_GAP_ABOVE_MM
          );
          expect(bottom).toBeLessThanOrEqual(
            before.boxMm.y + before.boxMm.h + 1e-9
          );
          const right = Math.max(...bubbles.map((b) => b.centerMm.x)) + 2.5;
          expect(right).toBeLessThanOrEqual(item.boxMm.x + item.boxMm.w);
        });
      });
    });
  }

  it('prints the row only under the last page of a multi-page answer', () => {
    const maps = plan([scored(1, 'pages-3', 6)], 2);
    const items = maps.flatMap((m) => writtenItemsOf(m));
    expect(items.map((i) => !!i.score)).toEqual([false, false, true]);
  });

  it('carries the points and sizes the row to them', () => {
    const [item] = writtenItemsOf(plan([scored(1, 'M', 12)], 2)[0]);
    expect(item.score).toMatchObject({ tens: 1, ones: 10, points: 12 });
    expect(item.score?.wrap).toBeUndefined();
  });

  it('wraps the row in a one-column box', () => {
    const [item] = writtenItemsOf(plan([scored(1, 'M', 12)], 1)[0]);
    expect(item.score?.wrap).toBeGreaterThan(0);
  });

  it('prints no row over 99 points or when the box has no line to spare', () => {
    const [big] = writtenItemsOf(plan([scored(1, 'M', 100)], 2)[0]);
    expect(big.score).toBeUndefined();
    const [tiny] = writtenItemsOf(plan([scored(1, 1, 4)], 2)[0]);
    expect(tiny.score).toBeUndefined();
    expect(tiny.lines).toBe(1);
  });
});
