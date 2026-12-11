import { describe, expect, it } from 'vitest';
import type { CaseloadNowRow } from '@/utils/supportStaff/caseload';
import {
  caseloadClassChoices,
  caseloadRowKey,
  caseloadStudentRows,
} from './caseloadStatus';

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
    const sorted = caseloadStudentRows(rows, 's1');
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
