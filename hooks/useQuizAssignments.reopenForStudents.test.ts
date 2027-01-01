import { act, renderHook } from '@testing-library/react';
import {
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { deriveAssignedStatus } from '@/utils/assignedStatus';
import { classPauses } from '@/utils/quizTimeLimit';
import type { PassHold, PeriodAccess } from '@/types';
import { useQuizAssignments } from './useQuizAssignments';

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  collection: vi.fn(() => 'coll'),
  deleteField: vi.fn(() => '__delete'),
  doc: vi.fn(),
  getDoc: vi.fn(),
  FieldPath: vi.fn(function (this: { path: string }, ...segs: string[]) {
    this.path = segs.join('.');
  }),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  runTransaction: vi.fn(),
  where: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
  auth: { currentUser: null },
}));

vi.mock('./quizAssignments/liftExpiredClose', () => ({
  liftExpiredQuizClose: vi.fn().mockResolvedValue(undefined),
}));

const row = (over: Partial<PeriodAccess>): PeriodAccess => ({
  state: 'closed',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label: 'P1',
  ...over,
});

const ROWS: Record<string, PeriodAccess> = {
  'cl-1': row({ label: 'Period 1', closedAt: 500 }),
  'cl-2': row({ label: 'Period 2', state: 'open' }),
};

type Written = Record<string, unknown>;

const UNTIL = Date.now() + 3_600_000;

async function reopenFor(
  uids: string[],
  saved: Record<string, unknown> = {},
  session: Record<string, unknown> | Error = {}
): Promise<Record<string, Written>> {
  const written: Record<string, Written> = {};
  (getDoc as Mock).mockImplementation(() =>
    session instanceof Error
      ? Promise.reject(session)
      : Promise.resolve({ data: () => session })
  );
  (writeBatch as Mock).mockReturnValue({
    update: (ref: string, ...pairs: unknown[]) => {
      const out: Written = {};
      for (let i = 0; i < pairs.length; i += 2)
        out[(pairs[i] as { path: string }).path] = pairs[i + 1];
      written[ref] = out;
    },
    set: (ref: string, data: Written) => {
      written[ref] = data;
    },
    commit: vi.fn().mockResolvedValue(undefined),
  });
  (onSnapshot as Mock).mockImplementation(
    (_q: unknown, next: (snap: unknown) => void) => {
      next({
        docs: [
          {
            id: 'a-1',
            data: () => ({ status: 'paused', periodAccess: ROWS, ...saved }),
          },
        ],
        size: 1,
        empty: false,
        metadata: { fromCache: false },
        docChanges: () => [],
      });
      return () => undefined;
    }
  );
  const { result } = renderHook(() => useQuizAssignments('teacher-1'));
  await act(() =>
    result.current.reopenForStudents('a-1', {
      uids,
      letInUids: uids,
      until: UNTIL,
    })
  );
  return written;
}

const passOf = (written: Record<string, Written>) =>
  written['quiz_sessions/a-1'].passHold as PassHold;

describe('reopenForStudents', () => {
  beforeEach(() => {
    (doc as Mock).mockImplementation((parent: unknown, ...segs: string[]) =>
      [...(typeof parent === 'string' ? [parent] : []), ...segs].join('/')
    );
    (getDocs as Mock).mockResolvedValue({ docs: [], empty: true });
    (runTransaction as Mock).mockResolvedValue({ status: 'ended' });
  });

  it('keeps every class closed and leaves an earlier close time alone', async () => {
    const written = await reopenFor(['u1']);
    for (const ref of [
      'quiz_sessions/a-1',
      'users/teacher-1/quiz_assignments/a-1',
    ]) {
      expect(written[ref]).not.toHaveProperty(['periodAccess.cl-1.state']);
      expect(written[ref]['periodAccess.cl-2.state']).toBe('closed');
      expect(typeof written[ref]['periodAccess.cl-2.closedAt']).toBe('number');
    }
  });

  it("puts the reopen on the student's own doc too", async () => {
    const written = await reopenFor(['u1']);
    const letIn = written['quiz_sessions/a-1']['studentLetIn.u1'] as {
      at: number;
    };
    expect(letIn).toMatchObject({ until: UNTIL });
    expect(Math.abs(letIn.at - Date.now())).toBeLessThan(60_000);
    expect(written['quiz_sessions/a-1/student_times/u1']).toEqual({
      reopenedFor: ['u1'],
      studentAccess: { u1: UNTIL },
      studentAccessFrom: { u1: '__delete' },
      studentLetIn: { u1: letIn },
    });
  });

  it('takes no time from a student already working on a pass with no start', async () => {
    const MIN = 60_000;
    const now = Date.now();
    const closedAt = now - 90 * MIN;
    const running = {
      periodAccess: {
        c: { state: 'closed', closedAt, pausedAt: closedAt },
      },
      studentAccess: { u1: UNTIL },
    };
    const written = await reopenFor(['u1'], {}, running);
    const letIn = written['quiz_sessions/a-1']['studentLetIn.u1'] as {
      at: number;
      until: number;
    };
    const { pauseSpans } = classPauses(
      { ...running, studentLetIn: { u1: letIn } },
      'c',
      { uid: 'u1', now: now + MIN }
    );
    expect(pauseSpans).toEqual([{ from: closedAt, to: letIn.at }]);
    expect(letIn.at).toBeGreaterThanOrEqual(now);
  });

  it('still saves when the session cannot be read offline', async () => {
    const offline = Object.assign(new Error('offline'), {
      code: 'unavailable',
    });
    const written = await reopenFor(['u1'], {}, offline);
    expect(written['quiz_sessions/a-1']['studentAccess.u1']).toBe(UNTIL);
    expect(written['quiz_sessions/a-1/student_times/u1']).toBeDefined();
  });

  it('keeps student times off a session that hides them', async () => {
    (getDocs as Mock).mockResolvedValue({ docs: [], empty: true });
    const written = await reopenFor(['u1'], {}, { studentTimesHidden: true });
    const saved = written['quiz_sessions/a-1'];
    expect(saved.passHold).toEqual({ until: UNTIL });
    expect(
      Object.keys(saved).filter((k) => /^(student|reopenedFor)/.test(k))
    ).toEqual([]);
    expect(written['quiz_sessions/a-1/student_times/u1']).toMatchObject({
      reopenedFor: ['u1'],
      studentAccess: { u1: UNTIL },
    });
  });

  it('closes at the time the teacher selected', async () => {
    const pass = passOf(await reopenFor(['u1']));
    expect(pass.until).toBe(UNTIL);
    expect(pass.students.u1.until).toBe(UNTIL);
  });

  it('keeps an earlier student open past a sooner closing time', async () => {
    const later = UNTIL + 60_000;
    const pass = passOf(
      await reopenFor(['u1'], {
        passHold: {
          until: later,
          students: { u0: { from: null, until: later } },
        },
      })
    );
    expect(pass.until).toBe(later);
    expect(pass.students.u0.until).toBe(later);
    expect(pass.students.u1.until).toBe(UNTIL);
  });

  it('keeps the students already let back in or scheduled', async () => {
    const until = Date.now() + 60_000;
    const written = await reopenFor(['u1'], {
      reopenedFor: ['u0'],
      passHold: {
        until,
        students: {
          u0: { from: null, until },
          ann: { from: until - 1, until },
          gone: { from: null, until: 1 },
        },
      },
    });
    const saved = written['quiz_sessions/a-1'];
    expect(saved.reopenedFor).toEqual(['u0', 'u1']);
    expect(Object.keys((saved.passHold as PassHold).students).sort()).toEqual([
      'ann',
      'u0',
      'u1',
    ]);
  });

  it('shows the row as closed classes with that student still to finish', async () => {
    const written = await reopenFor(['u1']);
    const saved = written['users/teacher-1/quiz_assignments/a-1'];
    const now = Date.now();
    const access = {
      'cl-1': ROWS['cl-1'],
      'cl-2': {
        ...ROWS['cl-2'],
        state: saved['periodAccess.cl-2.state'] as PeriodAccess['state'],
        closedAt: saved['periodAccess.cl-2.closedAt'] as number,
      },
    };
    const status = deriveAssignedStatus(
      {
        id: 'a-1',
        kind: 'quiz',
        title: 'Cells',
        status: 'active',
        createdAt: 0,
        perClass: true,
        classes: Object.entries(access).map(([key, a]) => ({
          key,
          label: a.label,
          access: a,
          started: 1,
          submitted: 1,
          total: 2,
          bell: null,
        })),
        closedAt: null,
        doneAt: null,
        openAt: null,
        closeAt: null,
        viewOnly: false,
        needsGrading: 0,
        passHold: saved.passHold as PassHold,
        publishesScores: true,
        scoresPublished: true,
      },
      now
    );
    expect(status.classes.map((c) => c.status)).toEqual(['closed', 'closed']);
    expect(status.bucket).toBe('active');
    expect(status.line).toMatchObject({
      kind: 'students-scheduled',
      students: [{ uid: 'u1', from: null }],
    });
  });
});
