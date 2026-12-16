import { describe, expect, it } from 'vitest';
import type { CaseloadNowRow } from '@/utils/supportStaff/caseload';
import {
  caseloadClassChoices,
  caseloadRowKey,
  caseloadProgressText,
  caseloadStatusLabel,
  caseloadStudentRows,
} from './caseloadStatus';

const NOW = 1_000_000_000;

const row = (o: Partial<CaseloadNowRow>): CaseloadNowRow => ({
  teacherUid: 't1',
  rosterId: 'r1',
  classlinkClassId: 'c1',
  className: 'Period 1',
  studentSourcedId: 's1',
  kind: 'quiz',
  sessionId: 'q1',
  title: 'Quiz',
  dueAt: null,
  status: 'notStarted',
  answered: null,
  submittedAt: null,
  locked: false,
  paused: false,
  waitingForStart: false,
  timed: false,
  deadline: null,
  handRaised: false,
  ...o,
});

describe('caseloadClassChoices', () => {
  it('keeps every open assignment, grouped by class, neediest first', () => {
    const rows = [
      row({ sessionId: 'a' }),
      row({ sessionId: 'b', status: 'inProgress', paused: true }),
      row({ teacherUid: 't2', sessionId: 'c', handRaised: true }),
      row({ teacherUid: 't2', sessionId: 'd' }),
      row({ studentSourcedId: 's2', sessionId: 'e' }),
    ];
    const sorted = caseloadStudentRows(rows, 's1', NOW);
    expect(sorted.map((r) => r.sessionId)).toEqual(['c', 'b', 'a', 'd']);
    const choices = caseloadClassChoices(sorted);
    expect(choices.map((c) => c.rows.map((r) => r.sessionId))).toEqual([
      ['c', 'd'],
      ['b', 'a'],
    ]);
  });

  it('tells apart two classes with the same name', () => {
    const a = row({ sessionId: 'x' });
    const b = row({ teacherUid: 't2', sessionId: 'x' });
    expect(caseloadClassChoices([a, b])).toHaveLength(2);
    expect(caseloadRowKey(a)).not.toBe(caseloadRowKey(b));
  });
});

describe('caseloadStatusLabel', () => {
  it('says Working only with activity in the last 5 minutes, on any kind', () => {
    const active = {
      kind: 'quiz' as const,
      status: 'inProgress' as const,
      activeAt: NOW - 60_000,
    };
    expect(caseloadStatusLabel(active, NOW)).toBe('Working');
    expect(
      caseloadStatusLabel({ ...active, activeAt: NOW - 12 * 60_000 }, NOW)
    ).toBe('Idle 12 min');
    expect(
      caseloadStatusLabel({ ...active, activeAt: NOW - 3 * 3_600_000 }, NOW)
    ).toBe('Idle 3 hr');
    expect(
      caseloadStatusLabel({ ...active, activeAt: NOW - 50 * 86_400_000 }, NOW)
    ).toBe('Idle 50 days');
    expect(
      caseloadStatusLabel({ kind: 'quiz', status: 'done', activeAt: null }, NOW)
    ).toBe('Submitted');
  });

  it('never calls work Idle when its kind only saves on answers or submits', () => {
    const old = { status: 'inProgress' as const, activeAt: NOW - 3_600_000 };
    expect(caseloadStatusLabel({ ...old, kind: 'video-activity' }, NOW)).toBe(
      'In progress'
    );
    expect(caseloadStatusLabel({ ...old, kind: 'mini-app' }, NOW)).toBe(
      'In progress'
    );
  });

  it('ranks idle work after working students', () => {
    const rows = [
      row({
        sessionId: 'idle',
        status: 'inProgress',
        activeAt: NOW - 3_600_000,
      }),
      row({ sessionId: 'busy', status: 'inProgress', activeAt: NOW }),
    ];
    expect(
      caseloadStudentRows(rows, 's1', NOW).map((r) => r.sessionId)
    ).toEqual(['busy', 'idle']);
  });
});

describe('caseloadProgressText', () => {
  it('names what each kind counts', () => {
    expect(caseloadProgressText({ unit: 'answered', done: 6, total: 10 })).toBe(
      '6 of 10 answered'
    );
    expect(
      caseloadProgressText({ unit: 'mastered', done: 12, total: 30 })
    ).toBe('12 of 30 mastered');
    expect(caseloadProgressText({ unit: 'slides', done: 7, total: 12 })).toBe(
      'Slide 7 of 12'
    );
    expect(
      caseloadProgressText({ unit: 'words', done: 212, total: null })
    ).toBe('212 words');
    expect(caseloadProgressText(null)).toBeNull();
  });
});
