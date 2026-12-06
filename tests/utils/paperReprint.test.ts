import { describe, expect, it } from 'vitest';
import type { ClassRoster, PaperBatch } from '@/types';
import {
  batchPrintedGroups,
  reprintBlocker,
  reprintPromptBlocker,
  quizMissingPrintedQuestions,
  reprintClasses,
  reprintSheets,
} from '@/utils/paperReprint';

const roster = (id: string, ids: string[]): ClassRoster => ({
  id,
  name: `Class ${id}`,
  driveFileId: null,
  studentCount: ids.length,
  createdAt: 0,
  students: ids.map((s) => ({
    id: s,
    firstName: s.toUpperCase(),
    lastName: 'Lee',
    pin: s,
  })),
});

const ROSTERS = [roster('r1', ['a', 'b']), roster('r2', ['c'])];

const BATCH: PaperBatch = {
  id: 'batch-1',
  quizId: 'quiz-1',
  rosterIds: ['r1', 'r2'],
  questionCount: 2,
  choiceCount: 4,
  seats: {
    1: { rosterId: 'r1', studentId: 'a' },
    2: { rosterId: 'r1', studentId: 'gone' },
    3: { rosterId: 'r2', studentId: 'c' },
    4: { rosterId: 'r1', studentId: 'b' },
  },
  spareSeats: [5],
  choiceOrder: { q1: ['x', 'y'], q2: ['z', 'w'] },
  pagesPerSheet: 1,
  createdAt: 0,
};

describe('paperReprint', () => {
  it('lists seated students by class in seat order, skipping ones no longer on a roster', () => {
    const classes = reprintClasses(BATCH, ROSTERS);
    expect(
      classes.map((c) => [c.roster.id, c.seats.map((s) => s.seat)])
    ).toEqual([
      ['r1', [1, 4]],
      ['r2', [3]],
    ]);
  });

  it('keeps each picked student on their original seat', () => {
    const sheets = reprintSheets(reprintClasses(BATCH, ROSTERS), new Set([4]));
    expect(sheets).toEqual([
      {
        seat: 4,
        student: { rosterId: 'r1', studentId: 'b' },
        displayName: 'Lee, B',
        className: 'Class r1',
        isKeySheet: false,
      },
    ]);
  });

  it('blocks a stack whose quiz changed or that printed in versions', () => {
    const rows = [{ questionId: 'q1' }, { questionId: 'q2' }];
    expect(reprintBlocker(BATCH, { rows } as never)).toBeNull();
    expect(
      reprintBlocker(BATCH, { rows: [...rows, { questionId: 'q3' }] } as never)
    ).toBe('changed');
    expect(
      reprintBlocker(BATCH, {
        rows: [{ questionId: 'q1' }, { questionId: 'q9' }],
      } as never)
    ).toBe('changed');
    expect(
      reprintBlocker(
        {
          ...BATCH,
          versions: [{ label: 'Version A', servedQuestionIds: [], swaps: {} }],
        },
        { rows } as never
      )
    ).toBe('versions');
    // A student copy of a question subset has one plain version and reprints.
    expect(
      reprintBlocker(
        {
          ...BATCH,
          printedGroup: { number: 0, answerChoices: 'all', single: true },
          versions: [{ label: '', servedQuestionIds: ['q1', 'q2'], swaps: {} }],
        },
        { rows } as never
      )
    ).toBeNull();
  });

  it('blocks a stack whose questions were reordered since printing', () => {
    const item = (questionId: string, sheetRow: number) => ({
      kind: 'mc' as const,
      questionId,
      sheetRow,
      label: String(sheetRow + 1),
      originMm: { x: 0, y: 0 },
    });
    const batch: PaperBatch = {
      ...BATCH,
      layoutVersion: 2,
      pageMaps: [{ page: 1, grid: 2, items: [item('q1', 0), item('q2', 1)] }],
    };
    const rows = [{ questionId: 'q1' }, { questionId: 'q2' }];
    expect(reprintBlocker(batch, { rows } as never)).toBeNull();
    expect(reprintBlocker(batch, { rows: [...rows].reverse() } as never)).toBe(
      'changed'
    );
  });

  it('reprints a stack that printed grouped rows, and blocks one whose groups changed', () => {
    const item = (
      questionId: string,
      sheetRow: number,
      extra: { group?: 'match'; part?: number } = {}
    ) => ({
      kind: 'mc' as const,
      questionId,
      sheetRow,
      label: String(sheetRow + 1),
      originMm: { x: 0, y: 0 },
      ...extra,
    });
    const batch: PaperBatch = {
      ...BATCH,
      questionCount: 3,
      choiceOrder: { q1: ['x'], q2: ['y'], q3: ['z'] },
      layoutVersion: 2,
      pageMaps: [
        {
          page: 1,
          grid: 2,
          items: [
            item('q1', 0),
            item('q2', 1, { group: 'match', part: 0 }),
            item('q2', 2, { group: 'match', part: 1 }),
            item('q3', 3),
          ],
        },
      ],
    };
    expect(batchPrintedGroups(batch)).toBe(true);
    expect(batchPrintedGroups(BATCH)).toBe(false);
    const analysis = {
      rows: [{ questionId: 'q1' }, { questionId: 'q3' }],
      groups: [{ questionId: 'q2' }],
    };
    expect(reprintBlocker(batch, analysis as never)).toBeNull();
    expect(reprintBlocker(batch, { ...analysis, groups: [] } as never)).toBe(
      'changed'
    );
    expect(
      reprintBlocker(batch, {
        ...analysis,
        groups: [{ questionId: 'q9' }],
      } as never)
    ).toBe('changed');
    expect(
      reprintBlocker(batch, {
        ...analysis,
        rows: [...analysis.rows].reverse(),
      } as never)
    ).toBe('changed');
  });

  it('spots a library quiz that lacks a printed question', () => {
    const quiz = { questions: [{ id: 'q1' }, { id: 'q2' }] } as never;
    expect(quizMissingPrintedQuestions(quiz, [BATCH])).toBe(false);
    expect(
      quizMissingPrintedQuestions(quiz, [
        { ...BATCH, choiceOrder: { q1: ['x'], q9: ['y'] } },
      ])
    ).toBe(true);
    expect(
      quizMissingPrintedQuestions(quiz, [
        {
          ...BATCH,
          versions: [{ label: 'B', servedQuestionIds: ['q7'], swaps: {} }],
        },
      ])
    ).toBe(true);
  });
});

describe('reprintPromptBlocker', () => {
  const written = (id: string, rows: number, y: number) => ({
    kind: 'written' as const,
    questionId: id,
    label: '1',
    headerMm: { x: 10, y, w: 190, h: rows * 8 - 3 },
    boxMm: { x: 10, y: y + rows * 8 - 3, w: 190, h: 80 },
    lines: 10,
  });
  const printed = (rows: number, y = 48): PaperBatch =>
    ({
      ...BATCH,
      pageMaps: [{ page: 1, grid: {}, items: [written('q1', rows, y)] }],
    }) as unknown as PaperBatch;

  it('prints again when the prompt still fits what was reserved', () => {
    expect(reprintPromptBlocker(printed(6), new Set(['q1']), { q1: 5 })).toBe(
      null
    );
  });

  it('refuses when a prompt edited after printing now needs more rows', () => {
    expect(reprintPromptBlocker(printed(6), new Set(['q1']), { q1: 9 })).toBe(
      'changed'
    );
  });

  it('refuses when a question moved onto a prompt page after printing', () => {
    expect(reprintPromptBlocker(printed(2, 30), new Set(['q1']), {})).toBe(
      'changed'
    );
  });

  it('refuses when a printed prompt page is no longer a prompt', () => {
    expect(reprintPromptBlocker(printed(6), new Set(), {})).toBe('changed');
  });

  it('leaves an unchanged in-flow box alone', () => {
    expect(reprintPromptBlocker(printed(2, 30), new Set(), {})).toBe(null);
  });
});
