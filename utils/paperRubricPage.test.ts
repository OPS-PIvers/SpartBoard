import { describe, expect, it } from 'vitest';
import type { PaperPageMap, Rubric, RubricCriterion } from '@/types';
import {
  LANDSCAPE_FOOTER_RECT_MM,
  LANDSCAPE_HEADER_RECT_MM,
  LANDSCAPE_HEIGHT_MM,
  LANDSCAPE_MARKER_ORIGIN_MM,
  LANDSCAPE_WIDTH_MM,
  RUBRIC_BUBBLE_MM,
  RUBRIC_TABLE_RECT_MM,
  RUBRIC_TEXT_PT,
  isPrintedRubricLevel,
  landscapeCornerWindowsMm,
  landscapeMarkerCellRectMm,
  landscapeToPortraitMm,
  planRubricPages,
  readRubricCriterion,
  rubricBubbleRectMm,
  rubricTextLines,
  sharedLevelLabels,
} from './paperRubricPage';
import {
  MARKER_CELL_COUNT,
  PAGE_HEIGHT_MM,
  PAGE_WIDTH_MM,
  REGISTRATION_MARK_CENTERS_MM,
  markerCellRectMm,
  type RectMm,
} from './paperSheetLayout';

const LABELS = ['Below', 'Approaching', 'Meets', 'Exceeds'];

function criterion(
  id: string,
  points: number[],
  description = 'Clear and complete work with evidence.',
  labels = LABELS
): RubricCriterion {
  return {
    id,
    name: `Category ${id}`,
    description: 'What this category looks for.',
    levels: points.map((p, i) => ({
      id: `${id}-L${i}`,
      label: labels[i] ?? `Level ${i}`,
      points: p,
      description,
    })),
  };
}

const rubric = (criteria: RubricCriterion[]): Rubric =>
  ({
    id: 'r1',
    title: 'Dream home',
    criteria,
    createdAt: 0,
    updatedAt: 0,
  }) satisfies Rubric;

const inside = (outer: RectMm, inner: RectMm): boolean =>
  inner.x >= outer.x - 1e-9 &&
  inner.y >= outer.y - 1e-9 &&
  inner.x + inner.w <= outer.x + outer.w + 1e-9 &&
  inner.y + inner.h <= outer.y + outer.h + 1e-9;

const overlaps = (a: RectMm, b: RectMm): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('landscape geometry', () => {
  it('puts a turned page’s corner marks exactly on the portrait marks', () => {
    const insets = [12, 12];
    const landscapeMarks = [
      { x: insets[0], y: insets[1] },
      { x: LANDSCAPE_WIDTH_MM - 12, y: 12 },
      { x: 12, y: LANDSCAPE_HEIGHT_MM - 12 },
      { x: LANDSCAPE_WIDTH_MM - 12, y: LANDSCAPE_HEIGHT_MM - 12 },
    ];
    for (const turn of ['cw', 'ccw'] as const) {
      const mapped = landscapeMarks.map((p) => landscapeToPortraitMm(p, turn));
      for (const mark of REGISTRATION_MARK_CENTERS_MM) {
        expect(
          mapped.some(
            (m) =>
              Math.abs(m.x - mark.x) < 1e-9 && Math.abs(m.y - mark.y) < 1e-9
          )
        ).toBe(true);
      }
    }
  });

  it('maps the landscape page onto the portrait page', () => {
    for (const turn of ['cw', 'ccw'] as const) {
      for (const p of [
        { x: 0, y: 0 },
        { x: LANDSCAPE_WIDTH_MM, y: LANDSCAPE_HEIGHT_MM },
        { x: 100, y: 50 },
      ]) {
        const q = landscapeToPortraitMm(p, turn);
        expect(q.x).toBeGreaterThanOrEqual(-1e-9);
        expect(q.x).toBeLessThanOrEqual(PAGE_WIDTH_MM + 1e-9);
        expect(q.y).toBeGreaterThanOrEqual(-1e-9);
        expect(q.y).toBeLessThanOrEqual(PAGE_HEIGHT_MM + 1e-9);
      }
    }
    expect(landscapeToPortraitMm({ x: 0, y: 0 }, 'cw')).toEqual({
      x: PAGE_WIDTH_MM,
      y: 0,
    });
    expect(landscapeToPortraitMm({ x: 0, y: 0 }, 'ccw')).toEqual({
      x: 0,
      y: PAGE_HEIGHT_MM,
    });
  });

  it('keeps the marker in the top-right corner at the portrait inset', () => {
    const last = landscapeMarkerCellRectMm(MARKER_CELL_COUNT - 1);
    const portraitLast = markerCellRectMm(MARKER_CELL_COUNT - 1);
    expect(LANDSCAPE_WIDTH_MM - (last.x + last.w)).toBeCloseTo(
      PAGE_WIDTH_MM - (portraitLast.x + portraitLast.w)
    );
    expect(LANDSCAPE_MARKER_ORIGIN_MM.y).toBe(markerCellRectMm(0).y);
    expect(() => landscapeMarkerCellRectMm(MARKER_CELL_COUNT)).toThrow();
    expect(
      LANDSCAPE_HEADER_RECT_MM.x + LANDSCAPE_HEADER_RECT_MM.w
    ).toBeLessThan(LANDSCAPE_MARKER_ORIGIN_MM.x);
  });

  it('keeps the table and footer clear of the corner windows', () => {
    for (const w of landscapeCornerWindowsMm()) {
      expect(overlaps(w, RUBRIC_TABLE_RECT_MM)).toBe(false);
      expect(overlaps(w, LANDSCAPE_FOOTER_RECT_MM)).toBe(false);
    }
  });
});

describe('rubricTextLines', () => {
  it('counts nothing for empty text and wraps long text', () => {
    expect(rubricTextLines('', 40, 9)).toBe(0);
    expect(rubricTextLines(undefined, 40, 9)).toBe(0);
    expect(rubricTextLines('Short.', 40, 9)).toBe(1);
    const long = 'word '.repeat(60);
    expect(rubricTextLines(long, 40, 9)).toBeGreaterThan(5);
    expect(rubricTextLines(long, 40, 9)).toBeGreaterThan(
      rubricTextLines(long, 80, 9)
    );
  });

  it('counts each paragraph and breaks an unbroken word', () => {
    expect(rubricTextLines('one\ntwo\nthree', 40, 9)).toBe(3);
    expect(rubricTextLines('x'.repeat(100), 20, 9)).toBeGreaterThan(1);
  });
});

describe('sharedLevelLabels', () => {
  it('returns labels only when every row matches', () => {
    const a = criterion('a', [0, 1, 2, 3]).levels;
    const b = criterion('b', [0, 2, 4, 6]).levels;
    expect(sharedLevelLabels([a, b])).toEqual(LABELS);
    const c = criterion('c', [0, 1, 2], 'x', ['One', 'Two', 'Three']).levels;
    expect(sharedLevelLabels([a, c])).toBeNull();
    expect(sharedLevelLabels([])).toBeNull();
  });
});

describe('planRubricPages', () => {
  const base = {
    questionId: 'q1',
    label: '3',
    order: 'high-first' as const,
  };

  it('lays a four-category rubric on one page with a bubble in each cell’s bottom-right', () => {
    const pages = planRubricPages({
      ...base,
      rubric: rubric([
        criterion('a', [0, 2, 3, 4]),
        criterion('b', [0, 5, 8, 10]),
        criterion('c', [0, 3, 5, 6]),
        criterion('d', [0, 2, 4, 5]),
      ]),
    });
    expect(pages).toHaveLength(1);
    const page = pages[0];
    expect(page.textPt).toBe(RUBRIC_TEXT_PT[0]);
    expect(page.continued).toBeUndefined();
    expect(inside(RUBRIC_TABLE_RECT_MM, page.tableMm)).toBe(true);
    expect(page.criteria.map((c) => c.criterionId)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    // High first: the left cell is the top level.
    expect(page.criteria[1].levels.map((l) => l.points)).toEqual([10, 8, 5, 0]);
    for (const c of page.criteria) {
      for (const l of c.levels) {
        expect(l.cellMm).toBeDefined();
        const cell = l.cellMm as RectMm;
        const bubble = rubricBubbleRectMm(l);
        expect(inside(cell, bubble)).toBe(true);
        // Bottom-right: within a bubble and a half of the cell's right and bottom edges.
        expect(cell.x + cell.w - (bubble.x + bubble.w)).toBeLessThan(
          RUBRIC_BUBBLE_MM / 2
        );
        expect(cell.y + cell.h - (bubble.y + bubble.h)).toBeLessThan(
          RUBRIC_BUBBLE_MM / 2
        );
        for (const w of landscapeCornerWindowsMm())
          expect(overlaps(w, bubble)).toBe(false);
      }
    }
    // Rows stack with no gaps under the header.
    let y = page.tableMm.y + page.headerMm;
    for (const c of page.criteria) {
      expect(c.rowMm.y).toBeCloseTo(y);
      y += c.rowMm.h;
    }
  });

  it('orders levels low first when asked', () => {
    const [page] = planRubricPages({
      ...base,
      order: 'low-first',
      rubric: rubric([criterion('a', [0, 2, 3, 4])]),
    });
    expect(page.criteria[0].levels.map((l) => l.points)).toEqual([0, 2, 3, 4]);
  });

  it('shrinks text before splitting, then splits between categories with the header repeated', () => {
    const wordy = 'Detailed descriptor text that runs long. '.repeat(3);
    const some = Array.from({ length: 4 }, (_, i) =>
      criterion(`m${i}`, [0, 1, 2, 3], wordy)
    );
    const shrunk = planRubricPages({ ...base, rubric: rubric(some) });
    expect(shrunk).toHaveLength(1);
    expect(shrunk[0].textPt).toBeLessThan(RUBRIC_TEXT_PT[0]);

    const many = Array.from({ length: 12 }, (_, i) =>
      criterion(`n${i}`, [0, 1, 2, 3], wordy)
    );
    const split = planRubricPages({ ...base, rubric: rubric(many) });
    expect(split.length).toBeGreaterThan(1);
    expect(split[0].continued).toBeUndefined();
    expect(split.slice(1).every((p) => p.continued)).toBe(true);
    expect(split.flatMap((p) => p.criteria.map((c) => c.criterionId))).toEqual(
      many.map((c) => c.id)
    );
    for (const p of split) {
      expect(p.textPt).toBe(RUBRIC_TEXT_PT[RUBRIC_TEXT_PT.length - 1]);
      expect(inside(RUBRIC_TABLE_RECT_MM, p.tableMm)).toBe(true);
      expect(p.headerMm).toBe(split[0].headerMm);
    }
  });

  it('clips one category taller than a page to the page', () => {
    const huge = 'Very long descriptor. '.repeat(200);
    const pages = planRubricPages({
      ...base,
      rubric: rubric([criterion('a', [0, 1, 2, 3], huge)]),
    });
    expect(pages).toHaveLength(1);
    expect(inside(RUBRIC_TABLE_RECT_MM, pages[0].tableMm)).toBe(true);
  });

  it('prints a guide row’s points as bubbles side by side in one cell', () => {
    const guide: RubricCriterion = {
      id: 'g',
      name: 'Thesis',
      description: 'Responds to the prompt with a defensible thesis.',
      levels: [0, 1, 2].map((p) => ({
        id: `g${p}`,
        label: `${p} of 2`,
        points: p,
      })),
      guide: { examples: [] },
    };
    const [page] = planRubricPages({ ...base, rubric: rubric([guide]) });
    const row = page.criteria[0];
    expect(row.levels.map((l) => l.points)).toEqual([2, 1, 0]);
    expect(row.levels.every((l) => l.cellMm === undefined)).toBe(true);
    const ys = new Set(row.levels.map((l) => l.centerMm.y));
    expect(ys.size).toBe(1);
    const xs = row.levels.map((l) => l.centerMm.x);
    expect(xs[1] - xs[0]).toBeGreaterThan(RUBRIC_BUBBLE_MM);
    for (const l of row.levels)
      expect(inside(row.rowMm, rubricBubbleRectMm(l))).toBe(true);
  });

  it('handles categories with different level counts', () => {
    const [page] = planRubricPages({
      ...base,
      rubric: rubric([
        criterion('a', [0, 1, 2, 3, 4, 5], 'x', ['A', 'B', 'C', 'D', 'E', 'F']),
        criterion('b', [0, 2], 'x', ['No', 'Yes']),
      ]),
    });
    expect(page.criteria[0].levels).toHaveLength(6);
    expect(page.criteria[1].levels).toHaveLength(2);
    const width = page.criteria[0].levels[0].cellMm?.w;
    expect(page.criteria[1].levels[0].cellMm?.w).toBe(width);
  });
});

describe('readRubricCriterion', () => {
  const [page] = planRubricPages({
    questionId: 'q1',
    label: '1',
    order: 'high-first',
    rubric: rubric([criterion('a', [0, 1, 2, 3])]),
  });
  const row = page.criteria[0];

  it('reads one clear mark as its level', () => {
    expect(readRubricCriterion(row, [0, 0.5, 0, 0])).toEqual({
      levelId: 'a-L2',
    });
  });

  it('reads a blank row as no level', () => {
    expect(readRubricCriterion(row, [0, 0, 0, 0])).toEqual({ levelId: null });
  });

  it('puts two marks or a faint mark in doubt', () => {
    expect(readRubricCriterion(row, [0.5, 0.5, 0, 0])).toEqual({
      levelId: null,
      doubt: 'multiple',
    });
    expect(readRubricCriterion(row, [0, 0.08, 0, 0])).toEqual({
      levelId: null,
      doubt: 'unclear',
    });
  });

  it('needs one fill per bubble', () => {
    expect(() => readRubricCriterion(row, [0, 0])).toThrow();
  });
});

describe('isPrintedRubricLevel', () => {
  const [item] = planRubricPages({
    questionId: 'q1',
    label: '1',
    order: 'high-first',
    rubric: rubric([criterion('a', [0, 1, 2, 3])]),
  });
  const map: PaperPageMap = {
    page: 3,
    grid: 2,
    orientation: 'landscape',
    items: [item],
  };

  it('accepts only a level the map printed for that question and category', () => {
    expect(isPrintedRubricLevel(map, 'q1', 'a', 'a-L1')).toBe(true);
    expect(isPrintedRubricLevel(map, 'q2', 'a', 'a-L1')).toBe(false);
    expect(isPrintedRubricLevel(map, 'q1', 'b', 'a-L1')).toBe(false);
    expect(isPrintedRubricLevel(map, 'q1', 'a', 'nope')).toBe(false);
    expect(isPrintedRubricLevel(undefined, 'q1', 'a', 'a-L1')).toBe(false);
  });
});
