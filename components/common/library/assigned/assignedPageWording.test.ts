import { describe, expect, it } from 'vitest';
import type { PeriodAccess, QuizAssignment, QuizResponse } from '@/types';
import {
  deriveAssignedStatus,
  quizAssignedInput,
  type AssignedStatus,
} from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import {
  assignedDateLabel,
  classNames,
  dueNow,
  libraryLinkText,
  rowSentence,
} from './assignedPageWording';

const NOW = new Date(2026, 10, 18, 11, 0).getTime();
const HOUR = 3_600_000;
const row = (
  label: string,
  over: Partial<PeriodAccess> = {}
): PeriodAccess => ({
  state: 'closed',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label,
  ...over,
});
const quiz = (over: Partial<QuizAssignment>): QuizAssignment => ({
  id: 'a1',
  quizId: 'q1',
  quizTitle: 'Cells quiz',
  quizDriveFileId: 'f1',
  teacherUid: 't1',
  code: 'ABC',
  status: 'active',
  createdAt: NOW - 2 * HOUR,
  updatedAt: NOW - 2 * HOUR,
  sessionMode: 'student',
  sessionOptions: {},
  ...over,
});
const done = (classId: string) =>
  ({ classId, status: 'completed' }) as Pick<
    QuizResponse,
    'status' | 'classId' | 'classPeriod'
  >;
const derive = (
  a: Partial<QuizAssignment>,
  extras: {
    responses?: ReturnType<typeof done>[];
    needsGrading?: number;
    sizes?: Record<string, number>;
    bells?: Record<string, EpochWindow>;
  } = {}
): AssignedStatus =>
  deriveAssignedStatus(
    quizAssignedInput(quiz(a), {
      responses: extras.responses ?? [],
      needsGrading: extras.needsGrading ?? 0,
      classSizes: extras.sizes,
      bellFor: (access) => extras.bells?.[access.rosterId ?? ''] ?? null,
    }),
    NOW
  );

describe('rowSentence', () => {
  it('says On paper for a paper quiz until every class is closed', () => {
    const paper = { batchId: 'b1' } as unknown as QuizAssignment['paper'];
    const periodAccess = {
      p1: row('Period 1', { state: 'paused' }),
      p2: row('Period 2', { state: 'paused' }),
    };
    const waiting = derive({ paper, status: 'paused', periodAccess });
    expect(rowSentence(waiting, NOW)).toMatchObject({
      word: null,
      lead: 'On paper',
      detail: [],
    });
    expect(libraryLinkText(waiting, NOW)).toBe('On paper');
    const scanned = derive(
      { paper, status: 'paused', periodAccess },
      { responses: [done('p1')] }
    );
    expect(rowSentence(scanned, NOW).detail).toEqual(['1 submitted']);
    const over = derive({ paper, status: 'inactive', periodAccess });
    expect(rowSentence(over, NOW).lead).toBe('Closed');
  });

  it('names the open class with its count and what happens next for the rest', () => {
    const s = derive(
      {
        periodAccess: {
          P1: row('Period 1', { closedAt: NOW - HOUR }),
          P2: row('Period 2', { state: 'open', openedAt: NOW - HOUR }),
          P5: row('Period 5', { state: 'open', openAt: NOW + HOUR }),
        },
      },
      { responses: [done('P2')], sizes: { P2: 27 } }
    );
    const out = rowSentence(s, NOW);
    expect(out.word).toBe('Open');
    expect(out.lead).toBe('Open for Period 2');
    expect(out.detail[0]).toBe('1 of 27 submitted');
    expect(out.detail[1]).toMatch(/^Opens /);
  });

  it('names paused classes beside open ones, with classes in name order', () => {
    const s = derive({
      periodAccess: {
        P10: row('Period 10', { state: 'open', openedAt: NOW - HOUR }),
        P2: row('Period 2', { state: 'paused', pausedAt: NOW - HOUR }),
        P1: row('Period 1', { state: 'paused', pausedAt: NOW - HOUR }),
        P3: row('Period 3', { state: 'open', openedAt: NOW - HOUR }),
      },
    });
    expect(s.classes.map((c) => c.label)).toEqual([
      'Period 1',
      'Period 2',
      'Period 3',
      'Period 10',
    ]);
    const out = rowSentence(s, NOW);
    expect(out.lead).toBe('Open for 2 classes');
    expect(out.alsoPaused).toBe('2 paused');
  });

  it('gives no status word before any class opens (V2)', () => {
    const s = derive({
      status: 'paused',
      periodAccess: {
        P3: row('Period 3', { state: 'open', openAt: NOW + HOUR }),
        P4: row('Period 4', { state: 'open', openAt: NOW + HOUR }),
      },
    });
    const out = rowSentence(s, NOW);
    expect(out.word).toBeNull();
    expect(out.lead).toMatch(/^Opens /);
  });

  it('says a class is in class now when its bell is under way', () => {
    const s = derive(
      {
        periodAccess: {
          P3: row('Period 3', { rosterId: 'r3' }),
          P4: row('Period 4', { rosterId: 'r4' }),
        },
      },
      { bells: { r3: { openAt: NOW - HOUR / 2, closeAt: NOW + HOUR / 2 } } }
    );
    expect(rowSentence(s, NOW).lead).toBe('Period 3 is in class now');
    expect(dueNow(s)).toEqual({
      kind: 'open',
      classKey: 'P3',
      label: 'Open for Period 3',
    });
  });

  it('names the next class to open and counts the rest', () => {
    const s = derive({
      periodAccess: {
        P3: row('Period 3', { state: 'open', openAt: NOW + HOUR }),
        P4: row('Period 4', { state: 'open', openAt: NOW + 2 * HOUR }),
      },
    });
    const out = rowSentence(s, NOW);
    expect(out.lead).toMatch(/^Period 3 opens /);
    expect(out.detail).toEqual(['1 more class']);
  });

  it('says what is left on a closed run (V3)', () => {
    const closed = (needsGrading: number, scoreVisibility?: 'score-only') =>
      derive(
        { status: 'inactive', closedAt: NOW - HOUR, scoreVisibility },
        { responses: [done('')], needsGrading }
      );
    expect(rowSentence(closed(12), NOW)).toEqual({
      word: 'Closed',
      lead: 'Closed',
      detail: ['12 students to grade'],
    });
    expect(rowSentence(closed(0), NOW).detail).toEqual([
      'scores not published',
    ]);
    expect(rowSentence(closed(0, 'score-only'), NOW).detail).toEqual([
      'scores published',
    ]);
  });

  it('never uses Ready, Scheduled, Not open yet or Finished (V1)', () => {
    const cases = [
      derive({ status: 'paused' }),
      derive({ periodAccess: { P1: row('Period 1') } }),
      derive({ status: 'inactive', doneAt: NOW }),
    ];
    for (const s of cases) {
      const text = [rowSentence(s, NOW).lead, ...rowSentence(s, NOW).detail]
        .join(' ')
        .toLowerCase();
      expect(text).not.toMatch(/ready|scheduled|not open yet|finished/);
    }
  });
});

describe('classNames', () => {
  it('folds Period labels and lists other names', () => {
    expect(classNames(['Period 3', 'Period 4', 'Period 5'])).toBe(
      'Periods 3, 4 and 5'
    );
    expect(classNames(['Biology', 'Period 2'])).toBe('Biology and Period 2');
    expect(classNames(['Period 1'])).toBe('Period 1');
  });

  it('names the classes when nothing is set to open', () => {
    const s = derive({
      status: 'paused',
      periodAccess: { P3: row('Period 3'), P4: row('Period 4') },
    });
    expect(rowSentence(s, NOW).lead).toBe('Periods 3 and 4');
  });
});

describe('dueNow', () => {
  it('offers Close once the bell rang on a class still open with no close time', () => {
    const s = derive(
      {
        periodAccess: {
          P1: row('Period 1', {
            state: 'open',
            rosterId: 'r1',
            openedAt: NOW - 2 * HOUR,
          }),
        },
      },
      { bells: { r1: { openAt: NOW - 2 * HOUR, closeAt: NOW - HOUR } } }
    );
    expect(s.classes[0].openPastBell).toBe(true);
    expect(dueNow(s)).toEqual({
      kind: 'close',
      classKey: null,
      label: 'Close Period 1',
    });
  });

  it('shows nothing while the bell has not rung or the class closes itself', () => {
    const during = derive(
      {
        periodAccess: {
          P1: row('Period 1', { state: 'open', rosterId: 'r1' }),
        },
      },
      { bells: { r1: { openAt: NOW - HOUR, closeAt: NOW + HOUR } } }
    );
    expect(dueNow(during)).toBeNull();
    const timed = derive(
      {
        periodAccess: {
          P1: row('Period 1', {
            state: 'open',
            rosterId: 'r1',
            closeAt: NOW + HOUR,
          }),
        },
      },
      { bells: { r1: { openAt: NOW - 2 * HOUR, closeAt: NOW - HOUR } } }
    );
    expect(dueNow(timed)).toBeNull();
  });
});

describe('assignedDateLabel and libraryLinkText', () => {
  it('reads Today, Yesterday, then the date', () => {
    expect(assignedDateLabel(NOW - HOUR, NOW)).toBe('Today');
    expect(assignedDateLabel(NOW - 24 * HOUR, NOW)).toBe('Yesterday');
    expect(assignedDateLabel(NOW - 5 * 24 * HOUR, NOW)).not.toMatch(
      /Today|Yesterday/
    );
  });

  it('uses the row words for the Library link', () => {
    const s = derive({
      periodAccess: { P2: row('Period 2', { state: 'open' }) },
    });
    expect(libraryLinkText(s, NOW)).toBe('Open for Period 2');
  });
});
