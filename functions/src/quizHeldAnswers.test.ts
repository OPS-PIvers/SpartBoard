import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: { FieldValue: { delete: () => STUB_FIELD_DELETE } },
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import { makeStubFirestore, STUB_FIELD_DELETE } from './testing/stubFirestore';
import {
  handleHeldAnswersKey,
  handleHeldAnswersResponse,
  handleHeldAnswersSession,
  heldAnswersPatch,
  holdsAnswers,
  nextRunEndAt,
  runReleaseHeldAnswers,
} from './quizHeldAnswers';

type Doc = Record<string, unknown>;
type Db = Parameters<typeof runReleaseHeldAnswers>[0];

const NOW = 10_000_000;
const GRACE = 120_000;
const LEVEL = 'score-responses-and-answers';
const SESSION = 'quiz_sessions/a1';
const RESPONSE = `${SESSION}/responses/k1`;
const KEY = { q1: 'Paris', q2: 'Rome' };
const SOURCE = {
  revealedAnswers: KEY,
  revealedRubricExamples: { q2: { c1: 'Good' } },
  revealedExplanations: { q1: { explanation: 'Why' } },
};

const session = (over: Doc = {}): Doc => ({
  teacherUid: 't1',
  assignmentId: 'a1',
  status: 'active',
  attemptLimit: 2,
  scoreVisibility: LEVEL,
  ...over,
});
const response = (over: Doc = {}): Doc => ({
  studentUid: 's1',
  status: 'completed',
  completedAttempts: 1,
  ...over,
});

const world = (over: { session?: Doc; response?: Doc; source?: Doc } = {}) => {
  const stub = makeStubFirestore({
    [SESSION]: session(over.session),
    [RESPONSE]: response(over.response),
    'users/t1/quiz_assignments/a1': {},
    'users/t1/quiz_assignments/a1/key/published': over.source ?? SOURCE,
  });
  return { ...stub, db: stub.db as unknown as Db };
};
let clockNow = NOW;
const clock = () => clockNow;
beforeEach(() => {
  clockNow = NOW;
});

describe('holdsAnswers', () => {
  const pa = (row: Doc, other: Doc = { state: 'open' }) => ({
    periodAccess: { c1: row, c2: other },
  });
  it.each<[string, Doc, Doc, boolean]>([
    ['an attempt is left', {}, {}, true],
    ['attempts are unlimited', { attemptLimit: null }, {}, true],
    ['the run is paused', { status: 'paused' }, {}, true],
    [
      'the run ended within the grace',
      { status: 'ended', endedAt: NOW - GRACE + 1 },
      {},
      true,
    ],
    [
      'the run ended after its close time',
      { status: 'ended', endedAt: NOW, closeAt: 1 },
      {},
      false,
    ],
    [
      'the last attempt is used as the run ends',
      { status: 'ended', endedAt: NOW },
      { completedAttempts: 2 },
      false,
    ],
    [
      'the grace after the end is over',
      { status: 'ended', endedAt: NOW - GRACE },
      {},
      false,
    ],
    ['the close time is ahead', { closeAt: NOW + 1 }, {}, true],
    ['the close grace is running', { closeAt: NOW - 1 }, {}, true],
    [
      'the student was let in past the close',
      { closeAt: 1, studentAccess: { s1: NOW + 1 } },
      {},
      true,
    ],
    [
      'only another class closed',
      pa({ state: 'open' }, { state: 'closed', closedAt: 1 }),
      { classId: 'c1' },
      true,
    ],
    [
      'the class is paused',
      pa({ state: 'paused', closedAt: 1 }),
      { classId: 'c1' },
      true,
    ],
    [
      'the class has not opened',
      pa({ state: 'closed', closedAt: null }),
      { classId: 'c1' },
      true,
    ],
    [
      'the class is unknown and one is open',
      pa({ state: 'closed', closedAt: 1 }),
      {},
      true,
    ],
    ['no attempts are left', {}, { completedAttempts: 2 }, false],
    [
      'a submitted attempt was never counted',
      { attemptLimit: 1 },
      { completedAttempts: undefined },
      false,
    ],
    [
      'a dropped attempt used the last slot',
      {},
      { discardedAttempts: 1 },
      false,
    ],
    ['the run ended', { status: 'ended', attemptLimit: null }, {}, false],
    ['the close time passed', { closeAt: NOW - GRACE }, {}, false],
    [
      'the class closed',
      pa({ state: 'closed', closedAt: 1 }),
      { classId: 'c1' },
      false,
    ],
    [
      'the class reached its close time',
      pa({ state: 'open', closeAt: NOW - GRACE }),
      { classId: 'c1' },
      false,
    ],
  ])('when %s', (_name, s, r, held) => {
    expect(holdsAnswers(session(s), response(r), NOW)).toBe(held);
  });
});

describe('nextRunEndAt', () => {
  it('is the soonest close or pass end still ahead', () => {
    expect(
      nextRunEndAt(
        session({
          closeAt: NOW + 900_000,
          periodAccess: { c1: { closeAt: NOW + 5 }, c2: { closeAt: 5 } },
          studentAccess: { s1: NOW + 300_000 },
        }),
        NOW
      )
    ).toBe(NOW + 5 + GRACE);
    expect(nextRunEndAt(session(), NOW)).toBeNull();
    expect(
      nextRunEndAt(session({ status: 'ended', closeAt: NOW + 5 }), NOW)
    ).toBeNull();
    expect(
      nextRunEndAt(session({ status: 'ended', endedAt: NOW - 1 }), NOW)
    ).toBe(NOW - 1 + GRACE);
  });
});

describe('heldAnswersPatch', () => {
  const patch = (s: Doc, r: Doc, assignment: Doc = {}) =>
    heldAnswersPatch(
      { source: SOURCE, assignment },
      session(s),
      response(r),
      'k1',
      NOW
    );

  it('takes back every key field while attempts remain, and nothing else', () => {
    expect(
      patch(
        {},
        {
          score: 50,
          revealedAnswers: KEY,
          revealedRubrics: { q2: {} },
          resultsOverride: { mode: 'shown', revealedExplanations: {} },
        }
      )
    ).toEqual({
      revealedAnswers: STUB_FIELD_DELETE,
      'resultsOverride.revealedExplanations': STUB_FIELD_DELETE,
    });
    expect(patch({}, { score: 50 })).toBeNull();
  });

  it('releases explanations only while the assignment shows them', () => {
    const r = { completedAttempts: 2 };
    expect(patch({}, r)).toEqual({
      revealedAnswers: KEY,
      revealedRubricExamples: SOURCE.revealedRubricExamples,
    });
    expect(
      patch({}, r, { sessionOptions: { showExplanations: true } })
    ).toMatchObject({ revealedExplanations: SOURCE.revealedExplanations });
  });

  it('never releases to an open attempt, a hidden student or a lower level', () => {
    const over = { status: 'ended' };
    expect(patch(over, { status: 'in-progress' })).toBeNull();
    expect(patch(over, { resultsOverride: { mode: 'hidden' } })).toBeNull();
    expect(
      patch({ ...over, scoreVisibility: 'score-and-responses' }, {})
    ).toBeNull();
    expect(patch({ ...over, scoreVisibility: undefined }, {})).toBeNull();
  });

  it('releases a per-student publish into its override until it expires', () => {
    const s = { status: 'ended', scoreVisibility: undefined };
    const override = { mode: 'shown', visibility: LEVEL };
    expect(patch(s, { resultsOverride: override })).toEqual({
      'resultsOverride.revealedAnswers': KEY,
      'resultsOverride.revealedRubricExamples': SOURCE.revealedRubricExamples,
    });
    expect(
      patch(s, { resultsOverride: { ...override, expiresAt: NOW } })
    ).toBeNull();
  });
});

describe('handleHeldAnswersResponse', () => {
  const run = (w: ReturnType<typeof world>, before?: Doc) =>
    handleHeldAnswersResponse(
      w.db,
      'a1',
      'k1',
      before,
      w.store.get(RESPONSE),
      clock
    );

  it('releases when the last attempt is submitted', async () => {
    const w = world({ response: { completedAttempts: 2 } });
    expect(await run(w, response({ status: 'in-progress' }))).toBe(true);
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual(KEY);
    expect(await run(w, response())).toBe(false);
  });

  it('never fights an older client that writes the key back', async () => {
    const w = world({ response: { revealedAnswers: KEY } });
    expect(await run(w, response())).toBe(false);
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual(KEY);
    w.store.set(SESSION, session({ status: 'ended' }));
    w.store.set(RESPONSE, response({ revealedAnswers: { q1: 'Old' } }));
    expect(await run(w, response())).toBe(true);
    expect(await run(w, response())).toBe(false);
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual({ q1: 'Old' });
  });

  it('takes the key back when a new attempt starts', async () => {
    const w = world({
      response: {
        status: 'in-progress',
        revealedAnswers: KEY,
        resultsOverride: { mode: 'shown', revealedAnswers: KEY },
      },
    });
    expect(await run(w, response({ revealedAnswers: KEY }))).toBe(true);
    expect(w.store.get(RESPONSE)).not.toHaveProperty('revealedAnswers');
    expect(w.writes).toContainEqual({
      op: 'update',
      path: RESPONSE,
      data: {
        revealedAnswers: STUB_FIELD_DELETE,
        'resultsOverride.revealedAnswers': STUB_FIELD_DELETE,
      },
    });
  });

  it('takes back a key that arrives with a submission', async () => {
    const w = world({ response: { revealedAnswers: KEY } });
    expect(await run(w, response({ status: 'in-progress' }))).toBe(true);
    expect(w.store.get(RESPONSE)).not.toHaveProperty('revealedAnswers');
  });

  it('leaves a quiz published before keys were held as it is', async () => {
    const w = world({ response: { revealedAnswers: KEY } });
    w.store.delete('users/t1/quiz_assignments/a1/key/published');
    expect(await run(w)).toBe(false);
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual(KEY);
  });

  it('schedules the check for a student published on their own', async () => {
    const w = world({
      session: { scoreVisibility: undefined, closeAt: NOW + 5 },
      response: { resultsOverride: { mode: 'shown', visibility: LEVEL } },
    });
    expect(await run(w)).toBe(false);
    expect(w.store.get(SESSION)?.answerHold).toEqual({
      until: NOW + 5 + GRACE,
    });
  });

  it('reads nothing for an answer save', async () => {
    const w = world({ response: { status: 'in-progress' } });
    await run(w);
    w.store.set(RESPONSE, response({ lastWriteAt: 2 }));
    await run(w, response({ lastWriteAt: 1 }));
    expect(w.reads).toEqual([]);
  });
});

describe('handleHeldAnswersKey', () => {
  const run = (w: ReturnType<typeof world>, uid = 't1') =>
    handleHeldAnswersKey(w.db, uid, 'a1', clock);

  it('replaces a released key after the teacher corrects an answer', async () => {
    const w = world({
      session: { closeAt: 1 },
      response: {
        revealedAnswers: { q1: 'Pari', q2: 'Rome' },
        revealedRubricExamples: { q9: { c1: 'Gone' } },
      },
      source: { revealedAnswers: KEY },
    });
    expect(await run(w)).toBe(1);
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual(KEY);
    expect(w.store.get(RESPONSE)).not.toHaveProperty('revealedRubricExamples');
    expect(await run(w)).toBe(0);
  });

  it('keeps explanations published before the teacher switched them off', async () => {
    const w = world({
      session: { closeAt: 1 },
      response: {
        revealedAnswers: KEY,
        revealedRubricExamples: SOURCE.revealedRubricExamples,
        revealedExplanations: SOURCE.revealedExplanations,
      },
    });
    expect(await run(w)).toBe(0);
  });

  it('takes the key back on a quiz published before keys were held', async () => {
    const w = world({ response: { revealedAnswers: KEY } });
    expect(await run(w)).toBe(1);
    expect(w.store.get(RESPONSE)).not.toHaveProperty('revealedAnswers');
  });

  it("ignores a key stored under another teacher's quiz id", async () => {
    const w = world({ response: { revealedAnswers: KEY } });
    expect(await run(w, 't2')).toBe(0);
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual(KEY);
  });

  it('never puts an old key back when two corrections overlap', async () => {
    const w = world({
      session: { closeAt: 1 },
      response: { revealedAnswers: { q1: 'First' } },
      source: { revealedAnswers: { q1: 'Second' } },
    });
    const db = w.db as unknown as {
      runTransaction: (fn: unknown) => Promise<unknown>;
    };
    const real = db.runTransaction.bind(db);
    let overlapped = false;
    db.runTransaction = async (fn) => {
      if (!overlapped) {
        overlapped = true;
        w.store.set('users/t1/quiz_assignments/a1/key/published', {
          revealedAnswers: { q1: 'Third' },
        });
        await run(w);
      }
      return real(fn);
    };
    await run(w);
    expect(overlapped).toBe(true);
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual({ q1: 'Third' });
  });

  it('settles the rest of the class when one response fails', async () => {
    const w = world({ response: { completedAttempts: 2 } });
    for (let i = 2; i <= 15; i++)
      w.store.set(
        `${SESSION}/responses/k${i}`,
        response({ completedAttempts: 2 })
      );
    const db = w.db as unknown as {
      runTransaction: (fn: unknown) => Promise<unknown>;
    };
    const real = db.runTransaction.bind(db);
    let calls = 0;
    db.runTransaction = (fn) =>
      ++calls === 1 ? Promise.reject(new Error('one bad')) : real(fn);
    await expect(run(w)).rejects.toThrow('one bad');
    const released = [...w.store.entries()].filter(
      ([path, d]) => path.includes('/responses/') && d.revealedAnswers
    );
    expect(released).toHaveLength(14);
  });
});

describe('handleHeldAnswersSession', () => {
  const change = async (w: ReturnType<typeof world>, to: Doc) => {
    const before = w.store.get(SESSION) ?? {};
    const after = { ...before, ...to };
    w.store.set(SESSION, after);
    return handleHeldAnswersSession(w.db, 'a1', before, after, clock);
  };

  it('releases after End, takes back on Reopen, and releases on a lower limit', async () => {
    const w = world({ session: { attemptLimit: null } });
    expect(await change(w, { status: 'ended', endedAt: NOW })).toBe(0);
    expect(w.store.get(SESSION)?.answerHold).toEqual({ until: NOW + GRACE });
    clockNow = NOW + GRACE;
    expect((await runReleaseHeldAnswers(w.db, clock)).changed).toBe(1);
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual(KEY);
    expect(await change(w, { status: 'paused' })).toBe(1);
    expect(w.store.get(RESPONSE)).not.toHaveProperty('revealedAnswers');
    expect(await change(w, { attemptLimit: 1 })).toBe(1);
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual(KEY);
  });

  it('ignores a pause and its own marker', async () => {
    const w = world();
    await change(w, { status: 'paused' });
    await change(w, { answerHold: { until: 5 } });
    expect(w.reads).toEqual([]);
  });
});

describe('runReleaseHeldAnswers', () => {
  it('releases after the close time with no one online', async () => {
    const w = world({
      session: { closeAt: NOW + 5, answerHold: { until: NOW + 5 + GRACE } },
    });
    expect((await runReleaseHeldAnswers(w.db, clock)).checked).toBe(0);
    clockNow = NOW + 5 + GRACE;
    expect(await runReleaseHeldAnswers(w.db, clock)).toEqual({
      checked: 1,
      changed: 1,
      failed: 0,
    });
    expect(w.store.get(RESPONSE)?.revealedAnswers).toEqual(KEY);
    expect(w.store.get(SESSION)).not.toHaveProperty('answerHold');
  });

  it('moves on to the next class close', async () => {
    const w = world({
      session: {
        answerHold: { until: NOW },
        periodAccess: {
          c1: { state: 'open', closeAt: NOW - GRACE },
          c2: { state: 'open', closeAt: NOW + 50 },
        },
      },
      response: { classId: 'c2' },
    });
    await runReleaseHeldAnswers(w.db, clock);
    expect(w.store.get(RESPONSE)).not.toHaveProperty('revealedAnswers');
    expect(w.store.get(SESSION)?.answerHold).toEqual({
      until: NOW + 50 + GRACE,
    });
  });
});
