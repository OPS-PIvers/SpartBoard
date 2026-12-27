import { describe, expect, it } from 'vitest';
import type { QuizSessionSection } from '@/types';
import type { AssembledSheet, SheetAnswer } from './paperImportAssemble';
import {
  reasonOf,
  reviewRowsOf,
  rowCheckOf,
  rowsToCheckCount,
} from './paperRowsToCheck';

const row = (
  question: number,
  over: Partial<SheetAnswer> = {}
): SheetAnswer => ({
  question,
  choice: null,
  fills: [],
  crop: { x: 0, y: 0, w: 0, h: 0 },
  scanIndex: 0,
  ...over,
});

const sheet = (
  answers: SheetAnswer[],
  over: Partial<AssembledSheet> = {}
): AssembledSheet => ({
  seat: 1,
  kind: 'student',
  student: { rosterId: 'r', studentId: 's' },
  answers,
  pagesSeen: [1],
  missingPages: [],
  isBlank: false,
  flags: [],
  ...over,
});

const ids = ['q1', 'q2', 'q3', 'q4'];
const checks = (s: AssembledSheet, sections?: QuizSessionSection[]) =>
  reviewRowsOf(s, ids, sections).map((r) => [r.answer.question, r.check]);

describe('reviewRowsOf', () => {
  it('lists every doubt and every row read as blank', () => {
    const s = sheet([
      row(0, { choice: 1 }),
      row(1, { doubt: 'multiple' }),
      row(2, { doubt: 'unclear' }),
      row(3),
    ]);
    expect(checks(s)).toEqual([
      [1, 'multiple'],
      [2, 'unclear'],
      [3, 'blank'],
    ]);
  });

  it('lists a choose all row read as blank', () => {
    expect(checks(sheet([row(0, { marked: [] })]))).toEqual([[0, 'blank']]);
  });

  it('skips a blank sheet and the key sheet', () => {
    expect(checks(sheet([row(0)], { isBlank: true }))).toEqual([]);
    expect(
      checks(sheet([row(0, { choice: 1 }), row(1)], { kind: 'key' }))
    ).toEqual([]);
  });

  it('keeps a settled row listed with no check left', () => {
    const s = sheet([
      row(0, { choice: 2, reviewed: true, reason: 'unclear' }),
      row(1, { reviewed: true, reason: 'blank' }),
    ]);
    expect(reviewRowsOf(s, ids).map((r) => [r.check, r.reason])).toEqual([
      [null, 'unclear'],
      [null, 'blank'],
    ]);
  });

  it('keeps a choose all row waiting until Done', () => {
    const s = sheet([
      row(0, { marked: [1], reviewed: false, reason: 'blank' }),
    ]);
    expect(checks(s)).toEqual([[0, 'unclear']]);
  });

  it('skips blank rows in a choose-N section that is already met', () => {
    const sections = [
      {
        id: 's',
        title: 'Part A',
        questionIds: ['q1', 'q2', 'q3'],
        chooseCount: 2,
      },
    ] as QuizSessionSection[];
    const met = sheet([
      row(0, { choice: 0 }),
      row(1, { choice: 1 }),
      row(2),
      row(3),
    ]);
    expect(checks(met, sections)).toEqual([[3, 'blank']]);
    const oneQuestion = [
      { ...sections[0], partGroups: { q1: 'g', q2: 'g' }, chooseCount: 1 },
      { id: 't', title: 'B', questionIds: ['q4'] },
    ];
    expect(checks(met, oneQuestion)).toEqual([[3, 'blank']]);
    expect(
      checks(met, [{ ...oneQuestion[0], questionIds: ids, chooseCount: 2 }])
    ).toEqual([
      [2, 'blank'],
      [3, 'blank'],
    ]);
    const short = sheet([row(0, { choice: 0 }), row(1), row(2), row(3)]);
    expect(checks(short, sections)).toEqual([
      [1, 'blank'],
      [2, 'blank'],
      [3, 'blank'],
    ]);
  });
});

describe('rowsToCheckCount', () => {
  it('counts only sheets that will import', () => {
    const a = sheet([row(0), row(1, { doubt: 'unclear' })]);
    const spare = sheet([row(0, { choice: 1 }), row(1)], {
      seat: 9,
      kind: 'spare',
      student: null,
    });
    expect(rowsToCheckCount([a, spare], (s) => s.kind === 'student', ids)).toBe(
      2
    );
    expect(rowsToCheckCount([a, spare], () => true, ids)).toBe(3);
  });
});

describe('rowCheckOf and reasonOf', () => {
  it('needs nothing once settled', () => {
    expect(
      rowCheckOf(row(0, { doubt: 'unclear', reviewed: true }), false)
    ).toBeNull();
  });
  it('keeps the reader reason for a settled row', () => {
    expect(reasonOf(row(0, { doubt: 'multiple' }))).toBe('multiple');
    expect(reasonOf(row(0))).toBe('blank');
    expect(reasonOf(row(0, { reason: 'unclear', choice: 1 }))).toBe('unclear');
  });
});
