import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
}));
vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    details: unknown;
    constructor(code: string, message: string, details?: unknown) {
      super(message);
      this.code = code;
      this.details = details;
    }
  }
  return {
    onCall: (_opts: unknown, handler: unknown) => handler,
    HttpsError: FakeHttpsError,
  };
});
vi.mock('./functionsInit', () => ({}));
vi.mock('./classlinkShared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./classlinkShared')>()),
  ALLOWED_ORIGINS: [],
}));

import {
  handleScoreQuizOnSubmit,
  scoreAttempt,
  withoutVerdicts,
} from './quizScoreOnSubmit';

type Doc = Record<string, unknown>;
type Db = Parameters<typeof handleScoreQuizOnSubmit>[0];

function makeDb(docs: Record<string, Doc>) {
  const docRef = (path: string): Record<string, unknown> => ({
    path,
    get: () =>
      Promise.resolve({
        exists: docs[path] !== undefined,
        data: () => docs[path],
        get: (field: string) => docs[path]?.[field],
      }),
    delete: () => {
      delete docs[path];
      return Promise.resolve();
    },
    collection: (sub: string) => collectionRef(`${path}/${sub}`),
  });
  const collectionRef = (path: string) => ({
    doc: (id: string) => docRef(`${path}/${id}`),
    limit: () => ({
      get: () =>
        Promise.resolve({
          empty: !Object.keys(docs).some(
            (p) =>
              p.startsWith(`${path}/`) &&
              !p.slice(path.length + 1).includes('/')
          ),
        }),
    }),
    where: (field: string, _op: string, value: unknown) => ({
      limit: () => ({
        get: () => {
          const matches = Object.entries(docs).filter(
            ([p, d]) =>
              p.startsWith(`${path}/`) &&
              !p.slice(path.length + 1).includes('/') &&
              d[field] === value
          );
          return Promise.resolve({
            empty: matches.length === 0,
            docs: matches.map(([p, d]) => ({
              id: p.split('/').pop(),
              data: () => d,
              ref: docRef(p),
            })),
          });
        },
      }),
    }),
  });
  return {
    collection: (c: string) => collectionRef(c),
    runTransaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (ref: { path: string }) =>
          Promise.resolve({ data: () => docs[ref.path] }),
        update: (ref: { path: string }, data: Doc) => {
          docs[ref.path] = { ...docs[ref.path], ...data };
        },
        set: (ref: { path: string }, data: Doc) => {
          docs[ref.path] = { ...data };
        },
      }),
    batch: () => {
      const ops: (() => void)[] = [];
      return {
        set: (ref: { path: string }, data: Doc) =>
          ops.push(() => (docs[ref.path] = data)),
        update: (ref: { path: string }, data: Doc) =>
          ops.push(() => (docs[ref.path] = { ...docs[ref.path], ...data })),
        commit: () => {
          ops.forEach((op) => op());
          return Promise.resolve();
        },
      };
    },
  } as unknown as Db;
}

const SESSION = 'quiz_sessions/s1';
const RESPONSE = `${SESSION}/responses/r1`;
const GRADE = `${SESSION}/grades/r1`;
const KEY = 'users/t1/quiz_assignments/s1/key/answers';
const QUESTIONS = [
  {
    id: 'q1',
    type: 'MC',
    points: 1,
    correctAnswer: 'Paris',
    incorrectAnswers: ['Rome'],
  },
  {
    id: 'q2',
    type: 'FIB',
    points: 1,
    correctAnswer: 'blue',
    incorrectAnswers: [],
    alternateAnswers: ['azure'],
  },
];

function world(
  overrides: { session?: Doc; response?: Doc; key?: Doc | null } = {}
) {
  const docs: Record<string, Doc> = {
    [SESSION]: {
      teacherUid: 't1',
      assignmentId: 's1',
      showScoreOnSubmit: true,
      ...overrides.session,
    },
    [RESPONSE]: {
      studentUid: 'stu',
      status: 'completed',
      score: null,
      answers: [
        { questionId: 'q1', answer: 'Paris', answeredAt: 1 },
        { questionId: 'q2', answer: 'Azure', answeredAt: 2 },
      ],
      ...overrides.response,
    },
    'users/t1/quiz_assignments/s1': { teacherUid: 't1' },
  };
  if (overrides.key !== null)
    docs[KEY] = overrides.key ?? { questions: QUESTIONS };
  return docs;
}

describe('handleScoreQuizOnSubmit', () => {
  it('scores a completed attempt and marks each answer', async () => {
    const docs = world({
      session: { scoreVisibility: 'score-and-responses' },
      response: {
        answers: [
          { questionId: 'q1', answer: 'Rome', answeredAt: 1 },
          { questionId: 'q2', answer: 'Azure', answeredAt: 2 },
        ],
      },
    });
    await expect(
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: 50 });
    expect(docs[RESPONSE].score).toBe(50);
    expect(docs[RESPONSE].scorePoints).toEqual({
      earned: 1,
      possible: 2,
      attempt: 0,
    });
    expect(
      (docs[RESPONSE].answers as { isCorrect: boolean }[]).map(
        (a) => a.isCorrect
      )
    ).toEqual([false, true]);
  });

  it.each([undefined, 'none', 'score-only'])(
    'stores the score with no right/wrong when results are at %s',
    async (level) => {
      const docs = world({
        session: level ? { scoreVisibility: level } : {},
        response: {
          answers: [
            {
              questionId: 'q1',
              answer: 'Rome',
              answeredAt: 1,
              isCorrect: true,
            },
            { questionId: 'q2', answer: 'Azure', answeredAt: 2 },
          ],
        },
      });
      await expect(
        handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
      ).resolves.toEqual({ score: 50 });
      expect(docs[RESPONSE].score).toBe(50);
      for (const a of docs[RESPONSE].answers as Doc[])
        expect(a).not.toHaveProperty('isCorrect');
    }
  );

  it('keeps right/wrong when the quiz shows right or wrong on submit', async () => {
    const docs = world({
      session: { showRightWrongOnSubmit: true },
      response: {
        answers: [
          { questionId: 'q1', answer: 'Rome', answeredAt: 1 },
          { questionId: 'q2', answer: 'Azure', answeredAt: 2 },
        ],
      },
    });
    await expect(
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: 50 });
    expect((docs[RESPONSE].answers as Doc[]).map((a) => a.isCorrect)).toEqual([
      false,
      true,
    ]);
  });

  it('follows a per-student override over the class level', async () => {
    const shown = world({
      response: {
        resultsOverride: {
          mode: 'shown',
          visibility: 'score-responses-and-answers',
        },
      },
    });
    await handleScoreQuizOnSubmit(makeDb(shown), 'stu', { sessionId: 's1' });
    expect((shown[RESPONSE].answers as Doc[]).map((a) => a.isCorrect)).toEqual([
      true,
      true,
    ]);

    const hidden = world({
      session: { scoreVisibility: 'score-responses-and-answers' },
      response: { resultsOverride: { mode: 'hidden' } },
    });
    await handleScoreQuizOnSubmit(makeDb(hidden), 'stu', { sessionId: 's1' });
    for (const a of hidden[RESPONSE].answers as Doc[])
      expect(a).not.toHaveProperty('isCorrect');
  });

  it('writes the grade doc with the score and attempt', async () => {
    const docs = world({
      session: { scoreVisibility: 'score-and-responses' },
      response: {
        completedAttempts: 2,
        answers: [
          { questionId: 'q1', answer: 'Rome', answeredAt: 1 },
          { questionId: 'q2', answer: 'Azure', answeredAt: 2 },
        ],
      },
    });
    await handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' });
    expect(docs[GRADE]).toMatchObject({
      score: 50,
      scorePoints: { earned: 1, possible: 2, attempt: 2 },
      isCorrect: { q1: false, q2: true },
      attempt: 2,
    });
    expect(typeof docs[GRADE].updatedAt).toBe('number');
  });

  it('uses the visibility the session has when the score is written', async () => {
    const docs = world({ session: { scoreVisibility: 'score-and-responses' } });
    const db = makeDb(docs) as unknown as {
      runTransaction: (fn: (tx: unknown) => Promise<unknown>) => unknown;
    };
    const run = db.runTransaction;
    db.runTransaction = (fn) => {
      docs[SESSION] = { ...docs[SESSION], scoreVisibility: 'score-only' };
      return run(fn);
    };
    await handleScoreQuizOnSubmit(db as unknown as Db, 'stu', {
      sessionId: 's1',
    });
    expect(docs[GRADE].score).toBe(100);
    expect(docs[GRADE]).not.toHaveProperty('isCorrect');
    for (const a of docs[RESPONSE].answers as Doc[])
      expect(a).not.toHaveProperty('isCorrect');
  });

  it('keeps right/wrong off the grade doc when responses are not shown', async () => {
    const docs = world({ session: { showRightWrongOnSubmit: true } });
    await handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' });
    expect(docs[GRADE].score).toBe(100);
    expect(docs[GRADE]).not.toHaveProperty('isCorrect');
    expect(docs[GRADE].attempt).toBe(0);
  });

  it('writes no grade doc when it scores nothing', async () => {
    const docs = world({ response: { status: 'joined' } });
    await handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' });
    expect(docs[GRADE]).toBeUndefined();
  });

  it('does nothing when the setting is off', async () => {
    const docs = world({ session: { showScoreOnSubmit: false } });
    await expect(
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: null });
    expect(docs[RESPONSE].score).toBeNull();
  });

  it('waits until the attempt is submitted', async () => {
    const docs = world({ response: { status: 'in-progress' } });
    await expect(
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: null });
  });

  it('leaves a free-response quiz for the teacher', async () => {
    const docs = world({
      key: {
        questions: [
          ...QUESTIONS,
          {
            id: 'q3',
            type: 'free-response',
            points: 2,
            correctAnswer: '',
            incorrectAnswers: [],
          },
        ],
      },
    });
    await expect(
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: null });
    expect(docs[RESPONSE].score).toBeNull();
  });

  it('returns null without a key doc', async () => {
    const docs = world({ key: null });
    await expect(
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: null });
  });

  it('keeps an existing score', async () => {
    const docs = world({ response: { score: 80 } });
    await expect(
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: 80 });
  });

  it('scores each attempt once, even if the score is cleared', async () => {
    const docs = world({ response: { completedAttempts: 1 } });
    const db = makeDb(docs);
    await handleScoreQuizOnSubmit(db, 'stu', { sessionId: 's1' });
    expect(docs[RESPONSE].scoredOnSubmitAttempt).toBe(1);
    docs[RESPONSE] = {
      ...docs[RESPONSE],
      score: null,
      answers: [{ questionId: 'q1', answer: 'Rome', answeredAt: 3 }],
    };
    await expect(
      handleScoreQuizOnSubmit(db, 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: null });
    expect(docs[RESPONSE].score).toBeNull();
    docs[RESPONSE] = { ...docs[RESPONSE], completedAttempts: 2 };
    await expect(
      handleScoreQuizOnSubmit(db, 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: 0 });
  });

  it('gives no score to one sign-in holding several seats', async () => {
    const docs = world();
    docs[`${SESSION}/responses/r2`] = { ...docs[RESPONSE] };
    await expect(
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: null });
    expect(docs[RESPONSE].score).toBeNull();
  });

  describe('on a ClassLink-rostered session', () => {
    const ROSTERS = 'users/t1/rosters';
    const SEAT = `${SESSION}/responses/pin-period_1-123`;
    const rostered = { rosterIds: ['ro1'], classIds: ['c1'] };
    const seatWorld = (session: Doc = rostered) => {
      const docs = world({
        session,
        response: { pin: '0123', classPeriod: 'Period 1' },
      });
      docs[SEAT] = docs[RESPONSE];
      delete docs[RESPONSE];
      docs[`${ROSTERS}/ro1`] = { classlinkClassId: 'c1' };
      docs[`${ROSTERS}/ro1/pin_index/period_1__999999`] = { pseudonym: 'y' };
      return docs;
    };
    const score = (docs: Record<string, Doc>) =>
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' });

    it('gives no score to a PIN seat no roster holds', async () => {
      const docs = seatWorld();
      await expect(score(docs)).resolves.toEqual({ score: null });
      expect(docs[SEAT].score).toBeNull();
    });

    it('scores a PIN seat a roster holds, leading zero and all', async () => {
      const docs = seatWorld();
      docs[`${ROSTERS}/ro1/pin_index/period_1__0123`] = { pseudonym: 'x' };
      await expect(score(docs)).resolves.toEqual({ score: 100 });
    });

    it('scores a seat whose ClassLink roster never committed an index', async () => {
      const docs = seatWorld();
      delete docs[`${ROSTERS}/ro1/pin_index/period_1__999999`];
      await expect(score(docs)).resolves.toEqual({ score: 100 });
    });

    it('scores a local-roster PIN seat on a mixed assignment', async () => {
      const docs = seatWorld({ rosterIds: ['ro1', 'ro2'], classIds: ['c1'] });
      docs[`${ROSTERS}/ro2`] = { name: 'Local' };
      await expect(score(docs)).resolves.toEqual({ score: 100 });
    });

    it("checks the seat's own ClassLink roster on a mixed assignment", async () => {
      const docs = seatWorld({
        rosterIds: ['ro1', 'ro2'],
        classIds: ['c1'],
        classPeriodByClassId: { c1: 'Period 1' },
      });
      docs[`${ROSTERS}/ro2`] = { name: 'Local' };
      await expect(score(docs)).resolves.toEqual({ score: null });
    });

    it('finds the period of a district-qualified class outside Orono', async () => {
      const docs = seatWorld({
        orgId: 'lakev',
        rosterIds: ['ro1', 'ro2'],
        classIds: ['lakev:c1'],
        classPeriodByClassId: { 'lakev:c1': 'Period 1' },
      });
      docs[`${ROSTERS}/ro2`] = { name: 'Local' };
      await expect(score(docs)).resolves.toEqual({ score: null });
    });

    it('scores a uid-keyed seat without a roster lookup', async () => {
      const docs = world({ session: rostered });
      docs[`${SESSION}/responses/stu`] = docs[RESPONSE];
      delete docs[RESPONSE];
      await expect(score(docs)).resolves.toEqual({ score: 100 });
    });

    it('still scores any PIN seat when the session has no ClassLink class', async () => {
      await expect(score(seatWorld({ rosterIds: ['ro1'] }))).resolves.toEqual({
        score: 100,
      });
    });
  });

  it('still returns a stored score to a sign-in holding several seats', async () => {
    const docs = world({ response: { score: 70 } });
    docs[`${SESSION}/responses/r2`] = { ...docs[RESPONSE], score: null };
    await expect(
      handleScoreQuizOnSubmit(makeDb(docs), 'stu', { sessionId: 's1' })
    ).resolves.toEqual({ score: 70 });
  });

  it('rejects a caller with no response', async () => {
    await expect(
      handleScoreQuizOnSubmit(makeDb(world()), 'other', { sessionId: 's1' })
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('rejects a signed-out caller', async () => {
    await expect(
      handleScoreQuizOnSubmit(makeDb(world()), null, { sessionId: 's1' })
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });
});

describe('scoreAttempt', () => {
  const ctx = {
    questions: QUESTIONS.map((q) => ({
      id: q.id,
      text: '',
      type: q.type,
      points: q.points,
      choices: [],
      correctAnswer: q.correctAnswer,
      alternateAnswers: q.alternateAnswers,
      allowPartialCredit: false,
      rubricCriterionIds: [],
      targets: [],
      manual: false,
    })),
    sections: [],
    fibAnswersByQuestion: {},
  };

  it('counts an unanswered question against the total', () => {
    expect(
      scoreAttempt({ answers: [{ questionId: 'q1', answer: 'Paris' }] }, ctx)
        ?.score
    ).toBe(50);
  });

  it('scores only the served subset', () => {
    expect(
      scoreAttempt(
        {
          servedQuestionIds: ['q1'],
          answers: [{ questionId: 'q1', answer: 'Paris' }],
        },
        ctx
      )?.score
    ).toBe(100);
  });

  it('adds points and right picks to a partly right choose-all answer', () => {
    const maCtx = {
      ...ctx,
      answerPoints: true,
      questions: [
        {
          ...ctx.questions[0],
          id: 'ma',
          type: 'MA',
          points: 2,
          choices: ['A', 'B', 'C', 'D'],
          correctAnswer: 'A|B',
          allowPartialCredit: true,
        },
      ],
    };
    const result = scoreAttempt(
      { answers: [{ questionId: 'ma', answer: 'A|C' }] },
      maCtx
    );
    expect(result?.answers[0]).toMatchObject({
      isCorrect: false,
      possiblePoints: 2,
      rightPicks: ['A'],
    });
    expect(withoutVerdicts(result?.answers ?? [])[0]).toEqual({
      questionId: 'ma',
      answer: 'A|C',
    });
  });

  it('adds no points or picks unless the session opted in', () => {
    const result = scoreAttempt(
      { answers: [{ questionId: 'q1', answer: 'Paris' }] },
      ctx
    );
    expect(result?.answers[0]).toEqual({
      questionId: 'q1',
      answer: 'Paris',
      isCorrect: true,
    });
  });

  it('stamps a verdict only on the graded answer per question', () => {
    const result = scoreAttempt(
      {
        servedQuestionIds: ['q1'],
        answers: [
          { questionId: 'q1', answer: 'London', answeredAt: 1 },
          { questionId: 'q1', answer: 'Paris', answeredAt: 2 },
          { questionId: 'q1', answer: 'Rome', answeredAt: 3 },
          { questionId: 'q2', answer: 'x', answeredAt: 4 },
        ],
      },
      ctx
    );
    expect(result?.answers.map((a) => a.isCorrect)).toEqual([
      false,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('refuses a served question the key does not have', () => {
    expect(
      scoreAttempt(
        {
          servedQuestionIds: ['q1', 'q-new'],
          answers: [{ questionId: 'q1', answer: 'Paris' }],
        },
        ctx
      )
    ).toBeNull();
  });

  it('uses the latest take of a question', () => {
    expect(
      scoreAttempt(
        {
          answers: [
            { questionId: 'q1', answer: 'Rome', takeIndex: 0 },
            { questionId: 'q1', answer: 'Paris', takeIndex: 1 },
            { questionId: 'q2', answer: 'blue' },
          ],
        },
        ctx
      )?.score
    ).toBe(100);
  });

  it('accepts a translated FIB answer for the served locale', () => {
    expect(
      scoreAttempt(
        {
          answers: [
            { questionId: 'q1', answer: 'Paris' },
            { questionId: 'q2', answer: 'azul' },
          ],
        },
        { ...ctx, fibAnswersByQuestion: { q2: ['azul'] } }
      )?.score
    ).toBe(100);
  });
});
