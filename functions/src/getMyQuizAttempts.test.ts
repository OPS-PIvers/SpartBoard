import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn(), delete: vi.fn() },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import {
  handleGetMyQuizAttempts,
  type MyAttemptsDeps,
} from './getMyQuizAttempts';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const T = 1_700_000_000_000;
const RESPONSE = 'quiz_sessions/qs1/responses/u1';

const session = (over: StubData = {}): StubData => ({
  teacherUid: 't1',
  assignmentId: 'qs1',
  classIds: ['c1'],
  scoreVisibility: 'score-and-responses',
  publicQuestions: [
    { id: 'q1', type: 'MC', text: 'a', choices: ['A', 'B'] },
    { id: 'q2', type: 'MC', text: 'b', choices: ['C', 'D'] },
  ],
  ...over,
});

const calcKey = {
  questions: [
    {
      id: 'q1',
      type: 'FIB',
      text: 'Twice {a}',
      correctAnswer: '',
      points: 1,
      calc: {
        seed: 's',
        variables: [{ name: 'a', min: 4, max: 4, decimals: 0 }],
        formula: '2*a',
        tolerance: { kind: 'absolute', amount: 0 },
      },
    },
  ],
};

const key: StubData = {
  questions: [
    {
      id: 'q1',
      type: 'MC',
      text: 'a',
      correctAnswer: 'A',
      incorrectAnswers: ['B'],
      points: 1,
    },
    {
      id: 'q2',
      type: 'MC',
      text: 'b',
      correctAnswer: 'C',
      incorrectAnswers: ['D'],
      points: 1,
    },
  ],
};

const copy = (n: number, answers: StubData[], over: StubData = {}) => ({
  n,
  closed: true,
  studentUid: 'u1',
  submittedAt: T + n,
  score: null,
  answers,
  grading: { q1: { pointsAwarded: 1, feedback: 'ok' } },
  ...over,
});

function seed(over: Record<string, StubData | undefined> = {}) {
  const docs: Record<string, StubData> = {
    'quiz_sessions/qs1': session(),
    [RESPONSE]: { studentUid: 'u1', status: 'completed', completedAttempts: 3 },
    'users/t1/quiz_assignments/qs1': { questionSnapshot: [] },
    'users/t1/quiz_assignments/qs1/key/answers': key,
    [`${RESPONSE}/attempts/1`]: copy(1, [
      { questionId: 'q1', answer: 'B' },
      { questionId: 'q2', answer: 'C' },
    ]),
    [`${RESPONSE}/attempts/2`]: copy(2, [
      { questionId: 'q1', answer: 'A' },
      { questionId: 'q2', answer: 'C' },
    ]),
    [`${RESPONSE}/attempts/3`]: copy(3, [], { closed: false }),
    'quiz_sessions/qs1/attemptScores/u1': {
      attempts: [
        { n: 1, points: 1, max: 2, state: 'scored' },
        { n: 2, points: 2, max: 2, state: 'scored' },
      ],
    },
  };
  for (const [path, value] of Object.entries(over)) {
    if (value === undefined) delete docs[path];
    else docs[path] = value;
  }
  return makeStubFirestore(docs);
}

const deps = (stub: ReturnType<typeof seed>): MyAttemptsDeps => ({
  db: stub.db as unknown as MyAttemptsDeps['db'],
  now: () => T + 1000,
});

const call = (stub: ReturnType<typeof seed>, uid: string | null = 'u1') =>
  handleGetMyQuizAttempts(deps(stub), uid, {
    sessionId: 'qs1',
    responseKey: 'u1',
  });

describe('handleGetMyQuizAttempts', () => {
  it('returns closed attempts with list scores and graded answers', async () => {
    const { attempts } = await call(seed());
    expect(attempts.map((a) => a.n)).toEqual([1, 2]);
    expect(attempts.map((a) => a.score)).toEqual([50, 100]);
    expect(attempts.map((a) => a.points)).toEqual([
      { earned: 1, possible: 2 },
      { earned: 2, possible: 2 },
    ]);
    expect(attempts[0].answers).toEqual([
      { questionId: 'q1', answer: 'B', isCorrect: false },
      { questionId: 'q2', answer: 'C', isCorrect: true },
    ]);
    expect(attempts[0].grading).toEqual({
      q1: { pointsAwarded: 1, feedback: 'ok' },
    });
  });

  it.each([
    [
      'full marks across the recording and its addendum',
      { q1: 1, add: 1 },
      true,
    ],
    ['part marks', { q1: 1, add: 0 }, false],
    ['no grade yet', {}, undefined],
    ['an excused recording', { q1: 0, excused: true }, undefined],
  ])('marks a recorded answer with %s', async (_name, grade, isCorrect) => {
    const { q1, add, excused } = grade as {
      q1?: number;
      add?: number;
      excused?: boolean;
    };
    const stub = seed({
      'users/t1/quiz_assignments/qs1/key/answers': {
        questions: [
          { id: 'q1', type: 'free-response', points: 2, recording: true },
        ],
      },
      [`${RESPONSE}/attempts/1`]: copy(
        1,
        [
          {
            questionId: 'q1',
            answer: '',
            artifacts: [{ id: 'x1', kind: 'audio', slot: 'primary' }],
          },
        ],
        {
          grading: {
            ...(q1 === undefined
              ? {}
              : { q1: { pointsAwarded: q1, ...(excused ? { excused } : {}) } }),
            ...(add === undefined
              ? {}
              : { 'q1::addendum': { pointsAwarded: add } }),
          },
        }
      ),
    });
    const { attempts } = await call(stub);
    expect(attempts[0].answers?.[0].isCorrect).toBe(isCorrect);
  });

  it('reads the live attempt grade from the grade doc like the old copy', async () => {
    const answers = [
      { questionId: 'q1', answer: 'A' },
      { questionId: 'q2', answer: 'D' },
    ];
    const grading = { q1: { pointsAwarded: 0, feedback: 'redo' } };
    const live = {
      [RESPONSE]: {
        studentUid: 'u1',
        status: 'completed',
        completedAttempts: 2,
      },
      'quiz_sessions/qs1/attemptScores/u1': undefined,
    };
    const oldShape = await call(
      seed({
        ...live,
        [`${RESPONSE}/attempts/2`]: copy(2, answers, { score: 75, grading }),
      })
    );
    const unscored = Object.fromEntries(
      Object.entries(copy(2, answers)).filter(
        ([k]) => k !== 'score' && k !== 'grading'
      )
    );
    const newStub = seed({
      ...live,
      [`${RESPONSE}/attempts/2`]: unscored,
      'quiz_sessions/qs1/grades/u1': {
        score: 75,
        grading,
        attempt: 2,
        updatedAt: T + 10,
      },
    });
    const newShape = await call(newStub);
    expect(oldShape.attempts[1]).toMatchObject({ score: 75, grading });
    expect(newShape).toEqual(oldShape);
  });

  it("returns each copy's own choose-N pick only for its own attempt", async () => {
    const pick = (attempt: number) => ({
      attempt,
      bySection: { s1: ['q2'] },
      revived: ['q1'],
    });
    const stub = seed({
      [`${RESPONSE}/attempts/1`]: copy(1, [], { countedChoices: pick(1) }),
      [`${RESPONSE}/attempts/2`]: copy(2, [], { countedChoices: pick(1) }),
    });
    const { attempts } = await call(stub);
    expect(attempts[0].countedChoices).toEqual(pick(1));
    expect(attempts[1].countedChoices).toBeUndefined();
  });

  it('marks only the graded answer when an attempt holds every choice', async () => {
    const { attempts } = await call(
      seed({
        [`${RESPONSE}/attempts/1`]: copy(1, [
          { questionId: 'q1', answer: 'B', answeredAt: 1 },
          { questionId: 'q1', answer: 'A', answeredAt: 2, isCorrect: true },
        ]),
      })
    );
    expect(attempts[0].answers?.map((a) => a.isCorrect)).toEqual([
      false,
      undefined,
    ]);
  });

  it('leaves out answers and grades when only the score is shown', async () => {
    const { attempts } = await call(
      seed({ 'quiz_sessions/qs1': session({ scoreVisibility: 'score-only' }) })
    );
    expect(attempts).toHaveLength(2);
    expect(attempts[0].answers).toBeUndefined();
    expect(attempts[0].grading).toBeUndefined();
  });

  it('returns nothing while results are hidden or locked', async () => {
    expect(
      (
        await call(
          seed({ 'quiz_sessions/qs1': session({ scoreVisibility: 'none' }) })
        )
      ).attempts
    ).toEqual([]);
    expect(
      (
        await call(
          seed({
            [RESPONSE]: {
              studentUid: 'u1',
              status: 'completed',
              resultsLockedOut: true,
            },
          })
        )
      ).attempts
    ).toEqual([]);
  });

  it('hides earlier attempts during a retake', async () => {
    const { attempts } = await call(
      seed({ [RESPONSE]: { studentUid: 'u1', status: 'in-progress' } })
    );
    expect(attempts).toEqual([]);
  });

  it('shows scores only for a score-on-submit quiz with no publish', async () => {
    const { attempts } = await call(
      seed({
        'quiz_sessions/qs1': session({
          scoreVisibility: 'none',
          showScoreOnSubmit: true,
        }),
        [RESPONSE]: { studentUid: 'u1', status: 'completed', score: 90 },
      })
    );
    expect(attempts.map((a) => a.score)).toEqual([50, 100]);
    expect(attempts[0].answers).toBeUndefined();
  });

  it('holds calculated answers while the student can still retake', async () => {
    const shown = async (over: StubData) =>
      (
        await call(
          seed({
            'quiz_sessions/qs1': session({
              scoreVisibility: 'score-responses-and-answers',
              status: 'active',
              ...over,
            }),
            'users/t1/quiz_assignments/qs1/key/answers': calcKey,
          })
        )
      ).attempts;
    const held = await shown({ attemptLimit: 5 });
    expect(held).toHaveLength(2);
    expect(held[0].answers).toBeDefined();
    expect(held.map((a) => a.calcAnswers)).toEqual([undefined, undefined]);
    const spent = await shown({ attemptLimit: 3 });
    expect(spent.map((a) => a.calcAnswers)).toEqual([
      { q1: '8.00' },
      { q1: '8.00' },
    ]);
    const ended = await shown({ attemptLimit: null, status: 'ended' });
    expect(ended[0].calcAnswers).toEqual({ q1: '8.00' });
  });

  it('shows each attempt the calculated answer for its own level', async () => {
    const answers = [{ questionId: 'q1', answer: '8' }];
    const { attempts } = await call(
      seed({
        'quiz_sessions/qs1': session({
          scoreVisibility: 'score-responses-and-answers',
          sessionMode: 'student',
          status: 'ended',
        }),
        [RESPONSE]: {
          studentUid: 'u1',
          status: 'completed',
          completedAttempts: 3,
          modificationLevel: 1,
        },
        'users/t1/quiz_assignments/qs1/key/answers': {
          questions: [
            {
              id: 'q1',
              type: 'FIB',
              text: 'Twice {a}',
              correctAnswer: '',
              points: 1,
              calc: {
                seed: 's',
                variables: [{ name: 'a', min: 4, max: 4, decimals: 0 }],
                formula: '2*a',
                modifiedAnswer: '10',
              },
            },
          ],
        },
        [`${RESPONSE}/attempts/1`]: copy(1, answers, { modificationLevel: 0 }),
        [`${RESPONSE}/attempts/2`]: copy(2, answers),
      })
    );
    expect(attempts.map((a) => a.calcAnswers)).toEqual([
      { q1: '8.00' },
      { q1: '10.00' },
    ]);
  });

  it('follows a student override that hides results', async () => {
    const { attempts } = await call(
      seed({
        [RESPONSE]: {
          studentUid: 'u1',
          status: 'completed',
          resultsOverride: { mode: 'hidden' },
        },
      })
    );
    expect(attempts).toEqual([]);
  });

  it("refuses another student's response and signed-out callers", async () => {
    await expect(call(seed(), 'u2')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(call(seed(), null)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    await expect(
      handleGetMyQuizAttempts(deps(seed()), 'u1', {
        sessionId: 'qs1',
        responseKey: '../x',
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it("never returns a copy left by another student's occupancy of the key", async () => {
    const { attempts } = await call(
      seed({
        [`${RESPONSE}/attempts/1`]: copy(1, [], { studentUid: 'previous' }),
        [`${RESPONSE}/attempts/2`]: copy(2, [], { studentUid: undefined }),
      })
    );
    expect(attempts).toEqual([]);
  });

  it('falls back to the copy score when the list has no scored entry', async () => {
    const { attempts } = await call(
      seed({
        'quiz_sessions/qs1/attemptScores/u1': undefined,
        [`${RESPONSE}/attempts/2`]: copy(2, [], { score: 80 }),
      })
    );
    expect(attempts.map((a) => a.score)).toEqual([null, 80]);
  });

  it('applies the class gate to student tokens', async () => {
    const asToken = (claims: StubData, over: StubData = {}) =>
      handleGetMyQuizAttempts(
        deps(seed({ 'quiz_sessions/qs1': session(over) })),
        'u1',
        { sessionId: 'qs1', responseKey: 'u1' },
        claims
      );
    const sso = { studentRole: true, classIds: ['c1', 'c2'] };
    const pinA = { studentRole: true, pinLogin: true, classIds: ['c1'] };
    const pinB = { studentRole: true, pinLogin: true, classIds: ['c9'] };
    expect((await asToken(sso)).attempts).toHaveLength(2);
    expect((await asToken(pinA)).attempts).toHaveLength(2);
    await expect(asToken(pinB)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      asToken({ studentRole: true, classIds: ['c9'] })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(
      (await asToken(pinA, { classIds: [], classId: 'c1' })).attempts
    ).toHaveLength(2);
    expect((await asToken(sso, { classIds: [] })).attempts).toHaveLength(2);
    await expect(asToken(pinA, { classIds: [] })).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});

describe('Final score in getMyQuizAttemptsV1', () => {
  const ROW = 'grade_index/quiz__qs1__u1';
  const THREE = [
    { n: 1, points: 1, max: 2, state: 'scored' },
    { n: 2, points: 2, max: 2, state: 'scored' },
    { n: 3, points: 0, max: 2, state: 'scored' },
  ];
  const row = (over: StubData = {}): StubData => ({
    kind: 'quiz',
    sessionId: 'qs1',
    studentUid: 'u1',
    ownerUid: 't1',
    rosterId: null,
    assigned: true,
    state: 'scored',
    points: 0,
    max: 2,
    submittedAt: T,
    dueAt: null,
    attempts: THREE,
    ...over,
  });
  const column = (attemptPolicy: string, ownerUid = 't1'): StubData => ({
    kind: 'quiz',
    sessionId: 'qs1',
    ownerUid,
    attemptPolicy,
  });
  const withPolicy = (policy: string, over: Record<string, StubData> = {}) =>
    seed({ [ROW]: row(), 'gradebook_columns/qs1': column(policy), ...over });

  it('returns the highest attempt when the teacher picked Highest', async () => {
    const res = await call(withPolicy('highest'));
    expect(res.finalScore).toEqual({ policy: 'highest', score: 100 });
  });

  it('reads a row still at its pre-kind id', async () => {
    const res = await call(
      seed({
        'grade_index/qs1__u1': row(),
        'gradebook_columns/qs1': column('highest'),
      })
    );
    expect(res.finalScore).toEqual({ policy: 'highest', score: 100 });
  });

  it('returns the average when the teacher picked Average', async () => {
    const res = await call(withPolicy('average'));
    expect(res.finalScore).toEqual({ policy: 'average', score: 50 });
  });

  it('leaves it out for Latest, a missing column or another owner', async () => {
    for (const over of [
      { 'gradebook_columns/qs1': column('latest') },
      { 'gradebook_columns/qs1': undefined },
      { 'gradebook_columns/qs1': column('highest', 'someone-else') },
    ]) {
      const res = await call(seed({ [ROW]: row(), ...over }));
      expect(res.finalScore).toBeUndefined();
    }
  });

  it('leaves it out when results are hidden', async () => {
    const res = await call(
      withPolicy('highest', {
        'quiz_sessions/qs1': session({ scoreVisibility: 'none' }),
      })
    );
    expect(res.finalScore).toBeUndefined();
  });

  it('gives the score the teacher typed in the gradebook', async () => {
    const res = await call(
      withPolicy('highest', {
        'gradebook_marks/qs1__u1': {
          kind: 'quiz',
          sessionId: 'qs1',
          studentUid: 'u1',
          ownerUid: 't1',
          override: { points: 1, at: T },
        },
      })
    );
    expect(res.finalScore).toEqual({ policy: 'override', score: 50 });
  });

  it('waits until the gradebook holds the attempt just submitted', async () => {
    const res = await call(
      withPolicy('highest', {
        [ROW]: row({ attempts: THREE.slice(0, 2) }),
      })
    );
    expect(res.finalScore).toBeUndefined();
  });

  it('waits while the latest attempt still needs a grade', async () => {
    const attempts = [
      { n: 1, points: 2, max: 2, state: 'scored' },
      { n: 2, points: 2, max: 2, state: 'scored' },
      { n: 3, points: null, max: 2, state: 'awaiting-grade' },
    ];
    const res = await call(
      withPolicy('highest', {
        [ROW]: row({ state: 'awaiting-grade', points: null, attempts }),
      })
    );
    expect(res.finalScore).toBeUndefined();
  });

  it("ignores another student's row", async () => {
    const res = await call(
      withPolicy('highest', { [ROW]: row({ studentUid: 'u2' }) })
    );
    expect(res.finalScore).toBeUndefined();
  });
});

describe('answers and a pass on the student doc', () => {
  it('holds the answers while the pass lets them try again', async () => {
    const calcAnswers = async (over: StubData) =>
      (
        await call(
          seed({
            'quiz_sessions/qs1': session({
              scoreVisibility: 'score-responses-and-answers',
              status: 'active',
              attemptLimit: 5,
              periodAccess: {
                c1: { state: 'closed', closedAt: T - 3_600_000 },
              },
              ...over,
            }),
            'quiz_sessions/qs1/student_times/u1': {
              studentAccess: { u1: T + 3_600_000 },
            },
            [RESPONSE]: {
              studentUid: 'u1',
              classId: 'c1',
              status: 'completed',
              completedAttempts: 3,
            },
            'users/t1/quiz_assignments/qs1/key/answers': calcKey,
          })
        )
      ).attempts[0].calcAnswers;
    expect(await calcAnswers({})).toEqual({ q1: '8.00' });
    expect(await calcAnswers({ studentTimesHidden: true })).toBeUndefined();
  });
});
