import { describe, expect, it } from 'vitest';
import type { CaseloadNowRow } from '@/utils/supportStaff/caseload';
import { NO_FILTERS, filterCaseloadRows } from './caseloadFilters';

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
  activeAt: null,
  locked: false,
  paused: false,
  waitingForStart: false,
  timed: false,
  deadline: null,
  handRaised: false,
  ...o,
});

describe('filterCaseloadRows', () => {
  const rows = [
    row({ sessionId: 'a' }),
    row({
      sessionId: 'b',
      kind: 'flashcards',
      status: 'inProgress',
      activeAt: NOW - 3_600_000,
    }),
    row({
      sessionId: 'c',
      teacherUid: 't2',
      status: 'inProgress',
      activeAt: NOW,
    }),
  ];
  const ids = (f: Parameters<typeof filterCaseloadRows>[1]) =>
    filterCaseloadRows(rows, f, NOW).map((r) => r.sessionId);

  it('keeps every row with no filter', () => {
    expect(ids(NO_FILTERS)).toEqual(['a', 'b', 'c']);
  });

  it('narrows by class, type and status together', () => {
    expect(ids({ ...NO_FILTERS, classKey: 't2|r1' })).toEqual(['c']);
    expect(ids({ ...NO_FILTERS, kind: 'flashcards' })).toEqual(['b']);
    expect(ids({ ...NO_FILTERS, status: 'idle' })).toEqual(['b']);
    expect(ids({ ...NO_FILTERS, status: 'working' })).toEqual(['c']);
    expect(ids({ ...NO_FILTERS, kind: 'quiz', status: 'idle' })).toEqual([]);
  });
});
