import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ db: {} }));

import {
  nextHold,
  scheduleStudents,
  setHeldStudentTime,
  unscheduleStudents,
  type PassDocs,
} from '@/utils/heldStudentTime';

describe('nextHold', () => {
  const hold = {
    until: 500,
    students: {
      a: { from: 100, until: 500 },
      b: { from: null, until: 300 },
    },
  };

  it('an edit moves the hold to the latest end', () => {
    expect(nextHold(hold, 'b', { from: 600, until: 900 }, 50)).toEqual({
      until: 900,
      students: { a: { from: 100, until: 500 }, b: { from: 600, until: 900 } },
    });
  });

  it('a removal drops the student and recomputes the end', () => {
    expect(nextHold(hold, 'a', null, 50)).toEqual({
      until: 300,
      students: { b: { from: null, until: 300 } },
    });
  });

  it('removing the last student ends the hold now so the sweep ends the quiz', () => {
    expect(
      nextHold(
        { until: 5, students: { a: { from: null, until: 5 } } },
        'a',
        null,
        42
      )
    ).toEqual({
      until: 42,
      students: {},
    });
  });
});

describe('passes for a kind only the server writes', () => {
  const server = vi.fn((_patch: unknown, _hold: boolean) => Promise.resolve());
  const docs: PassDocs = {
    sessionCollection: 'writing_assignment_sessions',
    sessionId: 'w1',
    assignmentCollection: 'writing_assignment_records',
    assignmentId: 'w1',
    teacherUid: 't1',
    server,
  };

  it('sends a Schedule, a removal and an edit through the server', async () => {
    await scheduleStudents(docs, { a: { from: 10, until: 20 } });
    expect(server).toHaveBeenLastCalledWith(
      { studentAccess: { a: 20 }, studentAccessFrom: { a: 10 } },
      false
    );
    await scheduleStudents(
      docs,
      { c: { from: 1, until: 2 } },
      { current: null }
    );
    expect(server).toHaveBeenLastCalledWith(
      { studentAccess: { c: 2 }, studentAccessFrom: { c: 1 } },
      true
    );
    await unscheduleStudents(docs, ['a']);
    expect(server).toHaveBeenLastCalledWith(
      { studentAccess: { a: null }, studentAccessFrom: {} },
      false
    );
    await setHeldStudentTime(docs, null, 'b', { from: 30, until: 40 });
    expect(server).toHaveBeenLastCalledWith(
      { studentAccess: { b: 40 }, studentAccessFrom: { b: 30 } },
      false
    );
  });
});
