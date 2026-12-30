import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn(), delete: () => '__delete__' },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
const markLinkedSessionDirty = vi.hoisted(() => vi.fn());
vi.mock('./markPlcAssessmentDirty', () => ({ markLinkedSessionDirty }));

import {
  handleRescoreQuizAttempts,
  type RescoreAttemptsCaller,
} from './rescoreQuizAttempts';
import { applyAttemptGradeWrite } from './quizAttemptHistory';
import { __resetGradeIndexEnabledCache } from './gradebook/gradeIndex';
import { legacyRowId, rowId } from './gradebook/gradeRowMath';
import { GRADE_INDEX, GRADE_INDEX_QUEUE } from './gradebook/gradeIndex';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

type Db = Parameters<typeof handleRescoreQuizAttempts>[0];

const T = 1_700_000_000_000;
const SESSION = 'quiz_sessions/qs1';
const RESPONSE = `${SESSION}/responses/u1`;
const COPY = (n: number) => `${RESPONSE}/attempts/${n}`;
const SCORES = `${SESSION}/attemptScores/u1`;

const teacher: RescoreAttemptsCaller = {
  uid: 't1',
  anonymous: false,
  studentRole: false,
};

const attempt = (n: number, over: StubData = {}): StubData => ({
  n,
  studentUid: 'u1',
  classId: 'c1',
  submittedAt: T + n,
  score: 0,
  answers: [
    {
      questionId: 'q1',
      answer: 'colour',
      answeredAt: T,
      isCorrect: false,
      earnedPoints: 0,
      possiblePoints: 2,
    },
  ],
  ...over,
});

function seed(extra: Record<string, StubData> = {}) {
  return makeStubFirestore({
    [SESSION]: {
      teacherUid: 't1',
      assignmentId: 'qs1',
      publicQuestions: [{ id: 'q1', type: 'FIB', text: 'a' }],
    },
    'users/t1/quiz_assignments/qs1': {
      localizedFibAnswers: { q1: { '*': ['colour'] } },
    },
    'users/t1/quiz_assignments/qs1/key/answers': {
      questions: [
        {
          id: 'q1',
          type: 'FIB',
          text: 'a',
          correctAnswer: 'color',
          points: 2,
        },
      ],
    },
    [RESPONSE]: {
      studentUid: 'u1',
      status: 'completed',
      completedAttempts: 2,
      score: 100,
    },
    [COPY(1)]: attempt(1, { closed: true }),
    [SCORES]: {
      sessionId: 'qs1',
      studentUid: 'u1',
      attempts: [{ n: 1, at: T + 1, points: 0, max: 2, state: 'scored' }],
    },
    ...extra,
  });
}

type Drive = Parameters<typeof handleRescoreQuizAttempts>[3];

const KEYED_QUESTIONS = [
  { id: 'q1', type: 'FIB', text: 'a', correctAnswer: 'color', points: 2 },
];

const unreadable = vi.fn(() => Promise.reject(new Error('no access')));

const call = (
  stub: ReturnType<typeof seed>,
  caller: RescoreAttemptsCaller | null = teacher,
  data: unknown = { sessionId: 'qs1', questionId: 'q1' },
  downloadDriveFile: Drive['downloadDriveFile'] = unreadable
) =>
  handleRescoreQuizAttempts(stub.db as unknown as Db, caller, data, {
    db: stub.db as unknown as Drive['db'],
    getAccessToken: () => Promise.resolve('token'),
    downloadDriveFile,
  });

function seedDriveQuiz(stub: ReturnType<typeof seed>) {
  stub.store.delete('users/t1/quiz_assignments/qs1/key/answers');
  stub.store.set('users/t1/quiz_assignments/qs1', {
    quizId: 'quiz1',
    localizedFibAnswers: { q1: { '*': ['colour'] } },
  });
  stub.store.set('users/t1/quizzes/quiz1', { driveFileId: 'file1' });
}

const driveFile = (questions: unknown[] = KEYED_QUESTIONS) =>
  vi.fn((_token: string, fileId: string) =>
    fileId === 'file1'
      ? Promise.resolve(Buffer.from(JSON.stringify({ questions })))
      : Promise.reject(new Error('wrong file'))
  );

beforeEach(() => {
  __resetGradeIndexEnabledCache();
  markLinkedSessionDirty.mockReset();
});

describe('handleRescoreQuizAttempts', () => {
  const rubricSeed = (extra: Record<string, StubData> = {}) =>
    seed({
      [SESSION]: {
        teacherUid: 't1',
        assignmentId: 'qs1',
        publicQuestions: [{ id: 'w1', type: 'free-response', points: 7 }],
      },
      'users/t1/quiz_assignments/qs1/key/answers': {
        questions: [
          {
            id: 'w1',
            type: 'free-response',
            text: 'Explain',
            correctAnswer: '',
            points: 7,
          },
        ],
      },
      [COPY(1)]: attempt(1, {
        closed: true,
        answers: [{ questionId: 'w1', answer: 'Because', answeredAt: T }],
        grading: { w1: { pointsAwarded: 1 } },
      }),
      [SCORES]: {
        sessionId: 'qs1',
        studentUid: 'u1',
        attempts: [{ n: 1, at: T + 1, points: 1, max: 4, state: 'scored' }],
      },
      ...extra,
    });
  const rubricCall = (stub: ReturnType<typeof seed>, questionIds = ['w1']) =>
    call(stub, teacher, { sessionId: 'qs1', questionIds });

  it('moves a saved attempt score to the new rubric total, once', async () => {
    const stub = rubricSeed();
    const copy = stub.get(COPY(1));
    for (let i = 0; i < 2; i++) {
      await expect(rubricCall(stub)).resolves.toEqual({
        attempts: 1,
        failures: 0,
      });
      expect(stub.get(SCORES)?.attempts).toMatchObject([
        { n: 1, points: 1, max: 7, state: 'scored' },
      ]);
    }
    expect(stub.get(COPY(1))).toEqual({ ...copy, score: 14 });
  });

  it('keeps an ungraded attempt waiting for a grade', async () => {
    const stub = rubricSeed({
      [COPY(1)]: attempt(1, {
        closed: true,
        score: null,
        answers: [{ questionId: 'w1', answer: 'Because', answeredAt: T }],
      }),
    });
    await rubricCall(stub);
    expect(stub.get(SCORES)?.attempts).toMatchObject([
      { n: 1, max: 7, state: 'awaiting-grade' },
    ]);
  });

  it('leaves an attempt that was not served the question alone', async () => {
    const stub = rubricSeed();
    stub.store.set(COPY(1), {
      ...stub.get(COPY(1)),
      servedQuestionIds: ['other'],
    });
    const scores = stub.get(SCORES);
    await expect(rubricCall(stub)).resolves.toEqual({
      attempts: 0,
      failures: 0,
    });
    expect(stub.get(SCORES)).toEqual(scores);
  });

  it('rescores an earlier attempt copy and its saved score', async () => {
    const stub = seed();
    await expect(call(stub)).resolves.toEqual({ attempts: 1, failures: 0 });
    expect(stub.get(COPY(1))).toMatchObject({
      score: 100,
      closed: true,
      answers: [{ isCorrect: true, earnedPoints: 2, possiblePoints: 2 }],
    });
    expect(stub.get(SCORES)?.attempts).toMatchObject([
      { n: 1, points: 2, max: 2 },
    ]);
  });

  it('reports earlier attempts it could not score without an answer key', async () => {
    const stub = seed();
    stub.store.delete('users/t1/quiz_assignments/qs1/key/answers');
    await expect(call(stub)).resolves.toEqual({ attempts: 0, failures: 1 });
    expect(stub.get(COPY(1))).toMatchObject({
      score: 0,
      answers: [{ isCorrect: false }],
    });
  });

  it('scores earlier attempts from the quiz file when no key is stored', async () => {
    const stub = seed();
    seedDriveQuiz(stub);
    const download = driveFile();
    await expect(call(stub, teacher, undefined, download)).resolves.toEqual({
      attempts: 1,
      failures: 0,
    });
    expect(download).toHaveBeenCalledWith('token', 'file1');
    expect(stub.get(COPY(1))).toMatchObject({
      score: 100,
      answers: [{ isCorrect: true, earnedPoints: 2, possiblePoints: 2 }],
    });
    expect(stub.get(SCORES)?.attempts).toMatchObject([
      { n: 1, points: 2, max: 2 },
    ]);
  });

  it('keeps earlier scores when the quiz file cannot be read', async () => {
    const stub = seed();
    seedDriveQuiz(stub);
    await expect(call(stub)).resolves.toEqual({ attempts: 0, failures: 1 });
    expect(stub.get(COPY(1))).toMatchObject({
      score: 0,
      answers: [{ isCorrect: false }],
    });
    expect(stub.get(SCORES)?.attempts).toMatchObject([{ n: 1, points: 0 }]);
  });

  it('skips the quiz file when the assignment uses a different copy', async () => {
    const stub = seed();
    seedDriveQuiz(stub);
    stub.store.set('users/t1/quiz_assignments/qs1', {
      quizId: 'quiz1',
      frozenDriveFileId: 'older',
      localizedFibAnswers: { q1: { '*': ['colour'] } },
    });
    const download = driveFile();
    await expect(call(stub, teacher, undefined, download)).resolves.toEqual({
      attempts: 0,
      failures: 1,
    });
    expect(download).not.toHaveBeenCalled();
  });

  const expectUntouchedFromDrive = async (
    stub: ReturnType<typeof seed>,
    questions: unknown[]
  ) => {
    const before = {
      copy: stub.get(COPY(1)),
      scores: stub.get(SCORES),
    };
    await expect(
      call(stub, teacher, undefined, driveFile(questions))
    ).resolves.toEqual({ attempts: 0, failures: 1 });
    expect(stub.get(COPY(1))).toEqual(before.copy);
    expect(stub.get(SCORES)).toEqual(before.scores);
  };

  it('keeps earlier scores when a served question was deleted from the quiz file', async () => {
    const stub = seed({
      [COPY(1)]: attempt(1, { closed: true, servedQuestionIds: ['q1', 'q2'] }),
    });
    seedDriveQuiz(stub);
    await expectUntouchedFromDrive(stub, KEYED_QUESTIONS);
  });

  it('keeps earlier scores when a question changed type in the quiz file', async () => {
    const stub = seed();
    seedDriveQuiz(stub);
    await expectUntouchedFromDrive(stub, [
      { ...KEYED_QUESTIONS[0], type: 'MC', correctAnswer: 'color' },
    ]);
  });

  it('keeps earlier scores when a served question takes a recording', async () => {
    const stub = seed({
      [COPY(1)]: attempt(1, { closed: true, servedQuestionIds: ['q1', 'q2'] }),
    });
    seedDriveQuiz(stub);
    await expectUntouchedFromDrive(stub, [
      ...KEYED_QUESTIONS,
      { id: 'q2', type: 'SA', text: 'b', recording: { maxSeconds: 60 } },
    ]);
  });

  it('keeps earlier scores for a modified copy of a quiz with calculated questions', async () => {
    const stub = seed();
    seedDriveQuiz(stub);
    stub.store.set(SESSION, {
      ...stub.get(SESSION),
      sessionMode: 'student',
    });
    stub.store.set('users/t1/quiz_assignments/qs1', {
      ...stub.get('users/t1/quiz_assignments/qs1'),
      overridesByStudentUid: { u1: { modifiedQuestions: true } },
    });
    await expectUntouchedFromDrive(stub, [
      ...KEYED_QUESTIONS,
      { id: 'q3', type: 'FIB', text: 'c', correctAnswer: '1', calc: {} },
    ]);
  });

  it('marks the PLC aggregate dirty even with no earlier attempts', async () => {
    const stub = seed();
    stub.store.delete(COPY(1));
    await expect(call(stub)).resolves.toEqual({ attempts: 0, failures: 0 });
    expect(markLinkedSessionDirty).toHaveBeenCalledWith(stub.db, 'qs1', false);
  });

  it('leaves an unpublished copy without a score or verdicts alone', async () => {
    const stub = seed({
      [COPY(1)]: attempt(1, {
        closed: true,
        score: null,
        answers: [{ questionId: 'q1', answer: 'colour', answeredAt: T }],
      }),
    });
    await call(stub);
    expect(stub.get(COPY(1))?.score).toBeNull();
    expect(stub.get(COPY(1))?.answers).toEqual([
      { questionId: 'q1', answer: 'colour', answeredAt: T },
    ]);
    expect(stub.get(SCORES)?.attempts).toMatchObject([{ n: 1, points: 2 }]);
  });

  it('never lowers a saved score', async () => {
    const stub = seed({ [COPY(1)]: attempt(1, { closed: true, score: 100 }) });
    stub.store.set('users/t1/quiz_assignments/qs1', {});
    await call(stub);
    expect(stub.get(COPY(1))?.score).toBe(100);
    expect(stub.get(COPY(1))?.answers).toMatchObject([{ isCorrect: false }]);
  });

  it('skips a copy left by another student at the same key', async () => {
    const stub = seed({
      [COPY(1)]: attempt(1, { closed: true, studentUid: 'other' }),
    });
    await expect(call(stub)).resolves.toEqual({ attempts: 0, failures: 0 });
    expect(stub.get(COPY(1))?.score).toBe(0);
  });

  const full = { n: 1, at: T + 1, points: 2, max: 2, state: 'scored' };
  it.each([
    ['new', rowId('quiz', 'qs1', 'u1')],
    ['legacy', legacyRowId('qs1', 'u1')],
  ])(
    'never lowers the saved attempt score or the %s gradebook row',
    async (_name, id) => {
      const stub = seed({
        'admin_settings/gradebook_index': { enabled: true },
        [SCORES]: { sessionId: 'qs1', studentUid: 'u1', attempts: [full] },
        [`${GRADE_INDEX}/${id}`]: { kind: 'quiz', attempts: [full] },
      });
      stub.store.set('users/t1/quiz_assignments/qs1', {});
      await expect(call(stub)).resolves.toEqual({ attempts: 1, failures: 0 });
      expect(stub.get(SCORES)?.attempts).toEqual([full]);
      expect(stub.get(`${GRADE_INDEX}/${id}`)?.attempts).toEqual([full]);
    }
  );

  it('rescores the open copy of the current attempt', async () => {
    const stub = seed({ [COPY(2)]: attempt(2) });
    await expect(call(stub)).resolves.toEqual({ attempts: 2, failures: 0 });
    expect(stub.get(COPY(2))).toMatchObject({
      score: 100,
      answers: [{ isCorrect: true }],
    });
    expect(stub.get(COPY(2))?.closed).toBeUndefined();
    expect(stub.get(SCORES)?.attempts).toMatchObject([
      { n: 1, points: 2 },
      { n: 2, points: 2 },
    ]);
  });

  it('finishes the other copies and still marks dirty when one fails', async () => {
    const stub = seed({
      'admin_settings/gradebook_index': { enabled: true },
      [COPY(2)]: attempt(2),
    });
    stub.hooks.beforeWrite = (_op, path) => {
      if (path === COPY(1)) throw new Error('contention');
    };
    await expect(call(stub)).resolves.toEqual({ attempts: 1, failures: 1 });
    expect(stub.get(COPY(2))?.score).toBe(100);
    expect(markLinkedSessionDirty).toHaveBeenCalled();
    expect(stub.writes.some((w) => w.path.startsWith(GRADE_INDEX_QUEUE))).toBe(
      true
    );
  });

  it('refuses another teacher, a student and a signed-out caller', async () => {
    const stub = seed();
    await expect(call(stub, { ...teacher, uid: 't2' })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      call(stub, { ...teacher, studentRole: true })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(call(stub, null)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    await expect(
      call(stub, teacher, { sessionId: 'qs1' })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(stub.writes).toEqual([]);
    expect(markLinkedSessionDirty).not.toHaveBeenCalled();
  });
});

describe('a rubric edit on a quiz with no stored key', () => {
  const QUESTIONS = [
    {
      id: 'm1',
      type: 'MC',
      text: 'Pick',
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      points: 1,
    },
    {
      id: 'w1',
      type: 'free-response',
      text: 'Explain',
      correctAnswer: '',
      points: 7,
    },
  ];
  const graded = { w1: { pointsAwarded: 1 } };
  const copy = attempt(1, {
    closed: true,
    score: 40,
    answers: [
      { questionId: 'm1', answer: 'a', answeredAt: T },
      { questionId: 'w1', answer: 'Because', answeredAt: T },
    ],
    grading: graded,
  });
  const old = { n: 1, at: T + 1, points: 2, max: 5, state: 'scored' };
  const fixed = { n: 1, points: 2, max: 8, state: 'scored' };
  const seeded = () => {
    const stub = seed({
      [SESSION]: {
        teacherUid: 't1',
        assignmentId: 'qs1',
        publicQuestions: [
          { id: 'm1', type: 'MC', choices: ['a', 'b'], points: 1 },
          { id: 'w1', type: 'free-response', points: 7 },
        ],
      },
      [COPY(1)]: copy,
      [SCORES]: { sessionId: 'qs1', studentUid: 'u1', attempts: [old] },
    });
    seedDriveQuiz(stub);
    return stub;
  };
  const driveReader = (
    stub: ReturnType<typeof seed>,
    downloadDriveFile: Drive['downloadDriveFile']
  ): Drive => ({
    db: stub.db as unknown as Drive['db'],
    getAccessToken: () => Promise.resolve('token'),
    downloadDriveFile,
  });
  const recompute = (
    stub: ReturnType<typeof seed>,
    download: Drive['downloadDriveFile']
  ) => call(stub, teacher, { sessionId: 'qs1', questionIds: ['w1'] }, download);
  const trigger = (stub: ReturnType<typeof seed>, drive?: Drive) =>
    applyAttemptGradeWrite(
      stub.db as unknown as Db,
      {
        sessionId: 'qs1',
        responseKey: 'u1',
        n: 1,
        before: { ...copy, grading: {} },
        after: copy,
      },
      drive
    );
  const saved = (stub: ReturnType<typeof seed>) =>
    stub.get(SCORES)?.attempts as unknown[];

  it('scores from the quiz file and patches the stored percent', async () => {
    const stub = seeded();
    await expect(recompute(stub, driveFile(QUESTIONS))).resolves.toEqual({
      attempts: 1,
      failures: 0,
    });
    expect(saved(stub)).toMatchObject([fixed]);
    expect(stub.get(COPY(1))?.score).toBe(25);
  });

  it('leaves the attempt alone and reports it when the file is unreadable', async () => {
    const stub = seeded();
    await expect(recompute(stub, unreadable)).resolves.toEqual({
      attempts: 0,
      failures: 1,
    });
    expect(saved(stub)).toEqual([old]);
    expect(stub.get(COPY(1))).toEqual(copy);
  });

  it('never lets the grade trigger unscore a scored attempt', async () => {
    for (const drive of [false, true]) {
      const stub = seeded();
      await trigger(stub, drive ? driveReader(stub, unreadable) : undefined);
      expect(saved(stub)).toEqual([old]);
      expect(stub.get(COPY(1))).toEqual(copy);
    }
  });

  it('has the grade trigger score from the quiz file on its own', async () => {
    const stub = seeded();
    await trigger(stub, driveReader(stub, driveFile(QUESTIONS)));
    expect(saved(stub)).toMatchObject([fixed]);
  });

  it('keeps the recomputed score when the trigger lands afterwards', async () => {
    for (const download of [driveFile(QUESTIONS), unreadable]) {
      const stub = seeded();
      await recompute(stub, driveFile(QUESTIONS));
      await trigger(stub, driveReader(stub, download));
      expect(saved(stub)).toMatchObject([fixed]);
    }
  });

  it('reloads the trigger when the rubric changed while it was scoring', async () => {
    const stub = seeded();
    const total = (points: number) =>
      QUESTIONS.map((q) => (q.id === 'w1' ? { ...q, points } : q));
    let reads = 0;
    const download = vi.fn(() => {
      reads++;
      if (reads === 1)
        stub.store.set(SESSION, {
          ...stub.get(SESSION),
          rubricRefreshedAt: T,
        });
      return Promise.resolve(
        Buffer.from(JSON.stringify({ questions: total(reads === 1 ? 4 : 7) }))
      );
    });
    await trigger(stub, driveReader(stub, download));
    expect(saved(stub)).toMatchObject([fixed]);
  });

  it('scores a copy that needs no key without the quiz file guard', async () => {
    const recording = [
      QUESTIONS[0],
      { ...QUESTIONS[1], recording: { kind: 'audio' } },
    ];
    const needsNoKey = {
      ...copy,
      score: null,
      grading: {
        m1: { pointsAwarded: 1, override: true },
        w1: { pointsAwarded: 5 },
      },
    };
    const scored = { n: 1, points: 6, max: 8, state: 'scored' };
    for (const path of ['recompute', 'trigger']) {
      const stub = seeded();
      stub.store.set(COPY(1), needsNoKey);
      if (path === 'recompute')
        await expect(recompute(stub, driveFile(recording))).resolves.toEqual({
          attempts: 1,
          failures: 0,
        });
      else
        await applyAttemptGradeWrite(
          stub.db as unknown as Db,
          {
            sessionId: 'qs1',
            responseKey: 'u1',
            n: 1,
            before: { ...needsNoKey, grading: {} },
            after: needsNoKey,
          },
          driveReader(stub, driveFile(recording))
        );
      expect(saved(stub)).toMatchObject([scored]);
    }
  });

  it('leaves the open copy score to the server', async () => {
    const stub = seeded();
    stub.store.set(COPY(2), { ...copy, n: 2, closed: undefined });
    await recompute(stub, driveFile(QUESTIONS));
    expect(stub.get(COPY(2))?.score).toBe(40);
  });
});

describe('rubric recompute input', () => {
  const bad = async (data: unknown, caller = teacher) => {
    const stub = seed();
    const before = stub.get(SCORES);
    await expect(call(stub, caller, data)).rejects.toMatchObject({
      code: caller === teacher ? 'invalid-argument' : 'permission-denied',
    });
    expect(stub.get(SCORES)).toEqual(before);
  };

  it('refuses a teacher who does not own the quiz', () =>
    bad({ sessionId: 'qs1', questionIds: ['q1'] }, { ...teacher, uid: 't2' }));
  it('refuses an empty list', () => bad({ sessionId: 'qs1', questionIds: [] }));
  it('refuses more than 500 questions', () =>
    bad({
      sessionId: 'qs1',
      questionIds: Array.from({ length: 501 }, (_, i) => `q${i}`),
    }));

  it('takes the single-question path when both are sent', async () => {
    const stub = seed();
    await expect(
      call(stub, teacher, {
        sessionId: 'qs1',
        questionId: 'q1',
        questionIds: ['nope'],
      })
    ).resolves.toEqual({ attempts: 1, failures: 0 });
  });
});
