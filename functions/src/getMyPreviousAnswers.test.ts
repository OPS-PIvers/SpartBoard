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

import { handleGetMyPreviousAnswers } from './getMyPreviousAnswers';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const RESPONSE = 'quiz_sessions/qs1/responses/u1';

const session = (over: StubData = {}): StubData => ({
  teacherUid: 't1',
  assignmentId: 'qs1',
  classIds: ['c1'],
  showPreviousAnswers: true,
  sessionMode: 'student',
  publicQuestions: [],
  ...over,
});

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
      type: 'MA',
      text: 'b',
      correctAnswer: 'C|D',
      incorrectAnswers: ['E', 'F'],
      points: 2,
      allowPartialCredit: true,
    },
    {
      id: 'q3',
      type: 'free-response',
      text: 'c',
      correctAnswer: '',
      points: 4,
    },
    {
      id: 'q4',
      type: 'FIB',
      text: 'd',
      correctAnswer: 'paris',
      points: 1,
    },
  ],
};

const copy = (n: number, answers: StubData[], over: StubData = {}) => ({
  n,
  closed: true,
  studentUid: 'u1',
  submittedAt: n,
  answers,
  ...over,
});

const ANSWERS = [
  { questionId: 'q1', answer: 'B' },
  { questionId: 'q2', answer: 'C|E' },
  { questionId: 'q3', answer: '<p>An essay</p>' },
  { questionId: 'q4', answer: 'Paris' },
];

function seed(over: Record<string, StubData | undefined> = {}) {
  const docs: Record<string, StubData> = {
    'quiz_sessions/qs1': session(),
    [RESPONSE]: { studentUid: 'u1', status: 'joined', completedAttempts: 2 },
    'users/t1/quiz_assignments/qs1': { questionSnapshot: [] },
    'users/t1/quiz_assignments/qs1/key/answers': key,
    [`${RESPONSE}/attempts/1`]: copy(1, [{ questionId: 'q1', answer: 'A' }]),
    [`${RESPONSE}/attempts/2`]: copy(2, ANSWERS),
  };
  for (const [path, value] of Object.entries(over)) {
    if (value === undefined) delete docs[path];
    else docs[path] = value;
  }
  return makeStubFirestore(docs);
}

const call = (stub: ReturnType<typeof seed>, uid: string | null = 'u1') =>
  handleGetMyPreviousAnswers(
    {
      db: stub.db as unknown as Parameters<
        typeof handleGetMyPreviousAnswers
      >[0]['db'],
    },
    uid,
    { sessionId: 'qs1', responseKey: 'u1' }
  );

describe('handleGetMyPreviousAnswers', () => {
  it('returns only what the student entered on the last attempt when marks are off', async () => {
    const out = await call(seed());
    expect(out.attempt).toBe(2);
    expect(out.answers).toEqual(ANSWERS);
  });

  it('marks answers only when the teacher turned marks on', async () => {
    const out = await call(
      seed({ 'quiz_sessions/qs1': session({ showPreviousVerdicts: true }) })
    );
    const byId = new Map(out.answers.map((a) => [a.questionId, a]));
    expect(byId.get('q1')).toMatchObject({ isCorrect: false });
    expect(byId.get('q2')).toMatchObject({
      isCorrect: false,
      rightPicks: ['C'],
    });
    // Choice points could reveal the key size.
    expect(byId.get('q1')?.earnedPoints).toBeUndefined();
    expect(byId.get('q2')?.earnedPoints).toBeUndefined();
    expect(byId.get('q2')?.possiblePoints).toBeUndefined();
    expect(byId.get('q4')).toMatchObject({ isCorrect: true, earnedPoints: 1 });
    // An ungraded written answer gets no mark and no score.
    expect(byId.get('q3')).toEqual({
      questionId: 'q3',
      answer: '<p>An essay</p>',
    });
  });

  it('never sends the answer key', async () => {
    const out = await call(
      seed({ 'quiz_sessions/qs1': session({ showPreviousVerdicts: true }) })
    );
    const text = JSON.stringify(out);
    expect(text).not.toContain('"A"');
    expect(text).not.toContain('correctAnswer');
    expect(text).not.toContain('"D"');
  });

  it('hides choose-all pick marks when the student picked more than the key holds', async () => {
    const out = await call(
      seed({
        'quiz_sessions/qs1': session({ showPreviousVerdicts: true }),
        [`${RESPONSE}/attempts/2`]: copy(2, [
          { questionId: 'q2', answer: 'C|D|E' },
        ]),
      })
    );
    expect(out.answers[0].isCorrect).toBe(false);
    expect(out.answers[0].rightPicks).toBeUndefined();
  });

  it('shows a graded written answer score', async () => {
    const out = await call(
      seed({
        'quiz_sessions/qs1': session({ showPreviousVerdicts: true }),
        [`${RESPONSE}/attempts/2`]: copy(
          2,
          [{ questionId: 'q3', answer: '<p>An essay</p>' }],
          { grading: { q3: { pointsAwarded: 3 } } }
        ),
      })
    );
    expect(out.answers[0]).toMatchObject({
      earnedPoints: 3,
      possiblePoints: 4,
    });
  });

  it('sends no marks to a student locked out of their results', async () => {
    const out = await call(
      seed({
        'quiz_sessions/qs1': session({ showPreviousVerdicts: true }),
        [RESPONSE]: {
          studentUid: 'u1',
          status: 'joined',
          completedAttempts: 2,
          resultsLockedOut: true,
        },
      })
    );
    expect(out.answers).toEqual(ANSWERS);
  });

  it('returns nothing on a teacher-paced session', async () => {
    const out = await call(
      seed({ 'quiz_sessions/qs1': session({ sessionMode: 'teacher' }) })
    );
    expect(out).toEqual({ answers: [] });
  });

  it('returns nothing when the teacher did not allow previous answers', async () => {
    const out = await call(
      seed({ 'quiz_sessions/qs1': session({ showPreviousAnswers: false }) })
    );
    expect(out).toEqual({ answers: [] });
  });

  it('returns nothing on a first attempt or a finished one', async () => {
    expect(
      await call(
        seed({
          [RESPONSE]: {
            studentUid: 'u1',
            status: 'joined',
            completedAttempts: 0,
          },
        })
      )
    ).toEqual({ answers: [] });
    expect(
      await call(
        seed({
          [RESPONSE]: {
            studentUid: 'u1',
            status: 'completed',
            completedAttempts: 2,
          },
        })
      )
    ).toEqual({ answers: [] });
  });

  it('skips a copy left by an earlier student on the same key', async () => {
    const out = await call(
      seed({
        [`${RESPONSE}/attempts/2`]: copy(2, ANSWERS, { studentUid: 'other' }),
      })
    );
    expect(out.attempt).toBe(1);
    expect(out.answers).toEqual([{ questionId: 'q1', answer: 'A' }]);
  });

  it("refuses someone else's response", async () => {
    await expect(call(seed(), 'u2')).rejects.toThrow('Not your quiz.');
    await expect(call(seed(), null)).rejects.toThrow('Sign in first.');
  });
});
