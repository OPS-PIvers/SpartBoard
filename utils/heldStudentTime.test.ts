import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ db: {} }));
const getDocMock = vi.hoisted(() => vi.fn());
const getDocsMock = vi.hoisted(() => vi.fn());
const writeBatchMock = vi.hoisted(() => vi.fn());
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  collection: vi.fn(() => ({})),
  getDoc: getDocMock,
  getDocs: getDocsMock,
  writeBatch: writeBatchMock,
  deleteField: () => ({ _delete: true }),
}));

import { FieldPath } from 'firebase/firestore';
import {
  nextHold,
  quizPassDocs,
  readPasses,
  restorePasses,
  scheduleStudents,
  setHeldStudentTime,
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
    await restorePasses(docs, { a: null });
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

describe('cancelling a Schedule keeps passes students already had', () => {
  const server = vi.fn((_patch: unknown, _hold: boolean) => Promise.resolve());
  const docs: PassDocs = {
    sessionCollection: 'writing_assignment_sessions',
    sessionId: 'w1',
    assignmentCollection: 'writing_assignment_records',
    assignmentId: 'w1',
    teacherUid: 't1',
    server,
  };

  it('reads each pass before it is overwritten', async () => {
    getDocMock.mockResolvedValue({
      data: () => ({
        studentAccess: { a: 900, b: 700 },
        studentAccessFrom: { a: 100 },
      }),
    });
    expect(await readPasses(docs, ['a', 'b', 'c'])).toEqual({
      a: { from: 100, until: 900 },
      b: { from: null, until: 700 },
      c: null,
    });
  });

  it('puts the old pass back and removes only the ones this dialog added', async () => {
    await restorePasses(docs, { a: { from: 100, until: 900 }, c: null });
    expect(server).toHaveBeenLastCalledWith(
      { studentAccess: { a: 900, c: null }, studentAccessFrom: { a: 100 } },
      false
    );
  });
});

const clientDocs: PassDocs = {
  sessionCollection: 'quiz_sessions',
  sessionId: 'q1',
  assignmentCollection: 'quiz_assignments',
  assignmentId: 'q1',
  teacherUid: 't1',
};

describe('the client batch restore path', () => {
  it('deletes the start for a pass with none and writes a numeric one back', async () => {
    const update = vi.fn();
    const commit = vi.fn(() => Promise.resolve());
    const set = vi.fn();
    getDocMock.mockResolvedValue({ data: () => undefined });
    writeBatchMock.mockReturnValue({ update, set, commit });
    await restorePasses(
      { ...clientDocs },
      { a: { from: null, until: 900 }, b: { from: 100, until: 700 }, c: null }
    );
    const args = update.mock.calls[0].slice(1) as unknown[];
    const at = (field: string, uid: string) => {
      const i = args.findIndex(
        (x) =>
          typeof x === 'object' &&
          x !== null &&
          '_internalPath' in x &&
          (
            x as { _internalPath: { segments: string[] } }
          )._internalPath.segments.join('/') === `${field}/${uid}`
      );
      return args[i + 1];
    };
    expect(at('studentAccess', 'a')).toBe(900);
    expect(at('studentAccessFrom', 'a')).toMatchObject({ _delete: true });
    expect(at('studentAccessFrom', 'b')).toBe(100);
    expect(at('studentAccess', 'c')).toMatchObject({ _delete: true });
    expect(set.mock.calls.map((c) => c[1] as unknown)).toEqual([
      {
        studentAccess: { a: 900 },
        studentAccessFrom: { a: { _delete: true } },
      },
      { studentAccess: { b: 700 }, studentAccessFrom: { b: 100 } },
      {
        studentAccess: { c: { _delete: true } },
        studentAccessFrom: { c: { _delete: true } },
      },
    ]);
  });
});

describe('a held quiz time and the times from Modifications', () => {
  const docs = quizPassDocs('t1', 'a1');
  const HOUR = 3_600_000;
  const stored = (data: Record<string, unknown>) =>
    getDocMock.mockResolvedValue({ data: () => data });
  const written = async (run: () => Promise<void>) => {
    const update = vi.fn();
    writeBatchMock.mockReturnValue({
      update,
      set: vi.fn(),
      commit: () => Promise.resolve(),
    });
    await run();
    const args = (update.mock.calls as unknown[][])[0];
    const i = args.findIndex(
      (arg) =>
        arg instanceof FieldPath &&
        arg.isEqual(new FieldPath('studentOwnTimes', 'u'))
    );
    return i < 0 ? 'kept' : args[i + 1];
  };

  it.each([
    ['a scheduled time', { u: 100 }, HOUR, { _delete: true }],
    ['a Let in before the own Opens', {}, HOUR, 'kept'],
    ['a Let in after the own Opens', {}, -HOUR, 'kept'],
  ])('removing %s', async (_name, studentAccessFrom, opensIn, expected) => {
    stored({
      studentAccess: { u: Date.now() + HOUR },
      studentAccessFrom,
      studentOwnTimes: { u: { openAt: Date.now() + opensIn } },
    });
    expect(
      await written(() => setHeldStudentTime(docs, null, 'u', null))
    ).toEqual(expected);
  });

  it.each([
    ['a Let in', { u: 900 }],
    ['no pass', {}],
  ])(
    'undoing a Schedule over %s puts the own Opens back',
    async (_n, access) => {
      stored({
        studentAccess: access,
        studentOwnTimes: { u: { openAt: 5000 } },
      });
      const prior = await readPasses(docs, ['u']);
      expect(await written(() => restorePasses(docs, prior))).toEqual({
        openAt: 5000,
      });
    }
  );

  it('undoing a Schedule puts the mark of an own Closes back', async () => {
    const mark = { withClass: true };
    stored({ studentOwnTimes: { u: mark } });
    const prior = await readPasses(docs, ['u']);
    expect(await written(() => restorePasses(docs, prior))).toEqual(mark);
  });
});

describe('a session that hides student times', () => {
  const docs = quizPassDocs('t1', 'a1');
  const run = async (write: () => Promise<void>) => {
    const update = vi.fn();
    const set = vi.fn();
    getDocMock.mockResolvedValue({
      data: () => ({ studentTimesHidden: true }),
    });
    getDocsMock.mockResolvedValue({ docs: [] });
    writeBatchMock.mockReturnValue({
      update,
      set,
      commit: () => Promise.resolve(),
    });
    await write();
    return {
      updates: (update.mock.calls as unknown[][]).map((c) => c.slice(1)),
      docs: set.mock.calls.length,
    };
  };
  const time = { from: 10, until: 20 };
  const hold = { until: 20, students: { u: time } };

  it('gets only when the hold ends from a held time', async () => {
    expect(await run(() => setHeldStudentTime(docs, null, 'u', time))).toEqual({
      updates: [[{ passHold: { until: 20 } }], [{ passHold: hold }]],
      docs: 1,
    });
  });

  it('gets only when the hold ends from a Schedule, and nothing from an undo', async () => {
    expect(
      await run(() => scheduleStudents(docs, { u: time }, { current: null }))
    ).toEqual({
      updates: [[{ passHold: { until: 20 } }], [{ passHold: hold }]],
      docs: 1,
    });
    expect(await run(() => restorePasses(docs, { u: null }))).toEqual({
      updates: [],
      docs: 1,
    });
  });
});

describe('a teacher who is offline with no saved copy of the session', () => {
  const docs = quizPassDocs('t1', 'a1');
  const time = { from: 10, until: 20 };
  const save = async (code: string, write: () => Promise<void>) => {
    const update = vi.fn();
    const set = vi.fn();
    const commit = vi.fn(() => Promise.resolve());
    getDocMock.mockRejectedValue(Object.assign(new Error(code), { code }));
    writeBatchMock.mockReturnValue({ update, set, commit });
    const failed = await write().then(
      () => false,
      () => true
    );
    const wrote = (field: string) =>
      ((update.mock.calls as unknown[][])[0] ?? []).some(
        (a) => a instanceof FieldPath && a.isEqual(new FieldPath(field, 'u'))
      );
    return {
      failed,
      commits: commit.mock.calls.length,
      onSession: wrote('studentAccess'),
      dropsOwnTimes: wrote('studentOwnTimes'),
      docs: set.mock.calls.length,
    };
  };
  const queued = {
    failed: false,
    commits: 1,
    onSession: true,
    dropsOwnTimes: false,
    docs: 1,
  };

  it.each([
    ['a held time', () => setHeldStudentTime(docs, null, 'u', time)],
    [
      'a Schedule',
      () => scheduleStudents(docs, { u: time }, { current: null }),
    ],
    ['an undo', () => restorePasses(docs, { u: null })],
  ])('still queues %s', async (_name, write) => {
    expect(await save('unavailable', write)).toEqual(queued);
  });

  it('saves nothing when the read is refused', async () => {
    expect(
      await save('permission-denied', () =>
        scheduleStudents(docs, { u: time }, { current: null })
      )
    ).toMatchObject({ failed: true, commits: 0 });
  });

  it('does not guess about own times when it removes a held time', async () => {
    expect(
      await save('unavailable', () => setHeldStudentTime(docs, null, 'u', null))
    ).toMatchObject({ failed: true, commits: 0 });
  });
});
