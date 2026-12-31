import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { delete: () => '__delete__' },
  }),
}));

vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    onCall: (_opts: unknown, handler: unknown) => handler,
    HttpsError: FakeHttpsError,
  };
});
vi.mock('./functionsInit', () => ({}));
vi.mock('./classlinkShared', () => ({ ALLOWED_ORIGINS: [] }));

import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  WINDOW_GRACE_MS,
  applyRating,
  handleRecordFlashcardCheckRatings,
  type CardProgress,
  handleSubmitFlashcardCheck,
  handleReopenFlashcardCheck,
  type FlashcardCheckCaller,
} from './flashcardCheck';

type Doc = Record<string, unknown>;
type Db = Parameters<typeof handleSubmitFlashcardCheck>[0];

function makeDb(docs: Record<string, Doc>) {
  const refFor = (path: string) => ({
    path,
    get: () =>
      Promise.resolve({
        exists: docs[path] !== undefined,
        data: () => docs[path],
      }),
    set: (data: Doc, opts?: { merge?: boolean }) => {
      docs[path] = opts?.merge ? { ...(docs[path] ?? {}), ...data } : data;
    },
  });
  const docRef = (path: string) => ({
    ...refFor(path),
    collection: (sub: string) => ({
      doc: (id: string) => docRef(`${path}/${sub}/${id}`),
    }),
  });
  return {
    collection: (c: string) => ({ doc: (id: string) => docRef(`${c}/${id}`) }),
    runTransaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (ref: ReturnType<typeof refFor>) => ref.get(),
        set: (
          ref: ReturnType<typeof refFor>,
          d: Doc,
          o?: { merge?: boolean }
        ) => ref.set(d, o),
        update: (ref: ReturnType<typeof refFor>, d: Doc) => {
          const next: Doc = { ...(docs[ref.path] ?? {}) };
          for (const [k, v] of Object.entries(d))
            if (v === '__delete__') delete next[k];
            else next[k] = v;
          docs[ref.path] = next;
        },
        delete: (ref: ReturnType<typeof refFor>) => {
          delete docs[ref.path];
        },
      }),
  } as unknown as Db;
}

const NOW = Date.UTC(2026, 8, 17, 12, 0, 0);
const UID = 'student-1';
const SESSION_PATH = 'flashcard_sessions/a1';
const POINTER_PATH = `student_assignments/${UID}/items/a1`;
const PROGRESS_PATH = `${SESSION_PATH}/progress/${UID}`;

const CARDS = [
  { id: 'c1', term: 'el perro', definition: 'dog' },
  { id: 'c2', term: 'la canción', definition: 'song' },
  { id: 'c3', term: 'el gato', definition: 'cat' },
  { id: 'c4', term: 'la casa', definition: 'house' },
];

const student: FlashcardCheckCaller = {
  uid: UID,
  studentRole: true,
  classIds: ['class-1'],
};

function session(over: Doc = {}): Doc {
  return {
    teacherUid: 'teacher-1',
    kind: 'check',
    checkMode: 'write',
    status: 'active',
    termLanguage: 'es-ES',
    definitionLanguage: 'en-US',
    classIds: ['class-1'],
    cards: CARDS,
    lockedSettings: {
      showFirst: 'definition',
      strict: false,
      testTypes: ['mc', 'fib'],
      testCount: 'all',
    },
    ...over,
  };
}

const writeLog = (responses: Record<string, string>) =>
  CARDS.map((card) => ({
    cardId: card.id,
    response: responses[card.id] ?? card.term,
  }));

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

describe('handleSubmitFlashcardCheck access', () => {
  it('rejects unauthenticated and non-student callers', async () => {
    const db = makeDb({ [SESSION_PATH]: session() });
    const input = { assignmentId: 'a1', answerLog: writeLog({}) };
    await expectCode(
      handleSubmitFlashcardCheck(db, null, input, NOW),
      'unauthenticated'
    );
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        { ...student, studentRole: false },
        input,
        NOW
      ),
      'permission-denied'
    );
  });

  it('denies a student outside the session classes without a pointer', async () => {
    const db = makeDb({ [SESSION_PATH]: session() });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        { ...student, classIds: ['class-9'] },
        { assignmentId: 'a1', answerLog: writeLog({}) },
        NOW
      ),
      'permission-denied'
    );
  });

  it('lets a pointer grant access and records its classId', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: session({ classIds: [] }),
      [POINTER_PATH]: { kind: 'flashcards', classId: 'class-7' },
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      { ...student, classIds: [] },
      { assignmentId: 'a1', answerLog: writeLog({}) },
      NOW
    );
    expect(result).toEqual({ score: 4, total: 4, submittedAt: NOW });
    expect(docs[PROGRESS_PATH]).toMatchObject({
      classId: 'class-7',
      cards: {},
      starred: [],
      round: 1,
      studyMs: 0,
      modesUsed: ['write'],
      tests: [],
      submittedAt: NOW,
      lastActiveAt: NOW,
    });
  });

  it('denies an excluded pointer even inside the class', async () => {
    const db = makeDb({
      [SESSION_PATH]: session(),
      [POINTER_PATH]: { excluded: true },
    });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        student,
        { assignmentId: 'a1', answerLog: writeLog({}) },
        NOW
      ),
      'permission-denied'
    );
  });

  it('ignores an exclusion planted by another teacher', async () => {
    const db = makeDb({
      [SESSION_PATH]: session(),
      [POINTER_PATH]: {
        excluded: true,
        teacherUid: 'other-teacher',
        sessionId: 'other-session',
      },
    });
    await expect(
      handleSubmitFlashcardCheck(
        db,
        student,
        { assignmentId: 'a1', answerLog: writeLog({}) },
        NOW
      )
    ).resolves.toBeDefined();
  });

  it('rejects submissions after the close window and grace', async () => {
    const db = makeDb({
      [SESSION_PATH]: session({ closeAt: NOW - WINDOW_GRACE_MS - 1 }),
    });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        student,
        { assignmentId: 'a1', answerLog: writeLog({}) },
        NOW
      ),
      'failed-precondition'
    );
  });

  it('accepts inside the grace window and honours a pointer closeAt override', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: session({ closeAt: NOW - 60_000 }),
    };
    await expect(
      handleSubmitFlashcardCheck(
        makeDb(docs),
        student,
        { assignmentId: 'a1', answerLog: writeLog({}) },
        NOW
      )
    ).resolves.toMatchObject({ score: 4 });

    const overridden = makeDb({
      [SESSION_PATH]: session({ closeAt: NOW - 10 * WINDOW_GRACE_MS }),
      [POINTER_PATH]: { classId: 'class-1', closeAt: NOW + 60_000 },
    });
    await expect(
      handleSubmitFlashcardCheck(
        overridden,
        student,
        { assignmentId: 'a1', answerLog: writeLog({}) },
        NOW
      )
    ).resolves.toMatchObject({ total: 4 });
  });

  it('rejects a second submission', async () => {
    const db = makeDb({
      [SESSION_PATH]: session(),
      [PROGRESS_PATH]: { submittedAt: NOW - 1000, score: 1, total: 4 },
    });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        student,
        { assignmentId: 'a1', answerLog: writeLog({}) },
        NOW
      ),
      'already-exists'
    );
  });

  it('rejects study sessions, ended sessions and unknown modes', async () => {
    const input = { assignmentId: 'a1', answerLog: writeLog({}) };
    for (const over of [
      { kind: 'study' },
      { status: 'ended' },
      { checkMode: undefined },
    ]) {
      await expectCode(
        handleSubmitFlashcardCheck(
          makeDb({ [SESSION_PATH]: session(over) }),
          student,
          input,
          NOW
        ),
        'failed-precondition'
      );
    }
  });

  it('rejects oversized input', async () => {
    const db = makeDb({ [SESSION_PATH]: session() });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        student,
        {
          assignmentId: 'a1',
          answerLog: [{ cardId: 'c1', response: 'x'.repeat(2001) }],
        },
        NOW
      ),
      'invalid-argument'
    );
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        student,
        { assignmentId: '', answerLog: [] },
        NOW
      ),
      'invalid-argument'
    );
  });
});

describe('submission receipts', () => {
  const RECEIPT_PATH = `${SESSION_PATH}/receipts/${UID}`;
  const shown = { mode: 'shown', visibility: 'score-only', publishedAt: 1 };

  it('writes what the student may see beside the score, and returns no score', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: session({ receipts: true }),
      [PROGRESS_PATH]: { classId: 'class-1', resultsOverride: shown },
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      { assignmentId: 'a1', answerLog: writeLog({ c2: ' ', c3: 'no' }) },
      NOW
    );
    expect(result).toEqual({ total: 4, submittedAt: NOW });
    expect(docs[PROGRESS_PATH]).toMatchObject({ score: 2, hasReceipt: true });
    expect(docs[RECEIPT_PATH]).toEqual({
      submittedAt: NOW,
      total: 4,
      completedAttempts: 1,
      answeredCount: 3,
      resultsOverride: shown,
    });
  });

  it('writes no receipt for a Check assigned before receipts', async () => {
    const docs: Record<string, Doc> = { [SESSION_PATH]: session() };
    await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      { assignmentId: 'a1', answerLog: writeLog({}) },
      NOW
    );
    expect(docs[PROGRESS_PATH]).not.toHaveProperty('hasReceipt');
    expect(docs).not.toHaveProperty([RECEIPT_PATH]);
  });

  it.each([
    ['the student', student, { assignmentId: 'a1' }],
    [
      'the teacher',
      { uid: 'teacher-1', studentRole: false, classIds: [] },
      { assignmentId: 'a1', studentUid: UID },
    ],
  ])(
    'drops the receipt when %s opens a new attempt',
    async (_n, who, input) => {
      const docs: Record<string, Doc> = {
        [SESSION_PATH]: session({ receipts: true, rules: { attemptLimit: 2 } }),
        [PROGRESS_PATH]: {
          submittedAt: NOW - 1,
          completedAttempts: 1,
          hasReceipt: true,
        },
        [RECEIPT_PATH]: { submittedAt: NOW - 1 },
      };
      await handleReopenFlashcardCheck(makeDb(docs), who, input, NOW);
      expect(docs).not.toHaveProperty([RECEIPT_PATH]);
      expect(docs[PROGRESS_PATH]).not.toHaveProperty('hasReceipt');
      expect(docs[PROGRESS_PATH]).not.toHaveProperty('submittedAt');
    }
  );
});

describe('handleSubmitFlashcardCheck flashcards mode', () => {
  const flashSession = session({
    checkMode: 'flashcards',
    masteryThreshold: 2,
  });
  const streaks = (s: number) =>
    Object.fromEntries(CARDS.map((c) => [c.id, { s, due: 1, c: s, w: 0 }]));

  it('submits once every card meets the threshold', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: flashSession,
      [PROGRESS_PATH]: { classId: 'class-1', cards: streaks(2), round: 5 },
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: [],
        flags: [{ cardId: 'c1', response: 'x' }],
      },
      NOW
    );
    expect(result).toEqual({ score: 4, total: 4, submittedAt: NOW });
    expect(docs[PROGRESS_PATH]).toMatchObject({
      round: 5,
      answerLog: [],
      flags: [],
      score: 4,
    });
  });

  it('rejects when a card is below the threshold', async () => {
    const cards = { ...streaks(2), c3: { s: 1, due: 1, c: 1, w: 0 } };
    const db = makeDb({
      [SESSION_PATH]: flashSession,
      [PROGRESS_PATH]: { cards },
    });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        student,
        { assignmentId: 'a1', answerLog: [] },
        NOW
      ),
      'failed-precondition'
    );
  });
});

describe('handleRecordFlashcardCheckRatings', () => {
  const flashSession = session({
    checkMode: 'flashcards',
    masteryThreshold: 3,
  });
  const rate = (
    docs: Record<string, Doc>,
    ratings: unknown[],
    caller: FlashcardCheckCaller | null = student
  ) =>
    handleRecordFlashcardCheckRatings(
      makeDb(docs),
      caller,
      { assignmentId: 'a1', ratings },
      NOW
    );
  const cardsOf = (docs: Record<string, Doc>) =>
    (docs[PROGRESS_PATH] as { cards: Record<string, unknown> }).cards;

  it('creates progress and steps the schedule from each rating', async () => {
    const docs: Record<string, Doc> = { [SESSION_PATH]: flashSession };
    const result = await rate(docs, [
      { cardId: 'c1', correct: true, round: 1 },
      { cardId: 'c2', correct: false, round: 1 },
    ]);
    expect(result).toEqual({ applied: 2 });
    expect(docs[PROGRESS_PATH]).toMatchObject({
      classId: 'class-1',
      modesUsed: ['flashcards'],
      lastActiveAt: NOW,
    });
    expect(cardsOf(docs)).toEqual({
      c1: { s: 1, due: 2, c: 1, w: 0 },
      c2: { s: 0, due: 2, c: 0, w: 1 },
    });
  });

  it('ignores ratings for cards that are not due, so a retried batch changes nothing', async () => {
    const docs: Record<string, Doc> = { [SESSION_PATH]: flashSession };
    const batch = [
      { cardId: 'c1', correct: true, round: 1 },
      { cardId: 'c1', correct: true, round: 2 },
      { cardId: 'c1', correct: true, round: 2 },
    ];
    expect(await rate(docs, batch)).toEqual({ applied: 2 });
    expect(await rate(docs, batch)).toEqual({ applied: 0 });
    expect(cardsOf(docs).c1).toEqual({ s: 2, due: 4, c: 2, w: 0 });
  });

  it('only reaches mastery through the schedule, and the submit then accepts it', async () => {
    const docs: Record<string, Doc> = { [SESSION_PATH]: flashSession };
    const ratings = [1, 2, 4].flatMap((round) =>
      CARDS.map((card) => ({ cardId: card.id, correct: true, round }))
    );
    await rate(docs, ratings);
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      { assignmentId: 'a1', answerLog: [] },
      NOW
    );
    expect(result.score).toBe(4);
  });

  it('skips unknown cards', async () => {
    const docs: Record<string, Doc> = { [SESSION_PATH]: flashSession };
    expect(
      await rate(docs, [{ cardId: 'nope', correct: true, round: 1 }])
    ).toEqual({ applied: 0 });
    expect(docs[PROGRESS_PATH]).toBeUndefined();
  });

  it('refuses other Check modes, ended or closed sessions, and submitted students', async () => {
    const one = [{ cardId: 'c1', correct: true, round: 1 }];
    await expectCode(
      rate({ [SESSION_PATH]: session({ checkMode: 'write' }) }, one),
      'failed-precondition'
    );
    await expectCode(
      rate({ [SESSION_PATH]: session({ kind: 'study' }) }, one),
      'failed-precondition'
    );
    await expectCode(
      rate({ [SESSION_PATH]: { ...flashSession, status: 'ended' } }, one),
      'failed-precondition'
    );
    await expectCode(
      rate(
        {
          [SESSION_PATH]: {
            ...flashSession,
            closeAt: NOW - WINDOW_GRACE_MS - 1,
          },
        },
        one
      ),
      'failed-precondition'
    );
    await expectCode(
      rate(
        {
          [SESSION_PATH]: flashSession,
          [PROGRESS_PATH]: { cards: {}, submittedAt: NOW - 1 },
        },
        one
      ),
      'already-exists'
    );
  });

  it('refuses signed-out, non-student and unassigned callers', async () => {
    const docs = { [SESSION_PATH]: flashSession };
    const one = [{ cardId: 'c1', correct: true, round: 1 }];
    await expectCode(rate(docs, one, null), 'unauthenticated');
    await expectCode(
      rate(docs, one, { ...student, studentRole: false }),
      'permission-denied'
    );
    await expectCode(
      rate(docs, one, { ...student, classIds: ['class-9'] }),
      'permission-denied'
    );
  });

  it('rejects malformed ratings', async () => {
    const docs = { [SESSION_PATH]: flashSession };
    await expectCode(rate(docs, []), 'invalid-argument');
    await expectCode(
      rate(docs, [{ cardId: 'c1', correct: 'yes', round: 1 }]),
      'invalid-argument'
    );
    await expectCode(
      rate(docs, [{ cardId: 'c1', correct: true, round: 0 }]),
      'invalid-argument'
    );
    await expectCode(
      rate(docs, [{ cardId: 'c1', correct: true, round: 1.5 }]),
      'invalid-argument'
    );
  });
});

describe('handleSubmitFlashcardCheck write mode', () => {
  it('accepts an accent typo when strict is off', async () => {
    const docs: Record<string, Doc> = { [SESSION_PATH]: session() };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: writeLog({ c2: 'la cancion', c3: 'el raton' }).map(
          (entry) => ({
            ...entry,
            attempts: entry.cardId === 'c3' ? 2.7 : undefined,
          })
        ),
      },
      NOW
    );
    expect(result.score).toBe(3);
    const log = docs[PROGRESS_PATH].answerLog as Doc[];
    expect(log.find((e) => e.cardId === 'c2')).toEqual({
      cardId: 'c2',
      response: 'la cancion',
      attempts: 1,
      correct: true,
    });
    expect(log.find((e) => e.cardId === 'c3')).toMatchObject({
      attempts: 2,
      correct: false,
    });
  });

  it('rejects the accent typo when strict is on', async () => {
    const db = makeDb({
      [SESSION_PATH]: session({
        lockedSettings: { showFirst: 'definition', strict: true },
      }),
    });
    const result = await handleSubmitFlashcardCheck(
      db,
      student,
      { assignmentId: 'a1', answerLog: writeLog({ c2: 'la cancion' }) },
      NOW
    );
    expect(result).toMatchObject({ score: 3, total: 4 });
  });

  it('grades against the definition when the term is shown first', async () => {
    const db = makeDb({
      [SESSION_PATH]: session({ lockedSettings: { showFirst: 'term' } }),
    });
    const result = await handleSubmitFlashcardCheck(
      db,
      student,
      {
        assignmentId: 'a1',
        answerLog: CARDS.map((c) => ({ cardId: c.id, response: c.definition })),
      },
      NOW
    );
    expect(result.score).toBe(4);
  });

  it('rejects a log that misses, repeats or invents cards', async () => {
    const db = makeDb({ [SESSION_PATH]: session() });
    const full = writeLog({});
    for (const answerLog of [
      full.slice(0, 3),
      [...full.slice(0, 3), full[0]],
      [...full.slice(0, 3), { cardId: 'nope', response: 'x' }],
    ]) {
      await expectCode(
        handleSubmitFlashcardCheck(
          db,
          student,
          { assignmentId: 'a1', answerLog },
          NOW
        ),
        'invalid-argument'
      );
    }
  });
});

describe('handleSubmitFlashcardCheck card subset', () => {
  const subsetPointer = (questionIds: string[]) => ({
    kind: 'flashcards',
    classId: 'class-1',
    override: { questionIds },
  });
  const rules = { attemptLimit: 1, sessionOptions: {} };

  it("grades only the student's cards on a Check with rules", async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: session({ rules }),
      [POINTER_PATH]: subsetPointer(['c1', 'c3']),
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: writeLog({}).filter((e) => ['c1', 'c3'].includes(e.cardId)),
      },
      NOW
    );
    expect(result).toEqual({ score: 2, total: 2, submittedAt: NOW });
  });

  it('rejects a card outside the subset', async () => {
    const db = makeDb({
      [SESSION_PATH]: session({ rules }),
      [POINTER_PATH]: subsetPointer(['c1', 'c3']),
    });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        student,
        { assignmentId: 'a1', answerLog: writeLog({}) },
        NOW
      ),
      'invalid-argument'
    );
  });

  it('takes typed answers when the subset is too small for multiple choice', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: session({
        rules,
        checkMode: 'test',
        lockedSettings: {
          showFirst: 'definition',
          strict: false,
          testTypes: ['mc'],
          testCount: 'all',
        },
      }),
      [POINTER_PATH]: subsetPointer(['c1', 'c3']),
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: [
          { cardId: 'c1', response: 'el perro', type: 'fib' },
          { cardId: 'c3', response: 'el gato', type: 'fib' },
        ],
      },
      NOW
    );
    expect(result).toEqual({ score: 2, total: 2, submittedAt: NOW });
  });

  it('ignores the subset on a Check without rules or session options, or when no card matches', async () => {
    for (const [over, ids] of [
      [{}, ['c1']],
      [{ rules: { attemptLimit: 1 } }, ['c1']],
      [{ rules }, ['gone']],
    ] as const) {
      const docs: Record<string, Doc> = {
        [SESSION_PATH]: session(over),
        [POINTER_PATH]: subsetPointer([...ids]),
      };
      const result = await handleSubmitFlashcardCheck(
        makeDb(docs),
        student,
        { assignmentId: 'a1', answerLog: writeLog({}) },
        NOW
      );
      expect(result.total).toBe(4);
    }
  });
});

describe('handleSubmitFlashcardCheck test mode', () => {
  const testSession = (over: Doc = {}) =>
    session({
      checkMode: 'test',
      lockedSettings: {
        showFirst: 'definition',
        strict: false,
        testTypes: ['mc'],
        testCount: 2,
        ...over,
      },
    });

  it('requires the locked count and types', async () => {
    const db = makeDb({ [SESSION_PATH]: testSession() });
    for (const answerLog of [
      [{ cardId: 'c1', response: 'el perro', type: 'mc' }],
      [
        { cardId: 'c1', response: 'el perro', type: 'mc' },
        { cardId: 'c2', response: 'la canción', type: 'fib' },
      ],
      [
        { cardId: 'c1', response: 'el perro', type: 'mc' },
        { cardId: 'c2', response: 'la canción' },
      ],
      [
        { cardId: 'c1', response: 'el perro', type: 'mc' },
        { cardId: 'c1', response: 'el perro', type: 'mc' },
      ],
    ]) {
      await expectCode(
        handleSubmitFlashcardCheck(
          db,
          student,
          { assignmentId: 'a1', answerLog },
          NOW
        ),
        'invalid-argument'
      );
    }
  });

  it('grades multiple choice by exact string', async () => {
    const docs: Record<string, Doc> = { [SESSION_PATH]: testSession() };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: [
          { cardId: 'c1', response: 'el perro', type: 'mc' },
          { cardId: 'c2', response: 'la cancion', type: 'mc' },
        ],
      },
      NOW
    );
    expect(result).toEqual({ score: 1, total: 2, submittedAt: NOW });
    expect(docs[PROGRESS_PATH].answerLog).toEqual([
      { cardId: 'c1', response: 'el perro', type: 'mc', correct: true },
      { cardId: 'c2', response: 'la cancion', type: 'mc', correct: false },
    ]);
  });

  it('grades fill-in-the-blank with the matcher', async () => {
    const db = makeDb({
      [SESSION_PATH]: testSession({ testTypes: ['fib'], testCount: 'all' }),
    });
    const result = await handleSubmitFlashcardCheck(
      db,
      student,
      {
        assignmentId: 'a1',
        answerLog: CARDS.map((c) => ({
          cardId: c.id,
          response: c.id === 'c2' ? 'cancion' : c.term,
          type: 'fib',
        })),
      },
      NOW
    );
    expect(result).toMatchObject({ score: 4, total: 4 });
  });

  it('rejects multiple choice when the set has fewer than four cards', async () => {
    const db = makeDb({
      [SESSION_PATH]: session({
        checkMode: 'test',
        cards: CARDS.slice(0, 3),
        lockedSettings: { testTypes: ['mc'], testCount: 1 },
      }),
    });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        student,
        {
          assignmentId: 'a1',
          answerLog: [{ cardId: 'c1', response: 'dog', type: 'mc' }],
        },
        NOW
      ),
      'invalid-argument'
    );
  });

  it('keeps only one flag per graded card', async () => {
    const docs: Record<string, Doc> = { [SESSION_PATH]: testSession() };
    await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: [
          { cardId: 'c1', response: 'el perro', type: 'mc' },
          { cardId: 'c2', response: 'la cancion', type: 'mc' },
        ],
        flags: [
          { cardId: 'c2', response: 'la cancion' },
          { cardId: 'c2', response: 'again' },
          { cardId: 'c4', response: 'not graded' },
        ],
      },
      NOW
    );
    expect(docs[PROGRESS_PATH].flags).toEqual([
      { cardId: 'c2', response: 'la cancion' },
    ]);
  });
});

describe('handleSubmitFlashcardCheck matching', () => {
  const matchingSession = (over: Doc = {}) =>
    session({
      checkMode: 'test',
      lockedSettings: {
        showFirst: 'definition',
        strict: false,
        testTypes: ['matching'],
        testCount: 'all',
        ...over,
      },
    });
  const pairs = (responses: Record<string, string>) =>
    CARDS.map((card) => ({
      cardId: card.id,
      response: responses[card.id] ?? card.term,
      type: 'matching',
    }));

  it('scores each pair against the session cards', async () => {
    const docs: Record<string, Doc> = { [SESSION_PATH]: matchingSession() };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: pairs({ c1: 'el gato', c3: 'el perro' }),
      },
      NOW
    );
    expect(result).toEqual({ score: 2, total: 4, submittedAt: NOW });
    expect(docs[PROGRESS_PATH].answerLog).toEqual([
      { cardId: 'c1', response: 'el gato', type: 'matching', correct: false },
      {
        cardId: 'c2',
        response: 'la canción',
        type: 'matching',
        correct: true,
      },
      { cardId: 'c3', response: 'el perro', type: 'matching', correct: false },
      { cardId: 'c4', response: 'la casa', type: 'matching', correct: true },
    ]);
  });

  it('scores a typed variant, a repeated answer or an invented one as wrong', async () => {
    const variants: Array<Record<string, string>> = [
      { c2: 'la cancion' },
      { c1: 'la casa' },
      { c1: 'invented' },
      { c1: 'dog' },
    ];
    for (const responses of variants) {
      const docs: Record<string, Doc> = { [SESSION_PATH]: matchingSession() };
      const result = await handleSubmitFlashcardCheck(
        makeDb(docs),
        student,
        { assignmentId: 'a1', answerLog: pairs(responses) },
        NOW
      );
      expect(result).toEqual({ score: 3, total: 4, submittedAt: NOW });
    }
  });

  it('grades a typed answer from an older page as wrong unless it is exact', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: matchingSession({ testTypes: ['fib', 'matching'] }),
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: [
          { cardId: 'c1', response: 'el pero', type: 'matching' },
          { cardId: 'c2', response: 'la canción', type: 'fib' },
          { cardId: 'c3', response: 'el gato', type: 'matching' },
          { cardId: 'c4', response: 'la casa', type: 'fib' },
        ],
      },
      NOW
    );
    expect(result).toEqual({ score: 3, total: 4, submittedAt: NOW });
    expect(
      (docs[PROGRESS_PATH].answerLog as Array<{ correct: boolean }>)[0]
    ).toMatchObject({ correct: false });
  });

  it('defaults a Check with no saved types to multiple choice and fill in the blank', async () => {
    await expectCode(
      handleSubmitFlashcardCheck(
        makeDb({
          [SESSION_PATH]: matchingSession({ testTypes: [] }),
        }),
        student,
        { assignmentId: 'a1', answerLog: pairs({}) },
        NOW
      ),
      'invalid-argument'
    );
  });

  const sevenCards = [
    ...CARDS,
    { id: 'c5', term: 'el sol', definition: 'sun' },
    { id: 'c6', term: 'la luna', definition: 'moon' },
    { id: 'c7', term: 'el mar', definition: 'sea' },
  ];
  const sevenSession = () =>
    session({
      checkMode: 'test',
      cards: sevenCards,
      lockedSettings: {
        showFirst: 'definition',
        strict: false,
        testTypes: ['matching'],
        testCount: 'all',
      },
      rules: { sessionOptions: { timeLimitMinutes: 10 } },
    });
  const sevenLog = () => [
    ...sevenCards.slice(0, 6).map((card) => ({
      cardId: card.id,
      response: card.term,
      type: 'matching',
    })),
    { cardId: 'c7', response: 'el mar', type: 'fib' },
  ];

  it('accepts the fill in the blank question left over from a 7-card matching test', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: sevenSession(),
      [PROGRESS_PATH]: { attemptStartedAt: NOW - 60_000 },
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      { assignmentId: 'a1', answerLog: sevenLog() },
      NOW
    );
    expect(result).toEqual({ score: 7, total: 7, submittedAt: NOW });
  });

  it('accepts the leftover fill in the blank on a forced submit too', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: sevenSession(),
      [PROGRESS_PATH]: { attemptStartedAt: NOW - 60_000 },
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      { assignmentId: 'a1', answerLog: sevenLog().slice(3), forced: 'time' },
      NOW
    );
    expect(result).toMatchObject({ score: 4, total: 7 });
  });

  it('refuses matching when the teacher did not lock it in', async () => {
    await expectCode(
      handleSubmitFlashcardCheck(
        makeDb({ [SESSION_PATH]: matchingSession({ testTypes: ['fib'] }) }),
        student,
        { assignmentId: 'a1', answerLog: pairs({}) },
        NOW
      ),
      'invalid-argument'
    );
  });

  it('refuses matching when the set has fewer than four cards', async () => {
    await expectCode(
      handleSubmitFlashcardCheck(
        makeDb({
          [SESSION_PATH]: session({
            checkMode: 'test',
            cards: CARDS.slice(0, 3),
            lockedSettings: {
              showFirst: 'definition',
              testTypes: ['matching'],
              testCount: 'all',
            },
          }),
        }),
        student,
        { assignmentId: 'a1', answerLog: pairs({}).slice(0, 3) },
        NOW
      ),
      'invalid-argument'
    );
  });
});

describe('handleSubmitFlashcardCheck per-period access', () => {
  const SEAT_PATH = `${SESSION_PATH}/seats/${UID}`;
  const CONTENT_PATH = `${SESSION_PATH}/content/cards`;
  const input = { assignmentId: 'a1', answerLog: writeLog({}) };
  const periodSession = (over: Doc = {}) =>
    session({
      cards: [],
      cardsInContent: true,
      classIds: ['class-1', 'class-2'],
      periodAccess: {
        'class-1': { state: 'closed' },
        'class-2': { state: 'open' },
      },
      ...over,
    });

  it("refuses a student whose seat's period is closed", async () => {
    const db = makeDb({
      [SESSION_PATH]: periodSession(),
      [SEAT_PATH]: { classId: 'class-1' },
      [CONTENT_PATH]: { cards: CARDS },
    });
    await expect(
      handleSubmitFlashcardCheck(db, student, input, NOW)
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      message: "Your class period isn't open right now.",
    });
  });

  it('refuses a student with no seat', async () => {
    const db = makeDb({
      [SESSION_PATH]: periodSession(),
      [CONTENT_PATH]: { cards: CARDS },
    });
    await expectCode(
      handleSubmitFlashcardCheck(db, student, input, NOW),
      'failed-precondition'
    );
  });

  it('grades from the content doc when the period is open', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: periodSession(),
      [SEAT_PATH]: { classId: 'class-2' },
      [CONTENT_PATH]: { cards: CARDS },
    };
    await expect(
      handleSubmitFlashcardCheck(
        makeDb(docs),
        { ...student, classIds: ['class-2'] },
        input,
        NOW
      )
    ).resolves.toEqual({ score: 4, total: 4, submittedAt: NOW });
  });

  it('lets a Let in now pass through a closed period', async () => {
    const db = makeDb({
      [SESSION_PATH]: periodSession({ studentAccess: { [UID]: NOW + 60_000 } }),
      [SEAT_PATH]: { classId: 'class-1' },
      [CONTENT_PATH]: { cards: CARDS },
    });
    await expect(
      handleSubmitFlashcardCheck(db, student, input, NOW)
    ).resolves.toMatchObject({ score: 4 });
  });

  it('ignores an expired Let in now', async () => {
    const db = makeDb({
      [SESSION_PATH]: periodSession({ studentAccess: { [UID]: NOW - 1 } }),
      [SEAT_PATH]: { classId: 'class-1' },
      [CONTENT_PATH]: { cards: CARDS },
    });
    await expectCode(
      handleSubmitFlashcardCheck(db, student, input, NOW),
      'failed-precondition'
    );
  });

  it('refuses when the content doc has no cards', async () => {
    const db = makeDb({
      [SESSION_PATH]: periodSession(),
      [SEAT_PATH]: { classId: 'class-2' },
    });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        { ...student, classIds: ['class-2'] },
        input,
        NOW
      ),
      'failed-precondition'
    );
  });
});

describe('applyRating', () => {
  const cases = JSON.parse(
    readFileSync(resolve(__dirname, 'flashcardSchedule.cases.json'), 'utf8')
  ) as Array<{
    name: string;
    ratings: Array<{ round: number; correct: boolean }>;
    expected: CardProgress;
  }>;
  it.each(cases)(
    'matches the client schedule: $name',
    ({ ratings, expected }) => {
      const result = ratings.reduce<CardProgress>(
        (current, rating) => applyRating(current, rating.round, rating.correct),
        { s: 0, due: 1, c: 0, w: 0 }
      );
      expect(result).toEqual(expected);
    }
  );
});

describe('handleSubmitFlashcardCheck staff audience', () => {
  const staff: FlashcardCheckCaller = {
    uid: UID,
    studentRole: false,
    classIds: [],
    staff: {
      staffEmail: 'pat@orono.k12.mn.us',
      staffName: () => Promise.resolve('Pat T'),
    },
  };
  const input = { assignmentId: 'a1', answerLog: writeLog({}) };

  it('grades district staff on a staff session and names their progress', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: session({
        audience: 'staff',
        classIds: [],
        receipts: true,
      }),
    };
    await handleSubmitFlashcardCheck(makeDb(docs), staff, input, NOW);
    expect(docs[`${SESSION_PATH}/receipts/${UID}`]).toMatchObject({
      submittedAt: NOW,
      total: CARDS.length,
    });
    expect(docs[PROGRESS_PATH]).toMatchObject({
      staffEmail: 'pat@orono.k12.mn.us',
      staffName: 'Pat T',
      score: CARDS.length,
    });
  });

  it('refuses students on a staff session and staff on a student session', async () => {
    await expectCode(
      handleSubmitFlashcardCheck(
        makeDb({ [SESSION_PATH]: session({ audience: 'staff' }) }),
        student,
        input,
        NOW
      ),
      'permission-denied'
    );
    await expectCode(
      handleSubmitFlashcardCheck(
        makeDb({ [SESSION_PATH]: session() }),
        staff,
        input,
        NOW
      ),
      'permission-denied'
    );
  });
});

describe('handleSubmitFlashcardCheck speak mode', () => {
  const spoken = (card: { id: string; term: string }) => ({
    ...card,
    speak: {
      term: card.term,
      status: 'ready',
      refs: [{ dialect: 'es-419', tokens: ['a'], stress: [] }],
    },
  });
  const SPEAK_CARDS = [...CARDS.slice(0, 3).map(spoken), CARDS[3]];
  const speakSession = () =>
    session({ checkMode: 'speak', cards: SPEAK_CARDS });
  const speakLog = (passed: Record<string, boolean>) =>
    Object.entries(passed).map(([cardId, ok]) => ({
      cardId,
      response: '',
      type: 'speak',
      attempts: 2,
      passed: ok,
    }));

  it('scores the device verdicts over the cards the student said', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: speakSession(),
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: speakLog({ c1: true, c2: false, c3: true }),
      },
      NOW
    );
    expect(result).toMatchObject({ score: 2, total: 3 });
    expect((docs[PROGRESS_PATH].answerLog as Doc[])[1]).toEqual({
      cardId: 'c2',
      response: '',
      type: 'speak',
      attempts: 2,
      passed: false,
      correct: false,
    });
  });

  it("uses every card when the student's subset has none that can be spoken", async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: {
        ...speakSession(),
        rules: { attemptLimit: 1, sessionOptions: {} },
      },
      [POINTER_PATH]: {
        kind: 'flashcards',
        classId: 'class-1',
        override: { questionIds: ['c4'] },
      },
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: speakLog({ c1: true, c2: true, c3: true }),
      },
      NOW
    );
    expect(result).toMatchObject({ score: 3, total: 3 });
  });

  it('rejects a log that skips, repeats or invents cards, or has no verdict', async () => {
    for (const answerLog of [
      [],
      speakLog({ c1: true, c2: true }),
      speakLog({ c1: true, c2: true, c3: true, c4: true }),
      speakLog({ c1: true, c2: true, c4: true }),
      [
        ...speakLog({ c1: true, c2: true }),
        { cardId: 'c3', response: '', type: 'speak' },
      ],
      [
        ...speakLog({ c1: true, c2: true }),
        { cardId: 'c3', response: '', passed: true },
      ],
      speakLog({ c1: true, c2: true, nope: true }),
      [...speakLog({ c1: true, c2: true }), ...speakLog({ c1: false })],
    ]) {
      await expectCode(
        handleSubmitFlashcardCheck(
          makeDb({ [SESSION_PATH]: speakSession() }),
          student,
          { assignmentId: 'a1', answerLog },
          NOW
        ),
        'invalid-argument'
      );
    }
  });

  it('refuses a Speak check with no speakable card', async () => {
    await expectCode(
      handleSubmitFlashcardCheck(
        makeDb({ [SESSION_PATH]: session({ checkMode: 'speak' }) }),
        student,
        { assignmentId: 'a1', answerLog: speakLog({ c1: true }) },
        NOW
      ),
      'failed-precondition'
    );
  });

  it('refuses Speak answers in a test check', async () => {
    await expectCode(
      handleSubmitFlashcardCheck(
        makeDb({ [SESSION_PATH]: session({ checkMode: 'test' }) }),
        student,
        {
          assignmentId: 'a1',
          answerLog: speakLog({ c1: true, c2: true, c3: true, c4: true }),
        },
        NOW
      ),
      'invalid-argument'
    );
  });
});

describe('forced submissions', () => {
  const timed = (over: Doc = {}) =>
    session({
      rules: { attemptLimit: 1, sessionOptions: { timeLimitMinutes: 10 } },
      ...over,
    });

  const started = (startedAt = NOW - 10 * 60_000): Doc => ({
    classId: 'class-1',
    attemptStartedAt: { toMillis: () => startedAt },
  });

  it('counts unanswered cards as wrong when time runs out', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: timed(),
      [PROGRESS_PATH]: started(),
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: [{ cardId: 'c1', response: 'el perro' }],
        forced: 'time',
      },
      NOW
    );
    expect(result).toEqual({ score: 1, total: 4, submittedAt: NOW });
    expect(docs[PROGRESS_PATH]).toMatchObject({
      forcedSubmit: 'time',
      completedAttempts: 1,
    });
    expect(
      (docs[PROGRESS_PATH].answerLog as Doc[]).map((e) => e.cardId)
    ).toEqual(['c1', 'c2', 'c3', 'c4']);
  });

  it('counts an exact answer the typed matcher would split when time runs out', async () => {
    const cards = (session().cards as Doc[]).map((card, i) =>
      i === 0 ? { ...card, term: 'house / home' } : card
    );
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: timed({ cards }),
      [PROGRESS_PATH]: started(),
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: [{ cardId: 'c1', response: 'house / home' }],
        forced: 'time',
      },
      NOW
    );
    expect(result.score).toBe(1);
  });

  it("accepts a tab submit the student's own tab rule forces", async () => {
    const tabSession = session({
      rules: {
        attemptLimit: 1,
        sessionOptions: {
          tabWarningsEnabled: true,
          tabWarningThreshold: 'off',
          tabAwayLimitSeconds: 30,
        },
      },
    });
    const submitTab = (pointer?: Doc) =>
      handleSubmitFlashcardCheck(
        makeDb({
          [SESSION_PATH]: tabSession,
          ...(pointer ? { [POINTER_PATH]: pointer } : {}),
        }),
        student,
        { assignmentId: 'a1', answerLog: [], forced: 'tab' },
        NOW
      );
    await expectCode(submitTab(), 'failed-precondition');
    for (const override of [{ tabWarningThreshold: 2 }, { tabAwayLimit: 20 }])
      await expect(
        submitTab({ kind: 'flashcards', classId: 'class-1', override })
      ).resolves.toMatchObject({ score: 0, total: 4 });
  });

  it('pads a timed-out Test with the remaining questions, graded as typed', async () => {
    const docs: Record<string, Doc> = {
      [PROGRESS_PATH]: started(),
      [SESSION_PATH]: timed({
        checkMode: 'test',
        lockedSettings: {
          showFirst: 'definition',
          strict: false,
          testTypes: ['mc'],
          testCount: 3,
        },
      }),
    };
    const result = await handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      {
        assignmentId: 'a1',
        answerLog: [{ cardId: 'c2', response: 'la canción' }],
        forced: 'time',
      },
      NOW
    );
    expect(result).toEqual({ score: 1, total: 3, submittedAt: NOW });
  });

  const submitWrite = (docs: Record<string, Doc>, at: number) =>
    handleSubmitFlashcardCheck(
      makeDb(docs),
      student,
      { assignmentId: 'a1', answerLog: writeLog({}) },
      at
    );

  it('grades an on-time complete submission as ordinary', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: timed(),
      [PROGRESS_PATH]: started(NOW - 10 * 60_000),
    };
    await expect(submitWrite(docs, NOW + 60_000)).resolves.toMatchObject({
      score: 4,
    });
    expect(docs[PROGRESS_PATH].forcedSubmit).toBeUndefined();
  });

  it('marks a complete submission sent past the limit and grace as timed out', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: timed(),
      [PROGRESS_PATH]: started(NOW - 60 * 60_000),
    };
    await submitWrite(docs, NOW);
    expect(docs[PROGRESS_PATH]).toMatchObject({ forcedSubmit: 'time' });
  });

  it("gives the student's extra time before marking it timed out", async () => {
    const docs = (override: Doc): Record<string, Doc> => ({
      [SESSION_PATH]: timed(),
      [PROGRESS_PATH]: started(NOW - 18 * 60_000),
      [POINTER_PATH]: { kind: 'flashcards', classId: 'class-1', override },
    });
    const onTime = docs({ timeMultiplier: 2 });
    await submitWrite(onTime, NOW);
    expect(onTime[PROGRESS_PATH].forcedSubmit).toBeUndefined();
    const unlimited = docs({ timeMultiplier: 'unlimited' });
    await submitWrite(unlimited, NOW + 600 * 60_000);
    expect(unlimited[PROGRESS_PATH].forcedSubmit).toBeUndefined();
    const late = docs({ timeMultiplier: 1.5 });
    await submitWrite(late, NOW);
    expect(late[PROGRESS_PATH].forcedSubmit).toBe('time');
  });

  it("reads a previous client's ms start", async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: timed(),
      [PROGRESS_PATH]: {
        classId: 'class-1',
        attemptStartedAt: NOW - 60 * 60_000,
      },
    };
    await submitWrite(docs, NOW);
    expect(docs[PROGRESS_PATH]).toMatchObject({ forcedSubmit: 'time' });
    const onTime: Record<string, Doc> = {
      [SESSION_PATH]: timed(),
      [PROGRESS_PATH]: { classId: 'class-1', attemptStartedAt: NOW - 60_000 },
    };
    await submitWrite(onTime, NOW);
    expect(onTime[PROGRESS_PATH].forcedSubmit).toBeUndefined();
  });

  it('submits a timed Check with no start stamp as timed out', async () => {
    for (const progress of [undefined, { classId: 'class-1' }]) {
      const docs: Record<string, Doc> = {
        [SESSION_PATH]: timed(),
        ...(progress ? { [PROGRESS_PATH]: progress } : {}),
      };
      await submitWrite(docs, NOW);
      expect(docs[PROGRESS_PATH].forcedSubmit).toBe('time');
    }
  });

  it('scores mastered cards only on a flashcards-mode Check sent late', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: timed({ checkMode: 'flashcards' }),
      [PROGRESS_PATH]: {
        ...started(NOW - 60 * 60_000),
        cards: { c1: { s: 3, due: 9, c: 3, w: 0 } },
      },
    };
    await expect(
      handleSubmitFlashcardCheck(
        makeDb(docs),
        student,
        { assignmentId: 'a1', answerLog: [] },
        NOW
      )
    ).resolves.toMatchObject({ score: 1, total: 4 });
    expect(docs[PROGRESS_PATH].forcedSubmit).toBe('time');
  });

  it('refuses a forced submission without the rule that forces it', async () => {
    const db = makeDb({ [SESSION_PATH]: session() });
    await expectCode(
      handleSubmitFlashcardCheck(
        db,
        student,
        { assignmentId: 'a1', answerLog: [], forced: 'tab' },
        NOW
      ),
      'failed-precondition'
    );
  });
});

describe('handleReopenFlashcardCheck', () => {
  const submitted = (over: Doc = {}): Doc => ({
    classId: 'class-1',
    submittedAt: NOW - 1000,
    score: 2,
    total: 4,
    answerLog: [],
    flags: [],
    completedAttempts: 1,
    checkLog: { c1: { response: 'dog', attempts: 1, done: true } },
    ...over,
  });

  it('gives a student another try within the attempts allowed', async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: session({
        rules: { attemptLimit: 2, sessionOptions: {} },
      }),
      [PROGRESS_PATH]: submitted(),
    };
    await handleReopenFlashcardCheck(
      makeDb(docs),
      student,
      { assignmentId: 'a1' },
      NOW
    );
    expect(docs[PROGRESS_PATH].submittedAt).toBeUndefined();
    expect(docs[PROGRESS_PATH].checkLog).toBeUndefined();
    expect(docs[PROGRESS_PATH].completedAttempts).toBe(1);
  });

  it('refuses another try once the attempts are used, and on older Checks', async () => {
    for (const rules of [{ attemptLimit: 1, sessionOptions: {} }, undefined]) {
      const docs: Record<string, Doc> = {
        [SESSION_PATH]: session(rules ? { rules } : {}),
        [PROGRESS_PATH]: submitted(),
      };
      await expectCode(
        handleReopenFlashcardCheck(
          makeDb(docs),
          student,
          { assignmentId: 'a1' },
          NOW
        ),
        'failed-precondition'
      );
    }
  });

  it('leaves a tab auto-submit for the teacher to unlock, and clears the results lock on reopen', async () => {
    const rules = { attemptLimit: null, sessionOptions: {} };
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: session({ rules }),
      [PROGRESS_PATH]: submitted({ forcedSubmit: 'tab' }),
    };
    await expectCode(
      handleReopenFlashcardCheck(
        makeDb(docs),
        student,
        { assignmentId: 'a1' },
        NOW
      ),
      'failed-precondition'
    );
    docs[PROGRESS_PATH] = submitted({
      resultsLockedOut: true,
      resultsTabWarnings: 3,
      handRaisedAt: NOW,
    });
    await handleReopenFlashcardCheck(
      makeDb(docs),
      student,
      { assignmentId: 'a1' },
      NOW
    );
    expect(docs[PROGRESS_PATH].resultsLockedOut).toBeUndefined();
    expect(docs[PROGRESS_PATH].resultsTabWarnings).toBeUndefined();
    expect(docs[PROGRESS_PATH].handRaisedAt).toBeUndefined();
  });

  it("lets the session teacher unlock an attempt with the student's answers kept", async () => {
    const docs: Record<string, Doc> = {
      [SESSION_PATH]: session(),
      [PROGRESS_PATH]: submitted(),
    };
    const teacher = { uid: 'teacher-1', studentRole: false, classIds: [] };
    await expectCode(
      handleReopenFlashcardCheck(
        makeDb(docs),
        { ...teacher, uid: 'teacher-2' },
        { assignmentId: 'a1', studentUid: UID },
        NOW
      ),
      'permission-denied'
    );
    await expectCode(
      handleReopenFlashcardCheck(
        makeDb(docs),
        student,
        { assignmentId: 'a1', studentUid: UID },
        NOW
      ),
      'permission-denied'
    );
    await handleReopenFlashcardCheck(
      makeDb(docs),
      teacher,
      { assignmentId: 'a1', studentUid: UID },
      NOW
    );
    expect(docs[PROGRESS_PATH].submittedAt).toBeUndefined();
    expect(docs[PROGRESS_PATH].checkLog).toBeDefined();
    expect(docs[PROGRESS_PATH].completedAttempts).toBe(0);
  });
});
