import { describe, it, expect, vi, beforeEach } from 'vitest';

type Doc = Record<string, unknown>;
interface Store {
  docs: Record<string, Doc | undefined>;
  updates: Array<[string, Doc]>;
  queries: unknown[];
  onQuery?: () => void;
  failing?: string;
}

const store = vi.hoisted<Store>(() => ({ docs: {}, updates: [], queries: [] }));

vi.mock('@/config/firebase', () => ({ db: {} }));

vi.mock('firebase/firestore', () => {
  interface Snap {
    exists: () => boolean;
    data: () => Doc | undefined;
  }
  const snap = (path: string): Snap => ({
    exists: () => store.docs[path] !== undefined,
    data: () => store.docs[path],
  });
  return {
    doc: (base: unknown, ...segs: string[]) =>
      typeof base === 'string' ? [base, ...segs].join('/') : segs.join('/'),
    collection: (base: string, name: string) => `${base}/${name}`,
    where: (...args: unknown[]) => ({ where: args }),
    query: (coll: string, ...filters: unknown[]) => ({ coll, filters }),
    getDoc: (path: string) =>
      path === store.failing
        ? Promise.reject(new Error('denied'))
        : Promise.resolve(snap(path)),
    getDocs: (from: string | { coll: string; filters: unknown[] }) => {
      const q = typeof from === 'string' ? { coll: from, filters: [] } : from;
      store.queries.push(q);
      store.onQuery?.();
      const prefix = `${q.coll}/`;
      const docs = Object.keys(store.docs)
        .filter(
          (p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/')
        )
        .filter(
          (p) =>
            q.coll.endsWith('/student_times') ||
            ['joined', 'in-progress'].includes(String(store.docs[p]?.status))
        )
        .map((p) => ({
          ref: p,
          id: p.slice(prefix.length),
          data: () => store.docs[p],
        }));
      return Promise.resolve({ docs });
    },
    runTransaction: (
      _db: unknown,
      fn: (tx: {
        get: (p: string) => Promise<Snap>;
        update: (p: string, d: Doc) => void;
      }) => Promise<void>
    ) =>
      fn({
        get: (p) => Promise.resolve(snap(p)),
        update: (p, d) => {
          store.updates.push([p, d]);
        },
      }),
  };
});

import {
  finalizeClassQuizResponses,
  finalizeOpenQuizResponses,
} from '@/utils/quizFinalizeOpenResponses';

const NOW = 1_700_000_000_000;
const S = 'quiz_sessions/s1';

beforeEach(() => {
  store.docs = {};
  store.updates = [];
  store.queries = [];
  store.onQuery = undefined;
  store.failing = undefined;
});

describe('finalizeOpenQuizResponses', () => {
  it('turns in joined and in-progress rows, including frozen and held ones, and leaves completed rows alone', async () => {
    store.docs[S] = {
      status: 'ended',
      completenessModel: 1,
      publicQuestions: [{ id: 'q1' }, { id: 'q2' }],
    };
    store.docs[`${S}/responses/held`] = {
      status: 'in-progress',
      partHeld: true,
      answers: [{ questionId: 'q1', status: 'draft', answer: 'a' }],
    };
    store.docs[`${S}/responses/scanFirst`] = {
      status: 'joined',
      answers: [{ questionId: 'q2', status: 'submitted', answer: 'b' }],
    };
    store.docs[`${S}/responses/done`] = { status: 'completed', answers: [] };

    await finalizeOpenQuizResponses('s1', NOW);

    const byId: Record<string, Doc> = Object.fromEntries(
      store.updates.map(([p, d]) => [p.split('/').pop(), d])
    );
    expect(Object.keys(byId).sort()).toEqual(['held', 'scanFirst']);
    expect(byId.held).toMatchObject({
      status: 'completed',
      submittedAt: NOW,
      unlocked: false,
      completedAttempts: 1,
    });
    expect(byId.held.answers).toEqual([
      { questionId: 'q1', status: 'submitted', answer: 'a' },
      expect.objectContaining({ questionId: 'q2', unresponded: 'abandoned' }),
    ]);
    expect(byId.scanFirst).toMatchObject({ status: 'completed' });
  });

  it('reads the question list from the content doc on a per-period session', async () => {
    store.docs[S] = {
      status: 'ended',
      completenessModel: 1,
      questionsInContent: true,
    };
    store.docs[`${S}/content/questions`] = { publicQuestions: [{ id: 'q9' }] };
    store.docs[`${S}/responses/r1`] = { status: 'joined', answers: [] };

    await finalizeOpenQuizResponses('s1', NOW);

    expect(store.updates).toHaveLength(1);
    expect(store.updates[0][1].answers).toEqual([
      expect.objectContaining({ questionId: 'q9', unresponded: 'abandoned' }),
    ]);
    expect(store.updates[0][1]).not.toHaveProperty('completedAttempts');
  });

  it('leaves a scanned written-answers row the student never opened', async () => {
    store.docs[S] = { status: 'ended', publicQuestions: [{ id: 'q1' }] };
    store.docs[`${S}/responses/scan`] = {
      status: 'joined',
      paperWrittenBatchId: 'b1',
      answers: [{ questionId: 'q1', status: 'submitted', answer: 'x' }],
    };
    store.docs[`${S}/responses/joinedOnDevice`] = {
      status: 'joined',
      paperWrittenBatchId: 'b1',
      lastWriteAt: { seconds: 1 },
      answers: [],
    };

    await finalizeOpenQuizResponses('s1', NOW);

    expect(store.updates.map(([p]) => p.split('/').pop())).toEqual([
      'joinedOnDevice',
    ]);
  });

  it('does nothing when the teacher reopened before the turn-in ran', async () => {
    store.docs[S] = { status: 'paused', publicQuestions: [{ id: 'q1' }] };
    store.docs[`${S}/responses/r1`] = { status: 'in-progress', answers: [] };
    await finalizeOpenQuizResponses('s1', NOW);
    expect(store.updates).toHaveLength(0);
  });

  it('skips rows once a Reopen lands while the turn-in runs', async () => {
    store.docs[S] = { status: 'ended', publicQuestions: [{ id: 'q1' }] };
    store.docs[`${S}/responses/r1`] = { status: 'in-progress', answers: [] };
    store.onQuery = () => {
      store.docs[S] = { ...store.docs[S], status: 'paused' };
    };
    await finalizeOpenQuizResponses('s1', NOW);
    expect(store.updates).toHaveLength(0);
  });

  it('does nothing when the session is gone', async () => {
    store.docs[`${S}/responses/r1`] = { status: 'joined', answers: [] };
    await finalizeOpenQuizResponses('s1', NOW);
    expect(store.updates).toHaveLength(0);
    expect(store.queries).toHaveLength(0);
  });
});

describe('finalizeClassQuizResponses', () => {
  const CLOSED_AT = 5;
  const session = (p1: Doc, extra: Doc = {}) => ({
    status: 'active',
    publicQuestions: [{ id: 'q1' }],
    periodAccess: { p1: { label: 'P1', ...p1 }, p2: { state: 'open' } },
    ...extra,
  });
  const open = (id: string, extra: Doc) => {
    store.docs[`${S}/responses/${id}`] = {
      status: 'in-progress',
      studentUid: id,
      answers: [],
      ...extra,
    };
  };
  const turnedIn = () => store.updates.map(([p]) => p.split('/').pop()).sort();

  it("turns in the closed class's open rows, PIN joiners by its label included", async () => {
    store.docs[S] = session({ state: 'closed', closedAt: CLOSED_AT });
    open('a', { classId: 'p1' });
    open('pin', { classPeriod: 'P1' });
    open('b', { classId: 'p2' });
    open('otherPin', { classPeriod: 'P2' });
    await finalizeClassQuizResponses('s1', 'p1', CLOSED_AT, NOW);
    expect(turnedIn()).toEqual(['a', 'pin']);
    expect(store.updates[0][1]).toMatchObject({ status: 'completed' });
  });

  it('leaves students let in, scheduled for later, reopened for, or reopened to keep working', async () => {
    store.docs[S] = session(
      { state: 'closed', closedAt: CLOSED_AT },
      {
        studentAccess: {
          pass: NOW + 1,
          expired: NOW - 1,
          later: NOW + 2000,
        },
        studentAccessFrom: { later: NOW + 1000 },
        reopenedFor: ['picked'],
      }
    );
    for (const id of ['pass', 'expired', 'picked', 'plain', 'later'])
      open(id, { classId: 'p1' });
    open('unlocked', { classId: 'p1', unlocked: true });
    open('reopen', { classId: 'p1', unlocked: true, unlockKind: 'reopen' });
    await finalizeClassQuizResponses('s1', 'p1', CLOSED_AT, NOW);
    expect(turnedIn()).toEqual(['expired', 'plain', 'unlocked']);
  });

  it("goes by a student's own doc once the session hides times", async () => {
    store.docs[S] = session(
      { state: 'closed', closedAt: CLOSED_AT },
      { studentTimesHidden: true, studentAccess: { ended: NOW + 1000 } }
    );
    store.docs[`${S}/student_times/pass`] = {
      studentAccess: { pass: NOW + 1000 },
    };
    store.docs[`${S}/student_times/ended`] = {
      studentAccess: { ended: NOW - 1 },
    };
    for (const id of ['pass', 'ended', 'plain']) open(id, { classId: 'p1' });
    await finalizeClassQuizResponses('s1', 'p1', CLOSED_AT, NOW);
    expect(turnedIn()).toEqual(['ended', 'plain']);
  });

  it('leaves own times the server has not put back yet', async () => {
    const mark = { openAt: NOW - 1000 };
    store.docs[S] = session(
      { state: 'closed', closedAt: CLOSED_AT },
      {
        studentOwnTimes: { letIn: mark, cleared: mark, over: mark },
        studentAccess: { letIn: NOW - 1, over: NOW - 1, other: NOW - 1 },
        studentAccessFrom: { over: NOW - 1000 },
      }
    );
    for (const id of ['letIn', 'cleared', 'over', 'other'])
      open(id, { classId: 'p1' });
    await finalizeClassQuizResponses('s1', 'p1', CLOSED_AT, NOW);
    expect(turnedIn()).toEqual(['other', 'over']);
  });

  describe('with a Closes of their own and no Opens', () => {
    const A = 'users/t1/quiz_assignments/s1';
    const own = (closeAt: number, more = {}) => ({
      closeAt,
      classId: 'p1',
      ...more,
    });
    const run = (ownTimesByStudentUid: Doc | undefined, gate: Doc = {}) => {
      store.docs[S] = session(
        { state: 'closed', closedAt: CLOSED_AT },
        {
          teacherUid: 't1',
          studentOwnTimes: { marked: { withClass: true } },
          ...gate,
        }
      );
      if (ownTimesByStudentUid) store.docs[A] = { ownTimesByStudentUid };
      for (const id of ['marked', 'plain']) open(id, { classId: 'p1' });
      return finalizeClassQuizResponses('s1', 'p1', CLOSED_AT, NOW);
    };

    it('leaves a later Closes open before the pass arrives', async () => {
      await run({ marked: own(NOW + 1000) });
      expect(turnedIn()).toEqual(['plain']);
    });

    it('leaves it open with the pass running', async () => {
      const pass = { from: CLOSED_AT, until: NOW + 1000 };
      await run(
        { marked: own(NOW + 1000, pass) },
        {
          studentAccess: { marked: pass.until },
          studentAccessFrom: { marked: pass.from },
        }
      );
      expect(turnedIn()).toEqual(['plain']);
    });

    it.each([
      ['is over', own(NOW - 1000)],
      ['was cleared in the monitor', own(NOW + 1000, { until: NOW + 1000 })],
    ])('submits when the Closes %s', async (_n, record) => {
      await run({ marked: record });
      expect(turnedIn()).toEqual(['marked', 'plain']);
    });

    it('leaves it to the server when the own times cannot be read', async () => {
      store.failing = A;
      await run({ marked: own(NOW - 1000) });
      expect(turnedIn()).toEqual(['plain']);
    });

    it('leaves it to the server when there is no record of the own times', async () => {
      await run(undefined);
      expect(turnedIn()).toEqual(['plain']);
    });

    it('checks again as it submits', async () => {
      store.onQuery = () => {
        store.docs[A] = { ownTimesByStudentUid: { marked: own(NOW + 1000) } };
      };
      await run({ marked: own(NOW - 1000) });
      expect(turnedIn()).toEqual(['plain']);
    });
  });

  it('does nothing once the class was reopened, is only Ready, or was closed again later', async () => {
    open('a', { classId: 'p1' });
    store.docs[S] = session({ state: 'open', closedAt: null });
    await finalizeClassQuizResponses('s1', 'p1', CLOSED_AT, NOW);
    store.docs[S] = session({ state: 'closed' });
    await finalizeClassQuizResponses('s1', 'p1', CLOSED_AT, NOW);
    store.docs[S] = session({ state: 'closed', closedAt: CLOSED_AT + 100 });
    await finalizeClassQuizResponses('s1', 'p1', CLOSED_AT, NOW);
    expect(store.updates).toHaveLength(0);
  });

  it('skips rows once the class reopens while the turn-in runs', async () => {
    store.docs[S] = session({ state: 'closed', closedAt: CLOSED_AT });
    open('a', { classId: 'p1' });
    store.onQuery = () => {
      store.docs[S] = session({ state: 'open', closedAt: null });
    };
    await finalizeClassQuizResponses('s1', 'p1', CLOSED_AT, NOW);
    expect(store.updates).toHaveLength(0);
  });
});
