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
import { LEVELS_STAMPED_SINCE } from './quizAttemptLevel';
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
    verifiedEmail: () => Promise.resolve('t1@orono.k12.mn.us'),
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

  it('leaves out a question the quiz file gained after it was assigned', async () => {
    const stub = seed();
    seedDriveQuiz(stub);
    await call(
      stub,
      teacher,
      undefined,
      driveFile([
        ...KEYED_QUESTIONS,
        { id: 'q9', type: 'FIB', text: 'z', correctAnswer: 'z', points: 8 },
      ])
    );
    expect(stub.get(COPY(1))?.score).toBe(100);
    expect(stub.get(SCORES)?.attempts).toMatchObject([
      { n: 1, points: 2, max: 2 },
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
    verifiedEmail: () => Promise.resolve('t1@orono.k12.mn.us'),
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

describe('an assignment that runs from its own copy with no stored key', () => {
  const ASSIGNMENT = 'users/t1/quiz_assignments/qs1';
  const mc = (over: StubData = {}): StubData => ({
    id: 'm1',
    type: 'MC',
    text: 'Pick',
    correctAnswer: 'a',
    incorrectAnswers: ['b'],
    points: 1,
    ...over,
  });
  const written: StubData = {
    id: 'w1',
    type: 'free-response',
    text: 'Explain',
    correctAnswer: '',
    points: 3,
  };
  const m1 = { questionId: 'm1', answer: 'a', answeredAt: T };
  const old = { n: 1, at: T + 1, points: 1, max: 4, state: 'scored' };
  const setup = (
    publicQuestions: StubData[],
    copy: StubData,
    assignment: StubData,
    extra: Record<string, StubData> = {}
  ) => {
    const stub = seed({
      [SESSION]: {
        teacherUid: 't1',
        assignmentId: 'qs1',
        sessionMode: 'student',
        publicQuestions,
      },
      [COPY(1)]: attempt(1, { closed: true, score: 25, ...copy }),
      [SCORES]: { sessionId: 'qs1', studentUid: 'u1', attempts: [old] },
      ...extra,
    });
    seedDriveQuiz(stub);
    stub.store.set(ASSIGNMENT, { quizId: 'quiz1', ...assignment });
    return stub;
  };
  const drive = (files: Record<string, unknown>) =>
    vi.fn((_token: string, id: string) =>
      id in files
        ? Promise.resolve(Buffer.from(JSON.stringify(files[id])))
        : Promise.reject(new Error(`unreadable ${id}`))
    );
  const recompute = (
    stub: ReturnType<typeof seed>,
    files: Record<string, unknown>,
    questionIds = ['w1'],
    verifiedEmail: Drive['verifiedEmail'] = () =>
      Promise.resolve('t1@orono.k12.mn.us')
  ) =>
    handleRescoreQuizAttempts(
      stub.db as unknown as Db,
      teacher,
      { sessionId: 'qs1', questionIds },
      {
        db: stub.db as unknown as Drive['db'],
        getAccessToken: () => Promise.resolve('token'),
        verifiedEmail,
        downloadDriveFile: drive(files),
      }
    );
  const expectKept = async (
    stub: ReturnType<typeof seed>,
    files: Record<string, unknown>
  ) => {
    const before = stub.get(COPY(1));
    await expect(recompute(stub, files)).resolves.toEqual({
      attempts: 0,
      failures: 1,
    });
    expect(stub.get(COPY(1))).toEqual(before);
    expect(stub.get(SCORES)?.attempts).toEqual([old]);
  };
  const expectScored = async (
    stub: ReturnType<typeof seed>,
    files: Record<string, unknown>,
    want: StubData
  ) => {
    await expect(recompute(stub, files)).resolves.toEqual({
      attempts: 1,
      failures: 0,
    });
    expect(stub.get(SCORES)?.attempts).toMatchObject([{ n: 1, ...want }]);
  };

  describe('frozen copy', () => {
    const publicQuestions = [
      { id: 'm1', type: 'MC', text: 'Pick', choices: ['a', 'b'] },
      { id: 'w1', type: 'free-response', text: 'Explain' },
    ];
    const copy = {
      answers: [m1, { questionId: 'w1', answer: 'Because', answeredAt: T }],
      grading: { w1: { pointsAwarded: 2 } },
    };
    const frozen = () =>
      setup(publicQuestions, copy, { frozenDriveFileId: 'frozen1' });

    it('scores from the copy', async () => {
      const stub = frozen();
      const questions = [mc(), written];
      await expectScored(
        stub,
        { frozen1: { questions }, file1: { questions } },
        { points: 3, max: 4, state: 'scored' }
      );
      expect(stub.get(COPY(1))?.score).toBe(75);
    });

    it('uses the points the assignment synced to while the files are behind', async () => {
      const stub = setup(
        publicQuestions,
        { ...copy, grading: { w1: { pointsAwarded: 5, pointsMax: 10 } } },
        {
          frozenDriveFileId: 'frozen1',
          syncedPoints: { version: 2, at: 5, points: { w1: 10 } },
        }
      );
      const questions = [mc(), written];
      await expectScored(
        stub,
        { frozen1: { questions }, file1: { questions } },
        { points: 6, max: 11, state: 'scored' }
      );
    });

    it('applies an answer fixed in the quiz since', async () => {
      await expectScored(
        frozen(),
        {
          frozen1: { questions: [mc(), written] },
          file1: {
            questions: [
              mc({ correctAnswer: 'b', incorrectAnswers: ['a'] }),
              written,
            ],
          },
        },
        { points: 2, max: 4 }
      );
    });

    it('ignores a rewritten question and keeps one deleted from the quiz', async () => {
      const rewritten = mc({
        text: 'Pick another',
        correctAnswer: 'b',
        incorrectAnswers: ['a'],
      });
      await expectScored(
        frozen(),
        {
          frozen1: { questions: [mc(), written] },
          file1: { questions: [rewritten] },
        },
        { points: 3, max: 4 }
      );
    });

    it('keeps the score when either file is unreadable', async () => {
      const questions = [mc(), written];
      await expectKept(frozen(), { file1: { questions } });
      await expectKept(frozen(), { frozen1: { questions } });
      await expectKept(frozen(), { frozen1: { questions }, file1: {} });
      await expectKept(frozen(), {
        frozen1: { questions: [written] },
        file1: { questions },
      });
    });

    it('raises an earlier attempt when an answer is accepted', async () => {
      const stub = seed();
      seedDriveQuiz(stub);
      stub.store.set(ASSIGNMENT, {
        ...stub.get(ASSIGNMENT),
        frozenDriveFileId: 'frozen1',
      });
      await expect(
        call(
          stub,
          teacher,
          undefined,
          drive({
            frozen1: { questions: KEYED_QUESTIONS },
            file1: { questions: KEYED_QUESTIONS },
          })
        )
      ).resolves.toEqual({ attempts: 1, failures: 0 });
      expect(stub.get(COPY(1))).toMatchObject({
        score: 100,
        answers: [{ isCorrect: true, earnedPoints: 2 }],
      });
    });
  });

  describe('bank draw', () => {
    const slot = (over: StubData = {}) => ({
      id: 's1',
      bankId: 'bank1',
      mode: 'random',
      count: 1,
      ...over,
    });
    const publicQuestions = [
      { id: 'm1', type: 'MC', text: 'Pick', choices: ['a', 'b'] },
      { id: 'm2', type: 'MC', text: 'Pool', choices: ['a', 'b'] },
      { id: 'w1', type: 'free-response', text: 'Explain' },
    ];
    const pool = [mc(), mc({ id: 'm2', text: 'Pool', points: 9 }), written];
    const copy = {
      servedQuestionIds: ['m1', 'w1'],
      answers: [m1, { questionId: 'w1', answer: 'Because', answeredAt: T }],
      grading: { w1: { pointsAwarded: 2 } },
    };
    const fixedBank = {
      questions: [mc({ correctAnswer: 'b', incorrectAnswers: ['a'] })],
    };
    const drawn = (extra: Record<string, StubData> = {}, over: StubData = {}) =>
      setup(
        publicQuestions,
        { ...copy, ...over },
        { resolvedDriveFileId: 'pool1' },
        extra
      );
    const files = (bankSlot: StubData, bank?: unknown) => ({
      pool1: { questions: pool },
      file1: { questions: [written], bankSlots: [bankSlot] },
      ...(bank ? { bankfile: bank } : {}),
    });
    const ownBank = {
      'users/t1/question_banks/bank1': { driveFileId: 'bankfile' },
    };

    it('scores only what the student was served, with the bank fix', async () => {
      await expectScored(drawn(ownBank), files(slot(), { questions: pool }), {
        points: 3,
        max: 4,
      });
      await expectScored(drawn(ownBank), files(slot(), fixedBank), {
        points: 2,
        max: 4,
      });
    });

    it('keeps the score when the bank is unreadable', async () => {
      await expectKept(drawn(ownBank), files(slot()));
      await expectKept(drawn(), files(slot(), fixedBank));
    });

    it('keeps the score when the copy does not say what was served', async () => {
      await expectKept(
        drawn(ownBank, { servedQuestionIds: [] }),
        files(slot(), { questions: pool })
      );
    });

    it('reads a shared bank only from its verified owner', async () => {
      const shared = (over: StubData = {}) => ({
        'synced_question_banks/g1': {
          ownerUid: 't2',
          plcIds: ['p1'],
          ...fixedBank,
          ...over,
        },
      });
      const plc = { 'plcs/p1': { memberUids: ['t1', 't2'] } };
      const joined = { 'plcs/p1': { memberUids: ['t1'] } };
      const staffDoc = 'organizations/orono/members/t1@orono.k12.mn.us';
      const fixed = { points: 2, max: 4 };
      const group = slot({ syncGroupId: 'g1' });
      const pinned = slot({ syncGroupId: 'g1', syncOwnerUid: 't2' });
      const district = slot({ syncGroupId: 'g1', districtItemId: 'd1' });
      const staff = { [staffDoc]: { status: 'active', roleId: 'teacher' } };
      const adminDoc = { 'admins/t1@orono.k12.mn.us': {} };
      for (const access of [joined, staff, adminDoc])
        await expectScored(
          drawn({ ...shared(), ...access }),
          files(pinned),
          fixed
        );
      await expectKept(drawn(shared()), files(pinned));
      for (const member of [
        { status: 'inactive', roleId: 'teacher' },
        { status: 'active', roleId: 'student' },
      ])
        await expectKept(
          drawn({ ...shared(), [staffDoc]: member }),
          files(pinned)
        );
      await expectKept(
        drawn({
          ...shared({ plcIds: ['p7', 'p8', 'p9', 'p1'] }),
          ...joined,
        }),
        files(pinned)
      );
      await expectScored(drawn({ ...shared(), ...plc }), files(group), fixed);
      await expectScored(
        drawn({ ...shared({ districtItemId: 'd1' }), ...staff }),
        files(district),
        fixed
      );
      await expectKept(drawn({ ...shared(), ...staff }), files(group));
      await expectKept(
        drawn({ ...shared({ ownerUid: 't3' }), ...staff }),
        files(pinned)
      );
      await expectKept(drawn(), files(pinned));
    });

    it('opens a library bank only for staff of its own district', async () => {
      const bank = (orgId?: string) => ({
        'synced_question_banks/g1': {
          ownerUid: 't2',
          plcIds: [],
          districtItemId: 'd1',
          ...(orgId ? { orgId } : {}),
          ...fixedBank,
        },
      });
      const lakeview = 't1@lakeview.k12.mn.us';
      const orono = 't1@orono.k12.mn.us';
      const teacher = (org: string, email: string, status = 'active') => ({
        [`organizations/${org}/members/${email}`]: {
          status,
          roleId: 'teacher',
        },
      });
      const scored = async (docs: Record<string, StubData>, email: string) =>
        (
          await recompute(
            drawn(docs),
            files(slot({ syncGroupId: 'g1', districtItemId: 'd1' })),
            ['w1'],
            () => Promise.resolve(email)
          )
        ).attempts;
      const lakeviewStaff = teacher('lakeview', lakeview);
      const oronoStaff = teacher('orono', orono);
      expect(
        await scored({ ...bank('lakeview'), ...lakeviewStaff }, lakeview)
      ).toBe(1);
      expect(await scored({ ...bank(), ...lakeviewStaff }, lakeview)).toBe(0);
      expect(
        await scored(
          { ...bank('lakeview'), ...teacher('lakeview', lakeview, 'inactive') },
          lakeview
        )
      ).toBe(0);
      expect(await scored({ ...bank('lakeview'), ...oronoStaff }, orono)).toBe(
        0
      );
      const adminDoc = (data: StubData) => ({ [`admins/${orono}`]: data });
      const synced = (roleId: string) =>
        adminDoc({ source: 'organizationMembersSync', orgId: 'orono', roleId });
      for (const [admin, attempts] of [
        [adminDoc({ addedAt: 1 }), 1],
        [synced('super_admin'), 1],
        [synced('domain_admin'), 0],
        [synced('building_admin'), 0],
      ] as const)
        expect(
          await scored({ ...bank('lakeview'), ...oronoStaff, ...admin }, orono)
        ).toBe(attempts);
      expect(await scored({ ...bank('orono'), ...oronoStaff }, orono)).toBe(1);
      expect(await scored({ ...bank(), ...oronoStaff }, orono)).toBe(1);
    });

    it('checks a shared bank by the verified email of the teacher', async () => {
      const bank = {
        'synced_question_banks/g1': {
          ownerUid: 't2',
          plcIds: ['p1'],
          ...fixedBank,
        },
      };
      const inPlc = { 'plcs/p1': { memberUids: ['t1'] } };
      const outside = 't1@elsewhere.org';
      const outsideMember = {
        [`organizations/orono/members/${outside}`]: {
          status: 'active',
          roleId: 'teacher',
        },
      };
      const at = async (
        extra: Record<string, StubData>,
        email: () => Promise<string | null>
      ) => {
        const stub = drawn({ ...bank, ...extra });
        const result = await recompute(
          stub,
          files(slot({ syncGroupId: 'g1', syncOwnerUid: 't2' })),
          ['w1'],
          email
        );
        return { result, attempts: stub.get(SCORES)?.attempts };
      };
      const none = () => Promise.resolve(null);
      const other = () => Promise.resolve(outside);
      const kept = { result: { attempts: 0, failures: 1 }, attempts: [old] };
      const read = {
        result: { attempts: 1, failures: 0 },
        attempts: [{ points: 2, max: 4 }],
      };
      expect(await at(inPlc, none)).toMatchObject(read);
      expect(await at({}, none)).toEqual(kept);
      expect(await at({ ...outsideMember, ...inPlc }, other)).toMatchObject(
        read
      );
      expect(await at(outsideMember, other)).toEqual(kept);
      expect(
        await at(inPlc, () => Promise.reject(new Error('auth down')))
      ).toEqual(kept);
    });
  });

  describe('recorded question', () => {
    const recorded = { ...written, recording: { mode: 'audio' } };
    const questions = [mc(), recorded];
    const take = (over: StubData = {}) => ({
      questionId: 'w1',
      answer: '',
      answeredAt: T,
      takeIndex: 0,
      artifacts: [{ id: 'x1', kind: 'audio', slot: 'primary', ...over }],
    });
    const recording = (
      grading: StubData,
      answer: StubData = take(),
      score: number | null = null
    ) =>
      setup(
        [
          { id: 'm1', type: 'MC', text: 'Pick', choices: ['a', 'b'] },
          { id: 'w1', type: 'free-response', text: 'Explain' },
        ],
        { answers: [m1, answer], grading, score },
        {}
      );
    const files = { file1: { questions } };

    it('scores a graded recording', () =>
      expectScored(recording({ w1: { pointsAwarded: 2 } }), files, {
        points: 3,
        max: 4,
        state: 'scored',
      }));

    it('waits for a grade once the grade is cleared', async () => {
      const waiting = { points: null, max: 4, state: 'awaiting-grade' };
      await expectScored(recording({}), files, waiting);
      const stub = recording({}, take(), 25);
      const after = stub.get(COPY(1)) as StubData;
      await applyAttemptGradeWrite(
        stub.db as unknown as Db,
        {
          sessionId: 'qs1',
          responseKey: 'u1',
          n: 1,
          before: { ...after, grading: { w1: { pointsAwarded: 0 } } },
          after,
        },
        {
          db: stub.db as unknown as Drive['db'],
          getAccessToken: () => Promise.resolve('token'),
          verifiedEmail: () => Promise.resolve('t1@orono.k12.mn.us'),
          downloadDriveFile: drive(files),
        }
      );
      expect(stub.get(SCORES)?.attempts).toMatchObject([waiting]);
    });

    describe('a published attempt with an ungraded recording', () => {
      const w2 = { ...written, id: 'w2', text: 'Compare' };
      const w2Rubric = {
        ...w2,
        rubricSnapshot: { criteria: [{ id: 'c1' }, { id: 'c2' }] },
      };
      const mark = (pointsAwarded: number, gradedAt: number, over = {}) => ({
        pointsAwarded,
        gradedBy: 't1',
        gradedAt,
        ...over,
      });
      const held = { ...old, points: 3, max: 7 };
      const waiting = { n: 1, points: null, max: 7, state: 'awaiting-grade' };
      const published = (grading: StubData, w2Key: StubData = w2) =>
        ({
          stub: setup(
            [
              { id: 'm1', type: 'MC', text: 'Pick', choices: ['a', 'b'] },
              { id: 'w1', type: 'free-response', text: 'Explain' },
              { id: 'w2', type: 'free-response', text: 'Compare' },
            ],
            {
              answers: [
                m1,
                take(),
                { questionId: 'w2', answer: 'Both', answeredAt: T },
              ],
              grading,
              score: 43,
            },
            {},
            {
              [SCORES]: {
                sessionId: 'qs1',
                studentUid: 'u1',
                attempts: [held],
              },
            }
          ),
          files: { file1: { questions: [mc(), recorded, w2Key] } },
        }) as const;
      const write = (
        { stub, files }: ReturnType<typeof published>,
        before: StubData
      ) => {
        const after = stub.get(COPY(1)) as StubData;
        return applyAttemptGradeWrite(
          stub.db as unknown as Db,
          {
            sessionId: 'qs1',
            responseKey: 'u1',
            n: 1,
            before: { ...after, grading: before },
            after,
          },
          {
            db: stub.db as unknown as Drive['db'],
            getAccessToken: () => Promise.resolve('token'),
            verifiedEmail: () => Promise.resolve('t1@orono.k12.mn.us'),
            downloadDriveFile: drive(files),
          }
        );
      };

      it.each([
        ['regrades', { w2: mark(2, 1) }, { w2: mark(3, 2) }],
        ['first grades', {}, { w2: mark(3, 2) }],
        [
          'clears the grade of',
          { w2: mark(2, 1), m1: mark(0, 1) },
          { w2: mark(2, 1) },
        ],
      ])(
        'waits when the teacher %s another question',
        async (_name, before, after) => {
          const p = published(after);
          await write(p, before);
          expect(p.stub.get(SCORES)?.attempts).toMatchObject([waiting]);
        }
      );

      it('keeps the score when a rubric re-score rewrites another grade', async () => {
        const p = published({ w2: mark(3, 1, { pointsMax: 3 }) });
        await write(p, { w2: mark(6, 1, { pointsMax: 6 }) });
        await expect(recompute(p.stub, p.files)).resolves.toEqual({
          attempts: 1,
          failures: 0,
        });
        expect(p.stub.get(SCORES)?.attempts).toEqual([held]);
      });

      it('waits after a re-score when a rubric is also partly filled', async () => {
        const p = published(
          { w2: mark(1, 1, { rubricScores: [{ criterionId: 'c1' }] }) },
          w2Rubric
        );
        await recompute(p.stub, p.files);
        expect(p.stub.get(SCORES)?.attempts).toMatchObject([waiting]);
      });
    });

    it('keeps a published score while the recording is still ungraded', async () => {
      const id = 'quiz__qs1__u1';
      const other = { n: 2, at: T + 2, points: 1, max: 4, state: 'scored' };
      const held = { ...old, points: 3 };
      const stub = recording({}, take(), 75);
      stub.store.set(SCORES, {
        sessionId: 'qs1',
        studentUid: 'u1',
        attempts: [held, other],
      });
      stub.store.set('admin_settings/gradebook_index', { enabled: true });
      stub.store.set(`${GRADE_INDEX}/${id}`, {
        kind: 'quiz',
        attempts: [held, other],
      });
      await expect(recompute(stub, files)).resolves.toEqual({
        attempts: 1,
        failures: 0,
      });
      expect(stub.get(SCORES)?.attempts).toEqual([held, other]);
      expect(stub.get(`${GRADE_INDEX}/${id}`)?.attempts).toEqual([held, other]);
      expect(stub.get(COPY(1))?.score).toBe(75);
    });

    it('waits for a grade when the device could not record', () =>
      expectScored(
        recording(
          {},
          { ...take(), artifacts: [], unresponded: 'capture-unavailable' }
        ),
        files,
        { state: 'awaiting-grade' }
      ));

    const graded = { w1: { pointsAwarded: 2 } };
    const scored = (points: number, max = 4) => ({
      points,
      max,
      state: 'scored',
    });
    const waiting = { points: null, max: 4, state: 'awaiting-grade' };
    it.each([
      [
        'an excused recording leaves the total',
        { w1: { pointsAwarded: 0, excused: true } },
        take(),
        scored(1, 1),
      ],
      [
        'a graded addendum adds its points',
        { ...graded, 'w1::addendum': { pointsAwarded: 1 } },
        take(),
        scored(4),
      ],
      [
        'an ungraded addendum waits',
        graded,
        take({ slot: 'addendum' }),
        waiting,
      ],
      [
        'a grade for an older answer waits',
        { w1: { pointsAwarded: 2, answeredAt: T + 5 } },
        take(),
        waiting,
      ],
      [
        'a take that never uploaded is a zero',
        {},
        take({ uploadState: 'failed' }),
        scored(1),
      ],
      [
        'a drawing that never uploaded is a zero with its audio',
        {},
        {
          ...take(),
          artifacts: [
            {
              id: 'x1',
              kind: 'whiteboard',
              slot: 'primary',
              uploadState: 'failed',
            },
            { id: 'x2', kind: 'audio', slot: 'primary' },
          ],
        },
        scored(1),
      ],
      [
        'a grade with no comment for a device that could not record is a zero',
        graded,
        { ...take(), artifacts: [], unresponded: 'device-gated' },
        scored(1),
      ],
    ])('%s', (_name, grading, answer, expected) =>
      expectScored(recording(grading, answer), files, expected)
    );
  });

  describe('calculated question for a student with a modification level', () => {
    const variables = [{ name: 'x', min: 2, max: 2, decimals: 0 }];
    const calc = (over: StubData = {}): StubData => ({
      id: 'c1',
      type: 'FIB',
      text: 'Twice {x} is ___',
      modifiedText: 'Twice 5 is ___',
      correctAnswer: '',
      points: 4,
      calc: { seed: 's', variables, formula: '2*x', modifiedAnswer: '10' },
      ...over,
    });
    const level2 = { text: 'Double 6 is ___', answer: '12' };
    const level = (
      modificationLevel: number | undefined,
      answer: string,
      over: StubData = {}
    ) =>
      setup(
        [
          {
            id: 'c1',
            type: 'FIB',
            text: 'Twice {x} is ___',
            modifiedText: 'Twice 5 is ___',
            modifiedLevel2: { text: 'Double 6 is ___' },
            calcSeed: 's',
            calcVariables: variables,
          },
        ],
        {
          ...(modificationLevel === undefined ? {} : { modificationLevel }),
          answers: [{ questionId: 'c1', answer, answeredAt: T }],
        },
        over
      );
    const modified = {
      overridesByStudentUid: { u1: { modifiedQuestions: true } },
    };
    const liveLevel = (
      stub: ReturnType<typeof seed>,
      modificationLevel: number
    ) => stub.store.set(RESPONSE, { ...stub.get(RESPONSE), modificationLevel });
    const expectNotRescored = async (
      stub: ReturnType<typeof seed>,
      q: StubData = calc({ modifiedLevel2: level2 })
    ) => {
      const before = stub.get(COPY(1));
      await expect(
        recompute(stub, { file1: { questions: [q] } }, ['c1'])
      ).resolves.toEqual({ attempts: 0, failures: 1 });
      expect(stub.get(SCORES)?.attempts).toEqual([old]);
      expect(stub.get(COPY(1))).toEqual(before);
    };
    const run = (stub: ReturnType<typeof seed>, q: StubData, points: number) =>
      expect(recompute(stub, { file1: { questions: [q] } }, ['c1']))
        .resolves.toEqual({ attempts: 1, failures: 0 })
        .then(() =>
          expect(stub.get(SCORES)?.attempts).toMatchObject([{ points, max: 4 }])
        );

    it('uses the answer for the version the student had', async () => {
      const q = calc({ modifiedLevel2: level2 });
      await run(level(0, '4'), q, 4);
      await run(level(1, '10'), q, 4);
      await run(level(1, '4'), q, 0);
      await run(level(2, '12'), q, 4);
      await run(level(2, '10'), q, 0);
    });

    it('keeps the level saved with the attempt when the override changes', async () => {
      await run(level(0, '4', modified), calc(), 4);
      await run(level(1, '10'), calc(), 4);
    });

    const full = calc({ modifiedLevel2: level2 });
    const SINCE = LEVELS_STAMPED_SINCE + 1;
    const LATE = { submittedAt: SINCE };
    const older = (
      answer: string,
      {
        live,
        over = {},
        copy = {},
      }: { live?: number; over?: StubData; copy?: StubData } = {}
    ) => {
      const stub = level(undefined, answer, over);
      stub.store.set(COPY(1), { ...stub.get(COPY(1)), ...copy });
      if (live !== undefined) liveLevel(stub, live);
      return stub;
    };
    const withStoredKey = (stub: ReturnType<typeof seed>) => {
      stub.store.set(`${ASSIGNMENT}/key/answers`, { questions: [full] });
      return stub;
    };

    it('scores an older attempt of a student who never had a level', async () => {
      await run(older('4'), full, 4);
      await run(older('4', { live: 0 }), full, 4);
      await run(older('4', { copy: LATE }), full, 4);
      await run(older('4', { copy: { paperBatchId: 'b1' } }), full, 4);
      await run(withStoredKey(older('4')), full, 4);
    });

    it('scores it on a quiz a substitute started', async () => {
      for (const keyed of [false, true]) {
        const stub = older('4');
        const session = stub.get(SESSION) as StubData;
        const shown = (session.publicQuestions as StubData[])[0];
        const portal = { ...shown };
        delete portal.modifiedText;
        delete portal.modifiedLevel2;
        stub.store.set(SESSION, { ...session, publicQuestions: [portal] });
        await run(keyed ? withStoredKey(stub) : stub, full, 4);
      }
    });

    it('applies a grade on another question of an older attempt', async () => {
      for (const keyed of [false, true]) {
        const stub = older('4', {
          copy: {
            answers: [
              { questionId: 'c1', answer: '4', answeredAt: T },
              { questionId: 'w1', answer: 'Because', answeredAt: T },
            ],
            grading: { w1: { pointsAwarded: 2 } },
          },
        });
        const session = stub.get(SESSION) as StubData;
        stub.store.set(SESSION, {
          ...session,
          publicQuestions: [
            ...(session.publicQuestions as StubData[]),
            { id: 'w1', type: 'free-response', text: 'Explain', points: 3 },
          ],
        });
        const questions = [full, written];
        if (keyed) stub.store.set(`${ASSIGNMENT}/key/answers`, { questions });
        const after = stub.get(COPY(1)) as StubData;
        await applyAttemptGradeWrite(
          stub.db as unknown as Db,
          {
            sessionId: 'qs1',
            responseKey: 'u1',
            n: 1,
            before: { ...after, grading: {} },
            after,
          },
          {
            db: stub.db as unknown as Drive['db'],
            getAccessToken: () => Promise.resolve('token'),
            verifiedEmail: () => Promise.resolve(null),
            downloadDriveFile: drive({ file1: { questions } }),
          }
        );
        expect(stub.get(SCORES)?.attempts).toMatchObject([
          { n: 1, points: 6, max: 7, state: 'scored' },
        ]);
      }
    });

    it('scores at the level the student started with after the override changed', async () => {
      for (const wrap of [
        (stub: ReturnType<typeof seed>) => stub,
        withStoredKey,
      ]) {
        await run(
          wrap(older('4', { live: 0, over: modified, copy: LATE })),
          full,
          4
        );
        await run(wrap(older('10', { live: 1, copy: LATE })), full, 4);
        await run(wrap(older('4', { live: 1, copy: LATE })), full, 0);
      }
    });

    it('keeps an older score when the level cannot be known', async () => {
      const paper = { ...LATE, paperBatchId: 'b1' };
      for (const how of [
        { live: 0, over: modified },
        { live: 1, over: modified },
        { live: 1 },
        { over: modified },
        { over: modified, copy: LATE },
        { live: 1, copy: paper },
        { live: 0, over: modified, copy: paper },
      ]) {
        await expectNotRescored(older('4', how));
        const stub = withStoredKey(older('4', how));
        await expectNotRescored(stub);
        await expect(
          call(stub, teacher, { sessionId: 'qs1', questionId: 'c1' })
        ).resolves.toEqual({ attempts: 0, failures: 1 });
        expect(stub.get(SCORES)?.attempts).toEqual([old]);
      }
      const reprinted = older('4', { live: 1, copy: LATE });
      reprinted.store.set(RESPONSE, {
        ...reprinted.get(RESPONSE),
        paperBatchId: 'b1',
      });
      await expectNotRescored(reprinted);
    });

    it('scores an older attempt when every level gives the same score', async () => {
      await run(
        level(undefined, '7', modified),
        calc({ modifiedLevel2: level2 }),
        0
      );
      const plain = level(undefined, '4', modified);
      const session = plain.get(SESSION) as StubData;
      const shown = (session.publicQuestions as StubData[])[0];
      plain.store.set(SESSION, {
        ...session,
        publicQuestions: [
          { ...shown, modifiedText: undefined, modifiedLevel2: undefined },
        ],
      });
      await run(plain, calc({ modifiedText: undefined }), 4);
    });

    it('drops a leftover modified answer the way the stored key does', async () => {
      const text = 'Two of {x} is ___';
      const stub = level(1, '4');
      const session = stub.get(SESSION) as StubData;
      const shown = (session.publicQuestions as StubData[])[0];
      stub.store.set(SESSION, {
        ...session,
        publicQuestions: [{ ...shown, modifiedText: text }],
      });
      await run(stub, calc({ modifiedText: text }), 4);
    });

    it('keeps the score when the question changed since', async () => {
      const spec = calc().calc as StubData;
      for (const [at, q] of [
        [1, calc({ modifiedText: 'Twice 7 is ___' })],
        [2, calc()],
        [0, calc({ calc: { ...spec, seed: 'other' } })],
        [0, calc({ calc: undefined, correctAnswer: '4' })],
      ] as const) {
        await expectNotRescored(level(at, '10'), q);
      }
    });
  });
});
