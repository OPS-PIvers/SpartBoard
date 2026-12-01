import { describe, expect, it } from 'vitest';
import type { PaperPageMap, Rubric, RubricCriterion } from '@/types';
import {
  paintSyntheticRubricPage,
  paintSyntheticSheet,
  type SyntheticRubricPageOptions,
} from '@/tests/testHelpers/paperSheetRaster';
import { planPaperPages } from './paperPageMap';
import {
  LANDSCAPE_HEIGHT_MM,
  LANDSCAPE_WIDTH_MM,
  planRubricPages,
} from './paperRubricPage';
import { paperBatchTag } from './paperSheetMarker';
import { PAPER_KEPT_PAGE_DPI } from './paperWritten';
import {
  applyAffine,
  readPaperPage,
  straightenPage,
  type PageRead,
  type PageReadResult,
} from './paperSheetReader';

const TAG = paperBatchTag('batch-rubric');

const ok = (result: PageReadResult): PageRead => {
  if (result.status !== 'ok') throw new Error(`read failed: ${result.status}`);
  return result;
};

const criterion = (id: string, points: number[]): RubricCriterion => ({
  id,
  name: `Category ${id}`,
  description: 'What this category looks for.',
  levels: points.map((p, i) => ({
    id: `${id}-L${i}`,
    label: ['Below', 'Approaching', 'Meets', 'Exceeds'][i] ?? `Level ${i}`,
    points: p,
    description: 'Clear and complete work with evidence.',
  })),
});

const RUBRIC: Rubric = {
  id: 'r1',
  title: 'Essay',
  criteria: [
    criterion('a', [1, 2, 3, 4]),
    criterion('b', [1, 2, 3, 4]),
    criterion('c', [1, 2, 3, 4]),
    {
      id: 'g',
      name: 'Conventions',
      description: 'Spelling, punctuation and grammar.',
      levels: [0, 1, 2, 3].map((p) => ({
        id: `g-${p}`,
        label: `${p}`,
        points: p,
      })),
      guide: { maxPoints: 3 } as never,
    },
  ],
  createdAt: 0,
  updatedAt: 0,
};

/** Page 1 an MC page, page 2 the rubric page. */
const maps = (): PaperPageMap[] => {
  const planned = planPaperPages({
    entries: [{ kind: 'mc', questionId: 'q1', label: '1' }],
    grid: 2,
    stems: false,
    choiceCount: 4,
  });
  if (!planned.ok) throw new Error('plan refused');
  const items = planRubricPages({
    questionId: 'w1',
    label: '2',
    rubric: RUBRIC,
    order: 'high-first',
  });
  expect(items).toHaveLength(1);
  return [
    ...planned.pageMaps,
    { page: 2, grid: 2, items, orientation: 'landscape' },
  ];
};

const paint = (opts: Partial<SyntheticRubricPageOptions> = {}) =>
  paintSyntheticRubricPage({
    marker: {
      batchTag: TAG,
      seat: 3,
      page: 2,
      isKeySheet: false,
      readByMap: true,
    },
    pageMap: maps()[1],
    printedPoints: true,
    cellText: true,
    marks: [
      { criterionId: 'a', levelId: 'a-L2' },
      { criterionId: 'b', levelId: 'b-L0' },
      { criterionId: 'g', levelId: 'g-3' },
    ],
    ...opts,
  });

const read = (page: ReturnType<typeof paint>) =>
  ok(
    readPaperPage(page, {
      questionCount: 1,
      choiceCount: 4,
      pageMaps: maps(),
    })
  );

const levels = (r: PageRead) =>
  Object.fromEntries(
    (r.rubrics ?? [])[0].criteria.map((c) => [
      c.criterionId,
      c.doubt ?? c.levelId,
    ])
  );

describe('rubric pages (QUIZ_PAPER_RUBRIC_PAGES.md D2, D5)', () => {
  it.each(['cw', 'ccw', 'wide'] as const)(
    'reads every category exactly when fed %s',
    (feed) => {
      const r = read(paint({ feed }));
      expect(r.orientation).toBe('landscape');
      expect(r.marker).toMatchObject({ seat: 3, page: 2 });
      expect(r.rubrics?.[0]).toMatchObject({
        questionId: 'w1',
        label: '2',
        page: 2,
      });
      expect(levels(r)).toEqual({ a: 'a-L2', b: 'b-L0', c: null, g: 'g-3' });
    }
  );

  it('reads through a crooked feed', () => {
    expect(levels(read(paint({ feed: 'ccw', skewDeg: 0.8 })))).toEqual({
      a: 'a-L2',
      b: 'b-L0',
      c: null,
      g: 'g-3',
    });
  });

  it('puts two marks and a faint mark in doubt', () => {
    const r = read(
      paint({
        marks: [
          { criterionId: 'a', levelId: 'a-L1' },
          { criterionId: 'a', levelId: 'a-L3' },
          { criterionId: 'b', levelId: 'b-L2', density: 0.075 },
        ],
      })
    );
    expect(levels(r)).toMatchObject({ a: 'multiple', b: 'unclear', c: null });
  });

  it('never reads the key sheet’s rubric page', () => {
    const r = read(
      paint({
        marker: {
          batchTag: TAG,
          seat: 1,
          page: 2,
          isKeySheet: true,
          readByMap: true,
        },
      })
    );
    expect(r.rubrics).toBeUndefined();
  });

  it('maps landscape millimetres onto the page as delivered, so crops line up', () => {
    // A wide raster: the reader turns it, then hands back positions on the raster it was given.
    const page = paint({ feed: 'wide' });
    const r = read(page);
    expect(page.width).toBeGreaterThan(page.height);
    const scale = 7.87;
    // Landscape top-left lands top-left of an upright landscape raster.
    const p = applyAffine(r.mmToPx, { x: 20, y: 30 });
    expect(p.x).toBeCloseTo(20 * scale, -1);
    expect(p.y).toBeCloseTo(30 * scale, -1);
  });

  it('straightens a kept rubric page landscape (D13)', () => {
    const r = read(paint({ feed: 'cw' }));
    const straight = straightenPage(
      paint({ feed: 'cw' }),
      r.mmToPx,
      r.orientation
    );
    expect(straight.width).toBe(
      Math.round((LANDSCAPE_WIDTH_MM * PAPER_KEPT_PAGE_DPI) / 25.4)
    );
    expect(straight.height).toBe(
      Math.round((LANDSCAPE_HEIGHT_MM * PAPER_KEPT_PAGE_DPI) / 25.4)
    );
  });

  it('still reads portrait pages of the same batch, upright and upside down', () => {
    for (const rotated of [false, true]) {
      const r = ok(
        readPaperPage(
          paintSyntheticSheet({
            marker: {
              batchTag: TAG,
              seat: 3,
              page: 1,
              isKeySheet: false,
              readByMap: true,
            },
            questionCount: 1,
            choiceCount: 4,
            pageMap: maps()[0],
            marks: [{ row: 0, choice: 2 }],
            rotated,
          }),
          { questionCount: 1, choiceCount: 4, pageMaps: maps() }
        )
      );
      expect(r.orientation).toBeUndefined();
      expect(r.rows[0].choice).toBe(2);
      expect(r.rubrics).toBeUndefined();
    }
  });
});
