import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: {
      serverTimestamp: () => 'SERVER_TS',
      delete: () => 'DELETE_FIELD',
    },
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
vi.mock('./classlinkShared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./classlinkShared')>()),
  ALLOWED_ORIGINS: [],
}));

import {
  PAPER_SETTINGS_PATH,
  handleImportPaperResponses,
  handlePublishPaperResults,
  parseImportPaperResponsesInput,
  type ImportPaperCaller,
} from './importPaperResponses';

type Doc = Record<string, unknown>;
type Db = Parameters<typeof handleImportPaperResponses>[0];

const isMap = (v: unknown): v is Doc =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const hasDelete = (v: Doc): boolean =>
  Object.values(v).some(
    (x) => x === 'DELETE_FIELD' || (isMap(x) && hasDelete(x))
  );

function mergeDoc(base: Doc | undefined, patch: Doc): Doc {
  const out: Doc = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === 'DELETE_FIELD') delete out[k];
    else
      out[k] =
        isMap(v) && isMap(out[k]) && hasDelete(v) ? mergeDoc(out[k], v) : v;
  }
  return out;
}

function makeDb(docs: Record<string, Doc>) {
  const committed: string[][] = [];
  const apply = (
    staged: Array<{ path: string; data: Doc; merge: boolean; create?: boolean }>
  ) => {
    for (const s of staged) {
      if (s.create && docs[s.path] !== undefined)
        throw new Error(`already exists: ${s.path}`);
    }
    for (const s of staged) {
      docs[s.path] = s.merge ? mergeDoc(docs[s.path], s.data) : s.data;
    }
    committed.push(staged.map((s) => s.path));
  };
  const refFor = (path: string) => ({
    path,
    get: () =>
      Promise.resolve({
        exists: docs[path] !== undefined,
        data: () => docs[path],
        get: (field: string) => docs[path]?.[field],
        createTime: { toMillis: () => Object.keys(docs).indexOf(path) },
      }),
    set: (data: Doc, opts?: { merge?: boolean }) => {
      apply([{ path, data, merge: opts?.merge === true }]);
      return Promise.resolve();
    },
  });
  const collectionRef = (path: string) => ({
    doc: (id: string) => docRef(`${path}/${id}`),
    select: () => ({
      get: () =>
        Promise.resolve({
          docs: Object.keys(docs)
            .filter(
              (p) =>
                p.startsWith(`${path}/`) &&
                !p.slice(path.length + 1).includes('/')
            )
            .map((p) => ({ id: p.slice(path.length + 1), ref: docRef(p) })),
        }),
    }),
    where: (field: string, op: string, value: unknown) => {
      const matches = () =>
        Object.entries(docs).filter(
          ([p, d]) =>
            p.startsWith(`${path}/`) &&
            !p.slice(path.length + 1).includes('/') &&
            (op === '=='
              ? d[field] === value
              : op === 'in'
                ? (value as unknown[]).includes(d[field])
                : typeof d[field] === 'string' && d[field] > '')
        );
      const query = {
        select: () => query,
        limit: () => query,
        startAfter: () => query,
        get: () =>
          Promise.resolve({
            docs: matches().map(([p, d]) => ({
              id: p.slice(path.length + 1),
              data: () => d,
              exists: true,
              get: (f: string) => d[f],
              createTime: { toMillis: () => Object.keys(docs).indexOf(p) },
            })),
          }),
        count: () => ({
          get: () =>
            Promise.resolve({ data: () => ({ count: matches().length }) }),
        }),
      };
      return query;
    },
  });
  const docRef = (
    path: string
  ): ReturnType<typeof refFor> & {
    collection: (sub: string) => ReturnType<typeof collectionRef>;
  } => ({
    ...refFor(path),
    collection: (sub: string) => collectionRef(`${path}/${sub}`),
  });
  const db = {
    doc: (path: string) => refFor(path),
    collection: (c: string) => collectionRef(c),
    getAll: (...refs: Array<{ get: () => Promise<unknown> }>) =>
      Promise.all(refs.map((r) => r.get())),
    batch: () => {
      const staged: Array<{ path: string; data: Doc; merge: boolean }> = [];
      return {
        set: (ref: { path: string }, data: Doc, opts?: { merge?: boolean }) => {
          staged.push({ path: ref.path, data, merge: opts?.merge === true });
        },
        commit: () => {
          apply(staged);
          return Promise.resolve();
        },
      };
    },
    runTransaction: async (
      fn: (tx: unknown) => Promise<unknown>
    ): Promise<unknown> => {
      const staged: Array<{
        path: string;
        data: Doc;
        merge: boolean;
        create?: boolean;
      }> = [];
      type Ref = ReturnType<typeof refFor>;
      const tx = {
        get: (ref: Ref) => ref.get(),
        getAll: (...refs: Ref[]) => Promise.all(refs.map((r) => r.get())),
        set: (ref: Ref, data: Doc, opts?: { merge?: boolean }) => {
          staged.push({ path: ref.path, data, merge: opts?.merge === true });
        },
        create: (ref: Ref, data: Doc) => {
          staged.push({ path: ref.path, data, merge: false, create: true });
        },
      };
      const result = await fn(tx);
      if (staged.length > 0) apply(staged);
      return result;
    },
  } as unknown as Db;
  return { db, docs, committed };
}

const NOW = Date.UTC(2026, 8, 18, 15, 0, 0);
const UID = 'teacher-1';
const ASSIGNMENT = 'a1';
const BATCH = 'b1';
const teacher: ImportPaperCaller = {
  uid: UID,
  studentRole: false,
  anonymous: false,
};

const baseDocs = (): Record<string, Doc> => ({
  [PAPER_SETTINGS_PATH]: { enabled: true },
  [`users/${UID}/quiz_assignments/${ASSIGNMENT}`]: { quizId: 'quiz-1' },
  [`quiz_sessions/${ASSIGNMENT}`]: {
    teacherUid: UID,
    publicQuestions: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }],
  },
  [`users/${UID}/paper_batches/${BATCH}`]: {
    quizId: 'quiz-1',
    seats: {
      1: { rosterId: 'r1', studentId: 's1' },
      2: { rosterId: 'r1', studentId: 's2' },
    },
    spareSeats: [3],
    keySheetSeat: 4,
  },
  [`users/${UID}/rosters/r1`]: { name: 'Period 1' },
  [`users/${UID}/rosters/r2`]: { name: 'Period 2' },
  [`users/${UID}/rosters/r1/pin_index/period_1__0002`]: {
    pseudonym: 'pseudo-s2',
    classId: 'class-1',
  },
});

const sheet = (seat: number, over: Doc = {}) => ({
  seat,
  rosterId: 'r1',
  pin: String(seat).padStart(4, '0'),
  classPeriod: 'Period 1',
  answers: [
    { questionId: 'q1', answer: 'B' },
    { questionId: 'q2', answer: '', unresponded: 'passed' },
    { questionId: 'q3', answer: '', unresponded: 'paper-unclear' },
  ],
  ...over,
});

const call = (
  docs: Record<string, Doc>,
  sheets: unknown[],
  caller = teacher
) => {
  const { db, committed } = makeDb(docs);
  return handleImportPaperResponses(
    db,
    caller,
    { batchId: BATCH, assignmentId: ASSIGNMENT, sheets },
    NOW
  ).then((result) => ({ result, docs, committed }));
};

describe('handleImportPaperResponses', () => {
  it('ends a held one-student pause and keeps the held time in extraMs', async () => {
    const docs = baseDocs();
    docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`] = {
      studentUid: 'pin-period_1-01',
      paperBatchId: BATCH,
      supportRun: { extraMs: 1000, pausedAt: NOW - 5000 },
    };
    await call(docs, [sheet(1)]);
    expect(
      docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`].supportRun
    ).toEqual({ extraMs: 6000 });
  });

  it('clears added time left from the device attempt the paper replaces', async () => {
    const docs = baseDocs();
    docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`] = {
      studentUid: 'pin-period_1-01',
      status: 'in-progress',
      supportRun: { extraMs: 1000, pausedAt: NOW - 5000 },
    };
    await call(docs, [sheet(1, { replaceExisting: true })]);
    expect(
      docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`]
    ).not.toHaveProperty('supportRun');
  });

  it('clears the written-answers seat when a full import replaces the response', async () => {
    const docs = baseDocs();
    const path = `quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`;
    docs[path] = {
      studentUid: 'pin-period_1-01',
      status: 'joined',
      paperWrittenBatchId: 'written-batch',
      paperWrittenSeat: 7,
    };
    await call(docs, [sheet(1, { replaceExisting: true })]);
    expect(docs[path]).not.toHaveProperty('paperWrittenBatchId');
    expect(docs[path]).not.toHaveProperty('paperWrittenSeat');
    expect(docs[path]).toMatchObject({ paperBatchId: BATCH, paperSeat: 1 });
  });

  it('clears the written-answers seat when the same full batch is imported again', async () => {
    const docs = baseDocs();
    const path = `quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`;
    docs[path] = {
      studentUid: 'pin-period_1-01',
      status: 'completed',
      paperBatchId: BATCH,
      paperSeat: 1,
      paperWrittenBatchId: 'written-batch',
      paperWrittenSeat: 7,
    };
    await call(docs, [sheet(1)]);
    expect(docs[path]).not.toHaveProperty('paperWrittenBatchId');
    expect(docs[path]).not.toHaveProperty('paperWrittenSeat');
    expect(docs[path]).toMatchObject({ paperBatchId: BATCH, paperSeat: 1 });
  });

  it('keys an unindexed student by pin and period, as an anonymous joiner would be', async () => {
    const { result, docs } = await call(baseDocs(), [sheet(1)]);
    expect(result).toEqual({ written: [1], collisions: [] });
    const doc = docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`];
    expect(doc).toMatchObject({
      studentUid: 'pin-period_1-01',
      pin: '0001',
      classPeriod: 'Period 1',
      status: 'completed',
      score: null,
      submittedAt: NOW,
      completedAttempts: 1,
      paperBatchId: BATCH,
      paperSeat: 1,
      lastWriteAt: 'SERVER_TS',
    });
    expect(doc.classId).toBeUndefined();
    expect(docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`]).toEqual({
      quizId: 'quiz-1',
      hasPaperResponses: true,
    });
    expect(doc.answers).toEqual([
      { questionId: 'q1', answer: 'B', answeredAt: NOW, status: 'submitted' },
      {
        questionId: 'q2',
        answer: '',
        answeredAt: NOW,
        status: 'submitted',
        unresponded: 'passed',
      },
      {
        questionId: 'q3',
        answer: '',
        answeredAt: NOW,
        status: 'submitted',
        unresponded: 'paper-unclear',
      },
    ]);
  });

  it('writes a grade doc beside each imported response, with the score cleared', async () => {
    const docs = baseDocs();
    docs[`quiz_sessions/${ASSIGNMENT}/grades/pin-period_1-01`] = {
      score: 90,
      attempt: 1,
      updatedAt: 1,
    };
    await call(docs, [sheet(1)]);
    expect(docs[`quiz_sessions/${ASSIGNMENT}/grades/pin-period_1-01`]).toEqual({
      attempt: 1,
      updatedAt: NOW,
    });
  });

  it('drops the new-scan marker so a re-import is not scored early', async () => {
    const docs = baseDocs();
    docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`] = {
      studentUid: 'pin-period_1-01',
      paperBatchId: BATCH,
      score: null,
      scoreClearedBy: 'newScan',
    };
    await call(docs, [sheet(1)]);
    expect(
      docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`]
    ).not.toHaveProperty('scoreClearedBy');
  });

  it('keys an indexed student by the SSO pseudonym so the result reaches My Assignments', async () => {
    const { docs } = await call(baseDocs(), [sheet(2)]);
    const doc = docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`];
    expect(doc).toMatchObject({
      studentUid: 'pseudo-s2',
      classId: 'class-1',
      pin: '0002',
    });
    expect(
      docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-02`]
    ).toBeUndefined();
  });

  it("saves a student's assigned question subset as served, so the scan scores out of those questions", async () => {
    const docs = baseDocs();
    docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`] = {
      quizId: 'quiz-1',
      overridesByStudentUid: {
        'pseudo-s2': { questionIds: ['q1', 'q3', 'deleted-q'] },
      },
    };
    await call(docs, [sheet(1), sheet(2)]);
    expect(
      docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`].servedQuestionIds
    ).toEqual(['q1', 'q3']);
    expect(
      docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`]
    ).not.toHaveProperty('servedQuestionIds');
  });

  it('replaces its own earlier import but reports a device response as a collision', async () => {
    const docs = baseDocs();
    docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-0001`] = {
      studentUid: 'pin-period_1-0001',
      paperBatchId: BATCH,
      submittedAt: 1,
      answers: [],
    };
    docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`] = {
      studentUid: 'pseudo-s2',
      submittedAt: 12345,
      answers: [{ questionId: 'q1', answer: 'A' }],
    };
    const { result } = await call(docs, [sheet(1), sheet(2)]);
    expect(result.written).toEqual([1]);
    expect(result.collisions).toEqual([
      {
        seat: 2,
        responseKey: 'pseudo-s2',
        fromOtherBatch: false,
        existingSubmittedAt: 12345,
      },
    ]);
    expect(
      docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`].answers
    ).toEqual([{ questionId: 'q1', answer: 'A' }]);
    expect(
      docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-0001`]
        .submittedAt
    ).toBe(NOW);
  });

  it('sets revived picks aside as passed again when a rescan clears the pick', async () => {
    const docs = baseDocs();
    const key = `quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-0001`;
    docs[key] = {
      studentUid: 'pin-period_1-0001',
      paperBatchId: BATCH,
      status: 'completed',
      completedAttempts: 1,
      countedChoices: {
        attempt: 1,
        bySection: { s1: ['q1'] },
        revived: ['q1'],
      },
      answers: [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'B' },
      ],
    };
    await call(docs, [
      sheet(1, { answers: [{ questionId: 'q3', answer: 'C' }] }),
    ]);
    const byId = new Map(
      (docs[key].answers as Doc[]).map((a) => [a.questionId as string, a])
    );
    expect(byId.get('q1')?.unresponded).toBe('passed');
    expect(byId.get('q2')?.unresponded).toBeUndefined();
    expect(docs[key].countedChoices).toBeUndefined();
  });

  it('flags a response from another paper batch as such', async () => {
    const docs = baseDocs();
    docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-0001`] = {
      paperBatchId: 'older-batch',
      submittedAt: 5,
    };
    const { result } = await call(docs, [sheet(1)]);
    expect(result.collisions[0]).toMatchObject({
      seat: 1,
      fromOtherBatch: true,
    });
  });

  it('overwrites a collision only when the teacher resolved it', async () => {
    const docs = baseDocs();
    docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`] = {
      submittedAt: 12345,
    };
    const { result } = await call(docs, [sheet(2, { replaceExisting: true })]);
    expect(result).toEqual({ written: [2], collisions: [] });
    expect(
      docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`].paperBatchId
    ).toBe(BATCH);
  });

  it('lets a spare be assigned to any roster the teacher owns, and no other', async () => {
    const ok = await call(baseDocs(), [
      sheet(3, { rosterId: 'r2', pin: '0009', classPeriod: 'Period 2' }),
    ]);
    expect(ok.result.written).toEqual([3]);
    expect(
      ok.docs[`quiz_sessions/${ASSIGNMENT}/responses/pin-period_2-09`]
    ).toBeDefined();
    await expect(
      call(baseDocs(), [sheet(3, { rosterId: 'someone-elses' })])
    ).rejects.toMatchObject({ code: 'invalid-argument', message: /Roster/ });
  });

  it("rejects any version's answer key", async () => {
    const docs = baseDocs();
    docs[`users/${UID}/paper_batches/${BATCH}`] = {
      ...docs[`users/${UID}/paper_batches/${BATCH}`],
      keySheetSeats: [4, 5],
    };
    await expect(call(docs, [sheet(5)])).rejects.toMatchObject({
      message: /answer key/,
    });
  });

  it('rejects a student seat sent under a different roster', async () => {
    await expect(
      call(baseDocs(), [sheet(1, { rosterId: 'r2' })])
    ).rejects.toMatchObject({
      code: 'invalid-argument',
      message: /different roster/,
    });
  });

  it('rejects the key sheet, an unprinted seat, and an unknown question', async () => {
    await expect(call(baseDocs(), [sheet(4)])).rejects.toMatchObject({
      message: /answer key/,
    });
    await expect(call(baseDocs(), [sheet(9)])).rejects.toMatchObject({
      message: /not printed/,
    });
    await expect(
      call(baseDocs(), [
        sheet(1, { answers: [{ questionId: 'nope', answer: 'A' }] }),
      ])
    ).rejects.toMatchObject({ message: /not in this session/ });
  });

  it('refuses when the feature is off, whoever calls', async () => {
    const docs = baseDocs();
    docs[PAPER_SETTINGS_PATH] = { enabled: false };
    await expect(call(docs, [sheet(1)])).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    delete docs[PAPER_SETTINGS_PATH];
    await expect(call(docs, [sheet(1)])).rejects.toMatchObject({
      code: 'failed-precondition',
    });
  });

  it('refuses students, anonymous callers and the signed-out', async () => {
    await expect(
      call(baseDocs(), [sheet(1)], { ...teacher, studentRole: true })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      call(baseDocs(), [sheet(1)], { ...teacher, anonymous: true })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleImportPaperResponses(makeDb(baseDocs()).db, null, {}, NOW)
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('refuses a session the caller does not own and a batch for another quiz', async () => {
    const stolen = baseDocs();
    stolen[`quiz_sessions/${ASSIGNMENT}`] = {
      ...stolen[`quiz_sessions/${ASSIGNMENT}`],
      teacherUid: 'other',
    };
    await expect(call(stolen, [sheet(1)])).rejects.toMatchObject({
      code: 'permission-denied',
    });
    const wrongQuiz = baseDocs();
    wrongQuiz[`users/${UID}/paper_batches/${BATCH}`] = {
      ...wrongQuiz[`users/${UID}/paper_batches/${BATCH}`],
      quizId: 'quiz-2',
    };
    await expect(call(wrongQuiz, [sheet(1)])).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    const missing = baseDocs();
    delete missing[`users/${UID}/paper_batches/${BATCH}`];
    await expect(call(missing, [sheet(1)])).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it('refuses two seats that resolve to the same student instead of overwriting one', async () => {
    const { db, docs, committed } = makeDb(baseDocs());
    await expect(
      handleImportPaperResponses(
        db,
        teacher,
        {
          batchId: BATCH,
          assignmentId: ASSIGNMENT,
          sheets: [sheet(1), sheet(3, { pin: '0001' })],
        },
        NOW
      )
    ).rejects.toMatchObject({
      code: 'invalid-argument',
      message: /Seats 1 and 3 resolve to the same student/,
    });
    expect(committed).toEqual([]);
    expect(Object.keys(docs).some((k) => k.includes('/responses/'))).toBe(
      false
    );
  });

  it('never writes a partial stack when validation fails', async () => {
    const { db, docs, committed } = makeDb(baseDocs());
    await expect(
      handleImportPaperResponses(
        db,
        teacher,
        {
          batchId: BATCH,
          assignmentId: ASSIGNMENT,
          sheets: [sheet(1), sheet(9)],
        },
        NOW
      )
    ).rejects.toBeDefined();
    expect(committed).toEqual([]);
    expect(Object.keys(docs).some((k) => k.includes('/responses/'))).toBe(
      false
    );
  });
});

describe('parseImportPaperResponsesInput', () => {
  it('rejects malformed payloads before any read', () => {
    expect(() => parseImportPaperResponsesInput({})).toThrow(/sheets/);
    expect(() =>
      parseImportPaperResponsesInput({
        batchId: 'b',
        assignmentId: 'a',
        sheets: [sheet(1), sheet(1)],
      })
    ).toThrow(/twice/);
    expect(() =>
      parseImportPaperResponsesInput({
        batchId: 'b',
        assignmentId: 'a',
        sheets: [
          sheet(1, {
            answers: [
              { questionId: 'q1', answer: 'A', unresponded: 'expired' },
            ],
          }),
        ],
      })
    ).toThrow(/unresponded/);
    expect(() =>
      parseImportPaperResponsesInput({
        batchId: 'b',
        assignmentId: 'a',
        sheets: [
          sheet(1, {
            answers: [
              { questionId: 'q1', answer: 'A' },
              { questionId: 'q1', answer: 'B' },
            ],
          }),
        ],
      })
    ).toThrow(/repeats/);
    expect(() =>
      parseImportPaperResponsesInput({
        batchId: 'b',
        assignmentId: 'a',
        sheets: [sheet(1, { pin: '  ' })],
      })
    ).toThrow(/pin/);
    expect(() =>
      parseImportPaperResponsesInput({
        batchId: 'b/c',
        assignmentId: 'a',
        sheets: [sheet(1)],
      })
    ).toThrow(/batchId/);
  });
});

describe('handlePublishPaperResults', () => {
  const publish = (docs: Record<string, Doc>, caller = teacher) => {
    const { db } = makeDb(docs);
    return handlePublishPaperResults(
      db,
      caller,
      { assignmentId: ASSIGNMENT },
      NOW
    ).then((result) => ({ result, docs }));
  };
  const withResponses = (): Record<string, Doc> => ({
    ...baseDocs(),
    [`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`]: {
      studentUid: 'pseudo-s2',
      classId: 'class-1',
      paperBatchId: BATCH,
    },
    [`quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-0001`]: {
      studentUid: 'pin-period_1-0001',
      paperBatchId: BATCH,
    },
    [`quiz_sessions/${ASSIGNMENT}/responses/device-kid`]: {
      studentUid: 'device-kid',
      classId: 'class-1',
    },
    [`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s3`]: {
      studentUid: 'pseudo-s3',
      paperBatchId: BATCH,
    },
  });

  it('writes a pointer for every pseudonym-keyed paper response and counts the rest', async () => {
    const { result, docs } = await publish(withResponses());
    expect(result).toEqual({ pointersWritten: 1, unlinked: 1, unplaced: 1 });
    expect(docs[`student_assignments/pseudo-s2/items/${ASSIGNMENT}`]).toEqual({
      kind: 'quiz',
      sessionId: ASSIGNMENT,
      teacherUid: UID,
      classId: 'class-1',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(
      docs[`student_assignments/device-kid/items/${ASSIGNMENT}`]
    ).toBeUndefined();
    expect(
      docs[`student_assignments/pin-period_1-0001/items/${ASSIGNMENT}`]
    ).toBeUndefined();
    expect(
      docs[`student_assignments/pseudo-s3/items/${ASSIGNMENT}`]
    ).toBeUndefined();
  });

  it('ends a paused paper-only administration so pointers lead to the review, and leaves a class session alone', async () => {
    const paperOnly = withResponses();
    paperOnly[`quiz_sessions/${ASSIGNMENT}`] = {
      ...paperOnly[`quiz_sessions/${ASSIGNMENT}`],
      status: 'paused',
      revealedAnswers: { q1: 'A' },
    };
    paperOnly[`users/${UID}/quiz_assignments/${ASSIGNMENT}`] = {
      quizId: 'quiz-1',
      status: 'paused',
    };
    const ended = await publish(paperOnly);
    expect(ended.docs[`quiz_sessions/${ASSIGNMENT}`]).toMatchObject({
      status: 'ended',
      endedAt: NOW,
      teacherUid: UID,
    });
    expect(ended.docs[`quiz_sessions/${ASSIGNMENT}`]).not.toHaveProperty(
      'revealedAnswers'
    );
    expect(
      ended.docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`]
    ).toMatchObject({ status: 'inactive', updatedAt: NOW, closedAt: NOW });

    const mixed = withResponses();
    mixed[`quiz_sessions/${ASSIGNMENT}`] = {
      ...mixed[`quiz_sessions/${ASSIGNMENT}`],
      status: 'paused',
      classIds: ['class-1'],
    };
    const kept = await publish(mixed);
    expect(kept.docs[`quiz_sessions/${ASSIGNMENT}`].status).toBe('paused');
  });

  it("keeps an existing pointer's createdAt and any stored override", async () => {
    const docs = withResponses();
    docs[`student_assignments/pseudo-s2/items/${ASSIGNMENT}`] = {
      kind: 'quiz',
      sessionId: ASSIGNMENT,
      teacherUid: UID,
      classId: 'class-1',
      createdAt: 7,
      updatedAt: 7,
      override: { timeMultiplier: 2 },
    };
    await publish(docs);
    expect(docs[`student_assignments/pseudo-s2/items/${ASSIGNMENT}`]).toEqual(
      expect.objectContaining({
        createdAt: 7,
        updatedAt: NOW,
        override: { timeMultiplier: 2 },
      })
    );
  });

  it('writes no pointer for a uid or class the caller pin_index does not record', async () => {
    const docs = withResponses();
    docs[`quiz_sessions/${ASSIGNMENT}/responses/forged`] = {
      studentUid: 'someone-else',
      classId: 'class-1',
      paperBatchId: BATCH,
    };
    docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`] = {
      ...docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`],
      classId: 'other-teachers-class',
    };
    const { result } = await publish(docs);
    expect(result).toEqual({
      pointersWritten: 0,
      unlinked: 1,
      unplaced: 3,
      noPinRecord: [
        {
          studentUid: 'someone-else',
          classId: 'class-1',
          pin: '',
          classPeriod: '',
        },
      ],
    });
    expect(
      docs[`student_assignments/someone-else/items/${ASSIGNMENT}`]
    ).toBeUndefined();
    expect(
      docs[`student_assignments/pseudo-s2/items/${ASSIGNMENT}`]
    ).toBeUndefined();
  });

  it('names a paper student whose pin_index entry is gone', async () => {
    const docs = withResponses();
    docs[`quiz_sessions/${ASSIGNMENT}/responses/gone`] = {
      studentUid: 'gone',
      classId: 'class-1',
      paperBatchId: BATCH,
      pin: '0042',
      classPeriod: 'Period 1',
    };
    const { result } = await publish(docs);
    expect(result).toEqual({
      pointersWritten: 1,
      unlinked: 1,
      unplaced: 2,
      noPinRecord: [
        {
          studentUid: 'gone',
          classId: 'class-1',
          pin: '0042',
          classPeriod: 'Period 1',
        },
      ],
    });
  });

  it("leaves another teacher's or another kind's pointer at this id untouched", async () => {
    for (const prior of [
      {
        kind: 'quiz',
        teacherUid: 'victim',
        classId: 'class-9',
        sessionId: ASSIGNMENT,
      },
      { kind: 'flashcards', teacherUid: UID, classId: 'class-1' },
    ]) {
      const docs = withResponses();
      const path = `student_assignments/pseudo-s2/items/${ASSIGNMENT}`;
      docs[path] = { ...prior, createdAt: 7, updatedAt: 7 };
      const { result } = await publish(docs);
      expect(result).toEqual({
        pointersWritten: 0,
        unlinked: 1,
        unplaced: 1,
        foreign: 1,
      });
      expect(docs[path]).toEqual({ ...prior, createdAt: 7, updatedAt: 7 });
    }
  });

  it("refuses an id a colleague's earlier session of another kind already holds", async () => {
    for (const collection of [
      'flashcard_sessions',
      'writing_assignment_sessions',
      'video_activity_sessions',
      'guided_learning_sessions',
      'mini_app_sessions',
    ]) {
      const docs: Record<string, Doc> = {
        [`${collection}/${ASSIGNMENT}`]: { teacherUid: 'victim' },
        ...withResponses(),
      };
      await expect(publish(docs)).rejects.toMatchObject({
        code: 'permission-denied',
      });
      expect(
        docs[`student_assignments/pseudo-s2/items/${ASSIGNMENT}`]
      ).toBeUndefined();
    }
  });

  it("refuses an id a colleague's earlier mini-app session carries as its key", async () => {
    const docs: Record<string, Doc> = {
      'mini_app_sessions/other-session': {
        teacherUid: 'victim',
        assignmentId: ASSIGNMENT,
      },
      ...withResponses(),
    };
    await expect(publish(docs)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(
      docs[`student_assignments/pseudo-s2/items/${ASSIGNMENT}`]
    ).toBeUndefined();
  });

  it('refuses when another teacher already holds the key claim', async () => {
    const docs = withResponses();
    docs[`assignment_key_claims/${ASSIGNMENT}`] = { teacherUid: 'victim' };
    await expect(publish(docs)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(
      docs[`student_assignments/pseudo-s2/items/${ASSIGNMENT}`]
    ).toBeUndefined();
  });

  it("publishes when the caller's own claim is already recorded", async () => {
    const docs = withResponses();
    docs[`assignment_key_claims/${ASSIGNMENT}`] = {
      teacherUid: UID,
      claimedAt: 1,
    };
    const { result } = await publish(docs);
    expect(result.pointersWritten).toBe(1);
    expect(docs[`assignment_key_claims/${ASSIGNMENT}`]).toEqual({
      teacherUid: UID,
      claimedAt: 1,
    });
  });

  it("is not blocked by a colleague's later session with the same id", async () => {
    const docs: Record<string, Doc> = {
      ...withResponses(),
      [`flashcard_sessions/${ASSIGNMENT}`]: { teacherUid: 'victim' },
    };
    const { result } = await publish(docs);
    expect(result.pointersWritten).toBe(1);
  });

  it('records the key claim for the caller on an ordinary publish', async () => {
    const { result, docs } = await publish(withResponses());
    expect(result.pointersWritten).toBe(1);
    expect(docs[`assignment_key_claims/${ASSIGNMENT}`]).toMatchObject({
      teacherUid: UID,
    });
  });

  it('is a no-op for an administration with no paper responses', async () => {
    const { result } = await publish(baseDocs());
    expect(result).toEqual({ pointersWritten: 0, unlinked: 0, unplaced: 0 });
  });

  it('refuses the flag off, non-owners, students and the signed-out', async () => {
    const off = withResponses();
    off[PAPER_SETTINGS_PATH] = { enabled: false };
    await expect(publish(off)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    const stolen = withResponses();
    stolen[`quiz_sessions/${ASSIGNMENT}`] = {
      ...stolen[`quiz_sessions/${ASSIGNMENT}`],
      teacherUid: 'other',
    };
    await expect(publish(stolen)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      publish(withResponses(), { ...teacher, studentRole: true })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handlePublishPaperResults(makeDb(withResponses()).db, null, {}, NOW)
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    await expect(
      handlePublishPaperResults(makeDb(withResponses()).db, teacher, {}, NOW)
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('handleImportPaperResponses, handwritten answers (layoutVersion 2)', () => {
  const SCAN = 'scan-1';
  const RESP = `quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`;
  const JOBS = `users/${UID}/paper_transcription_jobs`;
  const v2Docs = (): Record<string, Doc> => {
    const docs = baseDocs();
    docs[`quiz_sessions/${ASSIGNMENT}`] = {
      teacherUid: UID,
      publicQuestions: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }, { id: 'q4' }],
    };
    docs[`users/${UID}/paper_batches/${BATCH}`] = {
      ...docs[`users/${UID}/paper_batches/${BATCH}`],
      layoutVersion: 2,
      pagesPerSheet: 2,
      pageMaps: [
        {
          page: 1,
          grid: 2,
          items: [
            { kind: 'mc', questionId: 'q1', sheetRow: 0, label: '1' },
            { kind: 'written', questionId: 'q2', label: '2' },
          ],
        },
        {
          page: 2,
          grid: 2,
          items: [
            { kind: 'mc', questionId: 'q3', sheetRow: 1, label: '3' },
            { kind: 'written', questionId: 'q4', label: '4' },
          ],
        },
      ],
    };
    return docs;
  };
  const v2Sheet = (seat: number, over: Doc = {}) => ({
    seat,
    rosterId: 'r1',
    pin: String(seat).padStart(4, '0'),
    classPeriod: 'Period 1',
    answers: [
      { questionId: 'q1', answer: 'B' },
      { questionId: 'q3', answer: 'C' },
    ],
    written: [
      { questionId: 'q2', page: 1, state: 'ink', storagePath: 'ignored' },
      { questionId: 'q4', page: 2, state: 'blank', storagePath: 'ignored' },
    ],
    ...over,
  });
  const callV2 = (
    docs: Record<string, Doc>,
    sheets: unknown[],
    extra: Doc = {},
    caller: ImportPaperCaller = teacher
  ) => {
    const { db, committed } = makeDb(docs);
    return handleImportPaperResponses(
      db,
      caller,
      {
        batchId: BATCH,
        assignmentId: ASSIGNMENT,
        layoutVersion: 2,
        scanId: SCAN,
        sheets,
        ...extra,
      },
      NOW
    ).then((result) => ({ result, docs, committed }));
  };
  const crop = (scan: string, seat: number, q: string) =>
    `paper_written_crops/${UID}/${scan}/${seat}/${q}.webp`;

  it('stores the crop size worked out from the printed box', async () => {
    const source = v2Docs();
    const batch = source[`users/${UID}/paper_batches/${BATCH}`];
    for (const map of batch.pageMaps as { items: Doc[] }[]) {
      for (const item of map.items) {
        if (item.kind === 'written' && item.questionId === 'q2')
          item.boxMm = { x: 10, y: 20, w: 180, h: 40 };
      }
    }
    const { docs } = await callV2(source, [v2Sheet(1)]);
    const q2 = (docs[RESP].answers as Doc[]).find((a) => a.questionId === 'q2');
    expect((q2?.artifacts as Doc[])[0]).toMatchObject({
      width: 1087,
      height: 260,
    });
  });

  it('writes written answers, private subdocs and one queued job per page', async () => {
    const { result, docs } = await callV2(v2Docs(), [v2Sheet(1)]);
    expect(result).toEqual({
      written: [1],
      collisions: [],
      keptWritten: [],
      jobsCreated: 2,
      pagesQueued: 1,
      pagesOverQuota: 0,
    });
    const answers = docs[RESP].answers as Doc[];
    expect(answers.map((a) => a.questionId)).toEqual(['q1', 'q3', 'q2', 'q4']);
    expect(answers[0]).toEqual({
      questionId: 'q1',
      answer: 'B',
      answeredAt: NOW,
      status: 'submitted',
    });
    expect(answers[2]).toEqual({
      questionId: 'q2',
      answer: '',
      answeredAt: NOW,
      status: 'submitted',
      paperScanId: SCAN,
      paperTranscript: 'pending',
      artifacts: [
        {
          id: `hw_${SCAN}_q2`,
          slot: 'primary',
          kind: 'handwriting',
          storagePath: crop(SCAN, 1, 'q2'),
          mimeType: 'image/webp',
          uploadState: 'uploaded',
        },
      ],
    });
    expect(answers[3]).toMatchObject({ paperTranscript: 'blank', answer: '' });
    expect(docs[`${RESP}/paperPrivate/q2`]).toEqual({
      scanId: SCAN,
      seat: 1,
      status: 'pending',
      attempts: 0,
      charged: false,
      updatedAt: NOW,
    });
    expect(docs[`${RESP}/paperPrivate/q4`]).toMatchObject({ status: 'blank' });
    expect(docs[`${JOBS}/${SCAN}_1_1_0`]).toEqual({
      sessionId: ASSIGNMENT,
      responseKey: 'pin-period_1-01',
      scanId: SCAN,
      page: 1,
      boxes: [{ questionId: 'q2', storagePath: crop(SCAN, 1, 'q2') }],
      status: 'queued',
      attempt: 0,
      charged: false,
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(docs[`${JOBS}/${SCAN}_1_2_0`]).toMatchObject({
      boxes: [{ questionId: 'q4', storagePath: crop(SCAN, 1, 'q4') }],
      status: 'queued',
    });
    expect(docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`]).toMatchObject({
      hasPaperResponses: true,
      hasPaperWritten: true,
    });
    expect(Object.keys(docs).some((k) => k.startsWith('ai_usage/'))).toBe(
      false
    );
  });

  it('tells the reader how many write-in lines a fill-in-the-blank box has, from the page map only', async () => {
    const docs = v2Docs();
    const batch = docs[`users/${UID}/paper_batches/${BATCH}`];
    const maps = batch.pageMaps as { items: Doc[] }[];
    maps[0].items[1] = { ...maps[0].items[1], blanks: 3 };
    const sheet = v2Sheet(1, {
      written: [
        {
          questionId: 'q2',
          page: 1,
          state: 'ink',
          storagePath: 'x',
          blanks: 9,
        },
        {
          questionId: 'q4',
          page: 2,
          state: 'ink',
          storagePath: 'x',
          blanks: 2,
        },
      ],
    });
    await callV2(docs, [sheet]);
    expect(docs[`${JOBS}/${SCAN}_1_1_0`]).toMatchObject({
      boxes: [
        { questionId: 'q2', storagePath: crop(SCAN, 1, 'q2'), blanks: 3 },
      ],
    });
    expect(docs[`${JOBS}/${SCAN}_1_2_0`]).toMatchObject({
      boxes: [{ questionId: 'q4', storagePath: crop(SCAN, 1, 'q4') }],
    });
    expect(
      (docs[`${JOBS}/${SCAN}_1_2_0`].boxes as Doc[])[0].blanks
    ).toBeUndefined();
  });

  it('files a custom image box as graded from the scan: no transcription, no quota', async () => {
    const docs = v2Docs();
    const batch = docs[`users/${UID}/paper_batches/${BATCH}`];
    const maps = batch.pageMaps as Doc[];
    (maps[0].items as Doc[])[1] = {
      kind: 'written',
      questionId: 'q2',
      label: '2',
      style: 'image',
    };
    const { result } = await callV2(docs, [v2Sheet(1)]);
    expect(result).toMatchObject({ jobsCreated: 2, pagesQueued: 0 });
    const q2 = (docs[RESP].answers as Doc[]).find((a) => a.questionId === 'q2');
    expect(q2).toMatchObject({ paperTranscript: 'image', answer: '' });
    expect(docs[`${RESP}/paperPrivate/q2`]).toEqual({
      scanId: SCAN,
      seat: 1,
      status: 'image',
      noTranscript: true,
      attempts: 0,
      charged: false,
      updatedAt: NOW,
    });
    expect(docs[`${JOBS}/${SCAN}_1_1_0`]).toMatchObject({
      boxes: [{ questionId: 'q2', storagePath: crop(SCAN, 1, 'q2') }],
    });
  });

  it('never takes the image-box flag from the payload', async () => {
    const sheet1 = v2Sheet(1, {
      written: [
        { questionId: 'q2', page: 1, state: 'ink', noTranscript: true },
      ],
    });
    const docs = v2Docs();
    await callV2(docs, [sheet1]);
    expect(docs[`${RESP}/paperPrivate/q2`]).toMatchObject({
      status: 'pending',
    });
  });

  it('keeps the client crop type only from the allowlist', async () => {
    const png = v2Sheet(1, {
      written: [
        { questionId: 'q2', page: 1, state: 'ink', mimeType: 'image/png' },
      ],
    });
    const { docs } = await callV2(v2Docs(), [png]);
    const q2 = (docs[RESP].answers as Doc[]).find((a) => a.questionId === 'q2');
    expect((q2?.artifacts as Doc[])[0].mimeType).toBe('image/png');
    const bad = v2Sheet(1, {
      written: [
        { questionId: 'q2', page: 1, state: 'ink', mimeType: 'text/html' },
      ],
    });
    await expect(callV2(v2Docs(), [bad])).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });

  it('rejects an old client importing a v2 batch before writing anything', async () => {
    const { db, docs, committed } = makeDb(v2Docs());
    await expect(
      handleImportPaperResponses(
        db,
        teacher,
        { batchId: BATCH, assignmentId: ASSIGNMENT, sheets: [sheet(1)] },
        NOW
      )
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      message: 'Refresh Spartboard to import this batch.',
    });
    expect(committed).toEqual([]);
    expect(docs[RESP]).toBeUndefined();
  });

  it('rejects a v2 payload for a batch printed without page maps', async () => {
    await expect(callV2(baseDocs(), [sheet(1)])).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });

  it('checks written boxes and bubble rows against the page map', async () => {
    await expect(
      callV2(v2Docs(), [
        v2Sheet(1, {
          written: [{ questionId: 'q2', page: 2, state: 'ink' }],
        }),
      ])
    ).rejects.toMatchObject({ message: /not a box on that page/ });
    await expect(
      callV2(v2Docs(), [
        v2Sheet(1, {
          answers: [{ questionId: 'q2', answer: 'A' }],
          written: [],
        }),
      ])
    ).rejects.toMatchObject({ message: /not a bubble row/ });
    await expect(
      callV2(v2Docs(), [
        v2Sheet(1, {
          written: [{ questionId: 'q1', page: 1, state: 'ink' }],
        }),
      ])
    ).rejects.toMatchObject({ message: /repeats a question/ });
  });

  it('accepts a multi-page answer under any page it printed on', async () => {
    const docs = v2Docs();
    const batch = docs[`users/${UID}/paper_batches/${BATCH}`];
    batch.pagesPerSheet = 3;
    batch.pageMaps = [
      ...(batch.pageMaps as Doc[]),
      {
        page: 3,
        grid: 2,
        items: [
          { kind: 'written', questionId: 'q4', label: '4', continued: true },
        ],
      },
    ];
    const sheet3 = v2Sheet(1, {
      written: [
        { questionId: 'q2', page: 1, state: 'ink' },
        { questionId: 'q4', page: 3, state: 'ink' },
      ],
    });
    const { docs: after } = await callV2(docs, [sheet3]);
    const q4 = (after[RESP].answers as Doc[]).find(
      (a) => a.questionId === 'q4'
    );
    expect(q4).toBeDefined();
  });

  const versionDocs = (): Record<string, Doc> => {
    const docs = v2Docs();
    docs[`quiz_sessions/${ASSIGNMENT}`] = {
      teacherUid: UID,
      publicQuestions: ['q1', 'q2', 'q3', 'q4', 'q5'].map((id) => ({ id })),
    };
    docs[`users/${UID}/paper_batches/${BATCH}`] = {
      ...docs[`users/${UID}/paper_batches/${BATCH}`],
      versions: [
        {
          label: 'Version A',
          servedQuestionIds: ['q1', 'q2', 'q3', 'q4'],
          swaps: {},
        },
        {
          label: 'Version B',
          servedQuestionIds: ['q1', 'q5', 'q3', 'q4'],
          swaps: { q2: 'q5' },
        },
      ],
      seatVersions: { 1: 0, 2: 1, 3: 0 },
    };
    return docs;
  };

  it('checks each seat against the version it printed and saves that version as served', async () => {
    const seatB = v2Sheet(2, {
      written: [
        { questionId: 'q5', page: 1, state: 'ink' },
        { questionId: 'q4', page: 2, state: 'blank' },
      ],
    });
    const { docs } = await callV2(versionDocs(), [v2Sheet(1), seatB]);
    expect(docs[RESP].servedQuestionIds).toEqual(['q1', 'q2', 'q3', 'q4']);
    const b = docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`];
    expect(b.servedQuestionIds).toEqual(['q1', 'q5', 'q3', 'q4']);
    expect((b.answers as Doc[]).map((a) => a.questionId)).toEqual([
      'q1',
      'q3',
      'q5',
      'q4',
    ]);
    await expect(callV2(versionDocs(), [v2Sheet(2)])).rejects.toMatchObject({
      message: /not a box on that page/,
    });
  });

  it('refuses a version whose questions are no longer in the session', async () => {
    const docs = versionDocs();
    docs[`quiz_sessions/${ASSIGNMENT}`] = {
      teacherUid: UID,
      publicQuestions: ['q1', 'q2', 'q3', 'q4'].map((id) => ({ id })),
    };
    await expect(callV2(docs, [v2Sheet(1)])).resolves.toBeTruthy();
    await expect(
      callV2(docs, [
        v2Sheet(2, {
          written: [{ questionId: 'q4', page: 2, state: 'blank' }],
        }),
      ])
    ).rejects.toMatchObject({ message: /not in this session/ });
  });

  it('merges a rescan: MC replaced, graded and edited answers kept, doc fields kept', async () => {
    const first = await callV2(v2Docs(), [v2Sheet(1)]);
    const docs = first.docs;
    docs[RESP] = {
      ...docs[RESP],
      grading: { q2: { pointsAwarded: 2, gradedBy: UID, gradedAt: 1 } },
      resultsOverride: { level: 'score-only' },
      artifactArchive: { [`hw_${SCAN}_q2`]: { archiveStatus: 'archived' } },
    };
    docs[`${RESP}/paperPrivate/q4`] = {
      ...docs[`${RESP}/paperPrivate/q4`],
      editedAt: 5,
      editedBy: UID,
    };
    const rescan = v2Sheet(1, {
      answers: [
        { questionId: 'q1', answer: 'D' },
        { questionId: 'q3', answer: 'A' },
      ],
      written: [
        { questionId: 'q2', page: 1, state: 'ink' },
        { questionId: 'q4', page: 2, state: 'ink' },
      ],
    });
    const { db } = makeDb(docs);
    const result = await handleImportPaperResponses(
      db,
      teacher,
      {
        batchId: BATCH,
        assignmentId: ASSIGNMENT,
        layoutVersion: 2,
        scanId: 'scan-2',
        sheets: [rescan],
      },
      NOW + 1
    );
    expect(result).toMatchObject({
      keptWritten: [
        { seat: 1, questionId: 'q2' },
        { seat: 1, questionId: 'q4' },
      ],
      jobsCreated: 0,
      pagesQueued: 0,
    });
    const doc = docs[RESP];
    expect(doc.grading).toEqual({
      q2: { pointsAwarded: 2, gradedBy: UID, gradedAt: 1 },
    });
    expect(doc.resultsOverride).toEqual({ level: 'score-only' });
    expect(doc.artifactArchive).toBeDefined();
    expect(doc.joinedAt).toBe(NOW);
    const byId = new Map(
      (doc.answers as Doc[]).map((a) => [a.questionId as string, a])
    );
    expect(byId.get('q1')?.answer).toBe('D');
    expect(byId.get('q3')?.answer).toBe('A');
    expect(byId.get('q2')?.paperScanId).toBe(SCAN);
    expect(byId.get('q4')?.paperScanId).toBe(SCAN);
    expect(docs[`${RESP}/paperPrivate/q2`]).toMatchObject({
      scanId: SCAN,
      newerScan: { scanId: 'scan-2', page: 1, state: 'ink' },
    });
    expect(docs[`${RESP}/paperPrivate/q4`]).toMatchObject({
      scanId: SCAN,
      editedAt: 5,
      newerScan: { scanId: 'scan-2', page: 2, state: 'ink' },
    });
    expect(Object.keys(docs).some((k) => k.startsWith(`${JOBS}/scan-2_`))).toBe(
      false
    );
  });

  it('lands a retake rescan once the first attempt edit is cleared', async () => {
    const { docs } = await callV2(v2Docs(), [v2Sheet(1)]);
    const priv = { ...docs[`${RESP}/paperPrivate/q4`] };
    delete priv.editedAt;
    delete priv.editedBy;
    docs[`${RESP}/paperPrivate/q4`] = priv;
    const { db } = makeDb(docs);
    const result = await handleImportPaperResponses(
      db,
      teacher,
      {
        batchId: BATCH,
        assignmentId: ASSIGNMENT,
        layoutVersion: 2,
        scanId: 'scan-2',
        sheets: [
          v2Sheet(1, {
            written: [{ questionId: 'q4', page: 2, state: 'ink' }],
          }),
        ],
      },
      NOW + 1
    );
    expect(result.keptWritten ?? []).toEqual([]);
    const q4 = (docs[RESP].answers as Doc[]).find((a) => a.questionId === 'q4');
    expect(q4).toMatchObject({
      paperScanId: 'scan-2',
      paperTranscript: 'pending',
    });
  });

  it('replaces an ungraded, unedited written answer with the new scan', async () => {
    const { docs } = await callV2(v2Docs(), [v2Sheet(1)]);
    const { db } = makeDb(docs);
    await handleImportPaperResponses(
      db,
      teacher,
      {
        batchId: BATCH,
        assignmentId: ASSIGNMENT,
        layoutVersion: 2,
        scanId: 'scan-2',
        sheets: [v2Sheet(1)],
      },
      NOW
    );
    const q2 = (docs[RESP].answers as Doc[]).filter(
      (a) => a.questionId === 'q2'
    );
    expect(q2).toHaveLength(1);
    expect(q2[0].paperScanId).toBe('scan-2');
    expect(docs[`${RESP}/paperPrivate/q2`]).toMatchObject({
      scanId: 'scan-2',
      status: 'pending',
    });
    expect(docs[`${JOBS}/scan-2_1_1_0`]).toBeDefined();
  });

  it('is a no-op for written answers when the same scan is replayed', async () => {
    const { docs } = await callV2(v2Docs(), [v2Sheet(1)]);
    const { db } = makeDb(docs);
    const again = await handleImportPaperResponses(
      db,
      teacher,
      {
        batchId: BATCH,
        assignmentId: ASSIGNMENT,
        layoutVersion: 2,
        scanId: SCAN,
        sheets: [v2Sheet(1)],
      },
      NOW
    );
    expect(again).toMatchObject({ written: [1], jobsCreated: 0 });
    expect(
      (docs[RESP].answers as Doc[]).filter((a) => a.questionId === 'q2')
    ).toHaveLength(1);
  });

  it('keeps device grades and typed answers when the teacher replaces a device response', async () => {
    const docs = baseDocs();
    docs[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`] = {
      studentUid: 'pseudo-s2',
      submittedAt: 12345,
      joinedAt: 100,
      answers: [
        { questionId: 'q1', answer: 'A', answeredAt: 1 },
        { questionId: 'q9', answer: '<p>typed</p>', answeredAt: 1 },
      ],
      grading: { q9: { pointsAwarded: 3, gradedBy: UID, gradedAt: 2 } },
      unlocked: true,
      servedQuestionIds: ['q1'],
      resultsLockedOut: true,
      inputSignals: { '0': { q1: { pastes: 1 } } },
    };
    const { docs: after } = await call(docs, [
      sheet(2, {
        replaceExisting: true,
        answers: [{ questionId: 'q1', answer: 'C' }],
      }),
    ]);
    const doc = after[`quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`];
    expect(doc.grading).toEqual({
      q9: { pointsAwarded: 3, gradedBy: UID, gradedAt: 2 },
    });
    expect(doc.joinedAt).toBe(100);
    expect(doc.paperBatchId).toBe(BATCH);
    expect(doc).not.toHaveProperty('unlocked');
    expect(doc).not.toHaveProperty('servedQuestionIds');
    expect(doc).not.toHaveProperty('resultsLockedOut');
    expect(doc).not.toHaveProperty('inputSignals');
    expect(doc.answers).toEqual([
      { questionId: 'q9', answer: '<p>typed</p>', answeredAt: 1 },
      { questionId: 'q1', answer: 'C', answeredAt: NOW, status: 'submitted' },
    ]);
  });

  describe('score bubbles', () => {
    const ROW = { originMm: { x: 10, y: 100 }, tens: 0, ones: 5 };
    const outOfFour = (scanId: string, score: number) => ({
      scanId,
      score,
      max: 4,
      bubbled: { points: score, max: 4 },
    });
    const scoredDocs = (): Record<string, Doc> => {
      const docs = v2Docs();
      docs[`quiz_sessions/${ASSIGNMENT}`] = {
        teacherUid: UID,
        publicQuestions: [
          { id: 'q1' },
          { id: 'q2', points: 4 },
          { id: 'q3' },
          { id: 'q4' },
        ],
      };
      const batch = docs[`users/${UID}/paper_batches/${BATCH}`];
      const maps = batch.pageMaps as Array<{ items: Doc[] }>;
      maps[0].items[1] = { ...maps[0].items[1], score: ROW };
      docs[`users/${UID}/paper_batches/${BATCH}`] = {
        ...batch,
        scoreBubbles: true,
      };
      return docs;
    };
    const scored = (score: unknown, q4: Doc = {}) =>
      v2Sheet(1, {
        written: [
          { questionId: 'q2', page: 1, state: 'ink', score },
          { questionId: 'q4', page: 2, state: 'blank', ...q4 },
        ],
      });

    it('grades an ungraded answer with its bubbled score', async () => {
      const { result, docs } = await callV2(scoredDocs(), [scored(3.5)]);
      expect(result.keptScores).toBeUndefined();
      expect(docs[RESP].grading).toEqual({
        q2: {
          pointsAwarded: 3.5,
          pointsMax: 4,
          gradedBy: UID,
          gradedAt: NOW,
          paperScore: outOfFour(SCAN, 3.5),
        },
      });
      const q2 = (docs[RESP].answers as Doc[]).find(
        (a) => a.questionId === 'q2'
      );
      expect(q2).toMatchObject({
        paperScanId: SCAN,
        paperTranscript: 'pending',
      });
    });

    it('grades a 0 score and leaves an unmarked box ungraded', async () => {
      const { docs } = await callV2(scoredDocs(), [scored(0)]);
      expect(Object.keys(docs[RESP].grading as Doc)).toEqual(['q2']);
      expect((docs[RESP].grading as Doc).q2).toMatchObject({
        pointsAwarded: 0,
      });
      const none = await callV2(scoredDocs(), [scored(undefined)]);
      expect(none.docs[RESP].grading).toBeUndefined();
    });

    it('puts bubbled grades in the grade doc only where responses are shown', async () => {
      const GRADE = `quiz_sessions/${ASSIGNMENT}/grades/pin-period_1-01`;
      const hidden = await callV2(scoredDocs(), [scored(3.5)]);
      expect(hidden.docs[GRADE]).toEqual({ attempt: 1, updatedAt: NOW });
      const docs = scoredDocs();
      docs[`quiz_sessions/${ASSIGNMENT}`] = {
        ...docs[`quiz_sessions/${ASSIGNMENT}`],
        scoreVisibility: 'score-and-responses',
      };
      const shown = await callV2(docs, [scored(3.5)]);
      expect(shown.docs[GRADE]).toEqual({
        grading: shown.docs[RESP].grading,
        attempt: 1,
        updatedAt: NOW,
      });
    });

    it("keeps other questions' grades when it adds one", async () => {
      const docs = scoredDocs();
      const other = { pointsAwarded: 1, gradedBy: UID, gradedAt: 1 };
      docs[RESP] = {
        studentUid: 'pin-period_1-01',
        paperBatchId: BATCH,
        answers: [],
        grading: { q4: other },
      };
      await callV2(docs, [scored(2)]);
      expect(docs[RESP].grading).toMatchObject({
        q4: other,
        q2: { pointsAwarded: 2, paperScore: { scanId: SCAN, score: 2 } },
      });
    });

    it.each([
      ['negative', -1, 'unreadable score'],
      ['not a half point', 2.25, 'unreadable score'],
      ['not a number', '3', 'unreadable score'],
      ['over 99', 100, 'unreadable score'],
    ])('rejects a score %s before writing anything', async (_l, score, msg) => {
      const docs = scoredDocs();
      await expect(callV2(docs, [scored(score)])).rejects.toThrow(msg);
      expect(docs[RESP]).toBeUndefined();
    });

    it('imports a score over the question points as ungraded', async () => {
      const docs = scoredDocs();
      await callV2(docs, [scored(4.5)]);
      expect((docs[RESP].grading as Doc | undefined)?.q2).toBeUndefined();
    });

    it('rejects a score on a box the batch printed without a row', async () => {
      const docs = scoredDocs();
      await expect(callV2(docs, [scored(1, { score: 1 })])).rejects.toThrow(
        'not a score row'
      );
      expect(docs[RESP]).toBeUndefined();
      await expect(callV2(v2Docs(), [scored(1)])).rejects.toThrow(
        'not a score row'
      );
    });

    it('checks the row and points against the version the seat printed', async () => {
      const docs = scoredDocs();
      docs[`quiz_sessions/${ASSIGNMENT}`] = {
        teacherUid: UID,
        publicQuestions: [
          { id: 'q1' },
          { id: 'q2', points: 4 },
          { id: 'q3' },
          { id: 'q4' },
          { id: 'q2b', points: 2 },
        ],
      };
      docs[`users/${UID}/paper_batches/${BATCH}`] = {
        ...docs[`users/${UID}/paper_batches/${BATCH}`],
        versions: [
          { servedQuestionIds: ['q1', 'q2', 'q3', 'q4'], swaps: {} },
          {
            servedQuestionIds: ['q1', 'q2b', 'q3', 'q4'],
            swaps: { q2: 'q2b' },
          },
        ],
        seatVersions: { 1: 1 },
      };
      const sheet = (score: number) =>
        v2Sheet(1, {
          written: [{ questionId: 'q2b', page: 1, state: 'ink', score }],
        });
      const { docs: over } = await callV2(structuredClone(docs), [sheet(3)]);
      expect((over[RESP].grading as Doc | undefined)?.q2b).toBeUndefined();
      const { docs: after } = await callV2(docs, [sheet(2)]);
      expect((after[RESP].grading as Doc).q2b).toMatchObject({
        pointsAwarded: 2,
      });
    });

    const rescan = (docs: Record<string, Doc>, score: unknown) =>
      handleImportPaperResponses(
        makeDb(docs).db,
        teacher,
        {
          batchId: BATCH,
          assignmentId: ASSIGNMENT,
          layoutVersion: 2,
          scanId: 'scan-2',
          sheets: [scored(score)],
        },
        NOW + 1
      );
    const gradeOf = (docs: Record<string, Doc>) =>
      (docs[RESP].grading as Record<string, Doc>).q2;

    it('moves a paper grade to the newer bubbled score', async () => {
      const { docs } = await callV2(scoredDocs(), [scored(3)]);
      const result = await rescan(docs, 1);
      expect(result.keptScores).toBeUndefined();
      expect(gradeOf(docs)).toEqual({
        pointsAwarded: 1,
        pointsMax: 4,
        gradedBy: UID,
        gradedAt: NOW + 1,
        paperScore: outOfFour('scan-2', 1),
      });
      expect(result.keptWritten).toEqual([]);
      const q2 = (docs[RESP].answers as Doc[]).find(
        (a) => a.questionId === 'q2'
      );
      expect(q2?.paperScanId).toBe('scan-2');
    });

    it('replaces a recalculated paper grade that first had no maximum', async () => {
      const { docs } = await callV2(scoredDocs(), [scored(3)]);
      Object.assign(gradeOf(docs), {
        pointsAwarded: 6,
        pointsMax: 8,
        scaledFrom: { points: 3, max: 4 },
        paperScore: {
          scanId: SCAN,
          score: 6,
          max: 8,
          bubbled: { points: 3, max: 4 },
        },
      });
      const result = await rescan(docs, 1);
      expect(result.keptScores).toBeUndefined();
      expect(gradeOf(docs)).toMatchObject({
        pointsAwarded: 1,
        paperScore: outOfFour('scan-2', 1),
      });
    });

    it('records the current maximum when a rescan replaces a recalculated paper grade', async () => {
      const { docs } = await callV2(scoredDocs(), [scored(3)]);
      Object.assign(gradeOf(docs), {
        pointsMax: 8,
        scaledFrom: { points: 1.5, max: 4 },
      });
      const result = await rescan(docs, 1);
      expect(result.keptScores).toBeUndefined();
      expect(gradeOf(docs)).toEqual({
        pointsAwarded: 1,
        pointsMax: 4,
        gradedBy: UID,
        gradedAt: NOW + 1,
        paperScore: outOfFour('scan-2', 1),
      });
    });

    const printRow = (docs: Record<string, Doc>, row: Doc) => {
      const batch = docs[`users/${UID}/paper_batches/${BATCH}`];
      const maps = batch.pageMaps as Array<{ items: Doc[] }>;
      maps[0].items[1] = { ...maps[0].items[1], score: { ...ROW, ...row } };
      return docs;
    };
    const setPoints = (docs: Record<string, Doc>, points: number) => {
      const session = docs[`quiz_sessions/${ASSIGNMENT}`];
      (session.publicQuestions as Doc[])[1].points = points;
    };
    const scaledGrade = (
      scanId: string,
      raw: { points: number; max: number },
      points: number,
      max: number
    ) => ({
      pointsAwarded: points,
      pointsMax: max,
      scaledFrom: raw,
      paperScore: { scanId, score: points, max, bubbled: raw },
    });
    const afterTotalChange = async (row: Doc) => {
      const { docs } = await callV2(printRow(scoredDocs(), row), [scored(3)]);
      setPoints(docs, 10);
      Object.assign(
        gradeOf(docs),
        scaledGrade(SCAN, { points: 3, max: 4 }, 7.5, 10)
      );
      return docs;
    };

    it('records no maximum when the printed score row has bubbles for another total', async () => {
      const { docs } = await callV2(printRow(scoredDocs(), { ones: 9 }), [
        scored(3),
      ]);
      expect(gradeOf(docs)).toMatchObject({ pointsAwarded: 3 });
      expect(gradeOf(docs)).not.toHaveProperty('pointsMax');
      expect(gradeOf(docs).paperScore).toEqual({ scanId: SCAN, score: 3 });
    });

    it('scales a first scan from the total its row printed', async () => {
      const docs = printRow(scoredDocs(), { points: 8, ones: 9 });
      await callV2(docs, [scored(6)]);
      expect(gradeOf(docs)).toEqual({
        ...scaledGrade(SCAN, { points: 6, max: 8 }, 3, 4),
        gradedBy: UID,
        gradedAt: NOW,
      });
    });

    it('drops a score over the total its row printed', async () => {
      const docs = printRow(scoredDocs(), { points: 4 });
      setPoints(docs, 10);
      await callV2(docs, [scored(4.5)]);
      expect(docs[RESP].grading).toBeUndefined();
    });

    it.each([
      ['the same score', 3, 7.5],
      ['a new score', 2, 5],
    ])(
      'keeps the scaling when a rescan reads %s after the total changed',
      async (_name, raw, points) => {
        const docs = await afterTotalChange({ points: 4 });
        const result = await rescan(docs, raw);
        expect(result.keptScores).toBeUndefined();
        expect(gradeOf(docs)).toEqual({
          ...scaledGrade('scan-2', { points: raw, max: 4 }, points, 10),
          gradedBy: UID,
          gradedAt: NOW + 1,
        });
      }
    );

    it('scales a rescanned 0 to 0', async () => {
      const docs = await afterTotalChange({ points: 4 });
      await rescan(docs, 0);
      expect(gradeOf(docs)).toEqual({
        pointsAwarded: 0,
        pointsMax: 10,
        gradedBy: UID,
        gradedAt: NOW + 1,
        paperScore: {
          scanId: 'scan-2',
          score: 0,
          max: 10,
          bubbled: { points: 0, max: 4 },
        },
      });
    });

    it.each([3, 2])(
      'keeps a scaled grade and lists a rescanned %i when the row does not say its total',
      async (raw) => {
        const docs = await afterTotalChange({});
        const before = structuredClone(gradeOf(docs));
        const result = await rescan(docs, raw);
        expect(result.keptScores).toEqual([
          { seat: 1, questionId: 'q2', score: raw, reason: 'scaled' },
        ]);
        expect(gradeOf(docs)).toEqual(before);
      }
    );

    it("keeps a teacher's override after the total changed and lists the scaled paper score", async () => {
      const docs = await afterTotalChange({ points: 4 });
      Object.assign(gradeOf(docs), { pointsAwarded: 9 });
      const result = await rescan(docs, 2);
      expect(result.keptScores).toEqual([
        { seat: 1, questionId: 'q2', score: 5 },
      ]);
      expect(gradeOf(docs)).toMatchObject({
        pointsAwarded: 9,
        paperScore: { score: 5, max: 10, bubbled: { points: 2, max: 4 } },
      });
    });

    it("keeps the scaled paper score beside a teacher's override when the row does not say its total", async () => {
      const docs = await afterTotalChange({});
      Object.assign(gradeOf(docs), { pointsAwarded: 9 });
      const before = structuredClone(gradeOf(docs));
      const result = await rescan(docs, 2);
      expect(result.keptScores).toEqual([
        { seat: 1, questionId: 'q2', score: 2 },
      ]);
      expect(gradeOf(docs)).toEqual(before);
    });

    it('keeps a scaled grade whose paper score was never scaled', async () => {
      const docs = await afterTotalChange({});
      Object.assign(gradeOf(docs), {
        paperScore: { scanId: SCAN, score: 3 },
      });
      const before = structuredClone(gradeOf(docs));
      const result = await rescan(docs, 2);
      expect(result.keptScores).toEqual([
        { seat: 1, questionId: 'q2', score: 2, reason: 'scaled' },
      ]);
      expect(gradeOf(docs)).toEqual(before);
    });

    it('scales a rescan after the question points changed without rescaling saved grades', async () => {
      const { docs } = await callV2(printRow(scoredDocs(), { points: 4 }), [
        scored(3),
      ]);
      setPoints(docs, 10);
      expect(gradeOf(docs)).toMatchObject({ pointsAwarded: 3, pointsMax: 4 });
      const result = await rescan(docs, 3);
      expect(result.keptScores).toBeUndefined();
      expect(gradeOf(docs)).toMatchObject(
        scaledGrade('scan-2', { points: 3, max: 4 }, 7.5, 10)
      );
    });

    it('does not scale from a row that versions with other questions share', async () => {
      const docs = printRow(scoredDocs(), { points: 8, ones: 9 });
      const batchPath = `users/${UID}/paper_batches/${BATCH}`;
      docs[batchPath] = {
        ...docs[batchPath],
        versions: [
          { servedQuestionIds: ['q1', 'q2', 'q3', 'q4'], swaps: {} },
          { servedQuestionIds: ['q1', 'q3', 'q4'], swaps: { q2: 'q2b' } },
        ],
        seatVersions: { 1: 0 },
      };
      await callV2(docs, [scored(3)]);
      expect(gradeOf(docs).pointsAwarded).toBe(3);
      expect(gradeOf(docs)).not.toHaveProperty('pointsMax');
    });

    it.each([9, 12, 15])(
      'records no maximum for %i points when the row does not say its total',
      async (points) => {
        const docs = scoredDocs();
        const session = docs[`quiz_sessions/${ASSIGNMENT}`];
        (session.publicQuestions as Doc[])[1].points = points;
        const batch = docs[`users/${UID}/paper_batches/${BATCH}`];
        const maps = batch.pageMaps as Array<{ items: Doc[] }>;
        maps[0].items[1] = {
          ...maps[0].items[1],
          score: { ...ROW, tens: Math.floor(points / 10), ones: 10 },
        };
        const { docs: after } = await callV2(docs, [scored(3)]);
        expect(gradeOf(after)).toMatchObject({ pointsAwarded: 3 });
        expect(gradeOf(after)).not.toHaveProperty('pointsMax');
      }
    );

    it("keeps a teacher's override and saves the newer paper score beside it", async () => {
      const { docs } = await callV2(scoredDocs(), [scored(3)]);
      (docs[RESP].grading as Record<string, Doc>).q2 = {
        pointsAwarded: 4,
        gradedBy: UID,
        gradedAt: 2,
        overallComment: 'Good',
        paperScore: { scanId: SCAN, score: 3 },
      };
      const result = await rescan(docs, 1);
      expect(result).toMatchObject({
        keptWritten: [{ seat: 1, questionId: 'q2' }],
        keptScores: [{ seat: 1, questionId: 'q2', score: 1 }],
      });
      expect(gradeOf(docs)).toEqual({
        pointsAwarded: 4,
        gradedBy: UID,
        gradedAt: 2,
        overallComment: 'Good',
        paperScore: outOfFour('scan-2', 1),
      });
    });

    it('keeps the answer when the teacher graded by rubric on a score-row question', async () => {
      const { docs } = await callV2(scoredDocs(), [scored(3)]);
      (docs[RESP].grading as Record<string, Doc>).q2 = {
        pointsAwarded: 3,
        gradedBy: UID,
        gradedAt: 2,
        paperScore: { scanId: SCAN, score: 3 },
        rubricScores: [{ criterionId: 'c1', levelId: 'c1a', points: 3 }],
      };
      const result = await rescan(docs, 3);
      expect(result.keptWritten).toEqual([{ seat: 1, questionId: 'q2' }]);
    });

    it('treats a grade given before any paper score as an override', async () => {
      const { docs } = await callV2(scoredDocs(), [scored(undefined)]);
      docs[RESP].grading = {
        q2: { pointsAwarded: 2, gradedBy: UID, gradedAt: 2 },
      };
      const result = await rescan(docs, 3);
      expect(result.keptScores).toEqual([
        { seat: 1, questionId: 'q2', score: 3 },
      ]);
      expect(gradeOf(docs)).toEqual({
        pointsAwarded: 2,
        gradedBy: UID,
        gradedAt: 2,
        paperScore: outOfFour('scan-2', 3),
      });
    });

    it('does not list an override that matches the newer bubbles', async () => {
      const { docs } = await callV2(scoredDocs(), [scored(undefined)]);
      docs[RESP].grading = {
        q2: { pointsAwarded: 3, gradedBy: UID, gradedAt: 2 },
      };
      const result = await rescan(docs, 3);
      expect(result.keptScores).toBeUndefined();
      expect(gradeOf(docs)).toMatchObject({
        pointsAwarded: 3,
        paperScore: { scanId: 'scan-2', score: 3 },
      });
    });

    it('leaves the grade alone when a rescan has no bubbles marked', async () => {
      const { docs } = await callV2(scoredDocs(), [scored(3)]);
      const before = gradeOf(docs);
      await rescan(docs, undefined);
      expect(gradeOf(docs)).toEqual(before);
    });

    it('grades an edited but ungraded answer and keeps its transcript', async () => {
      const { docs } = await callV2(scoredDocs(), [scored(undefined)]);
      docs[`${RESP}/paperPrivate/q2`] = {
        ...docs[`${RESP}/paperPrivate/q2`],
        editedAt: 5,
      };
      const result = await rescan(docs, 2);
      expect(result.keptWritten).toEqual([{ seat: 1, questionId: 'q2' }]);
      expect(gradeOf(docs)).toMatchObject({
        pointsAwarded: 2,
        paperScore: { scanId: 'scan-2', score: 2 },
      });
      const q2 = (docs[RESP].answers as Doc[]).find(
        (a) => a.questionId === 'q2'
      );
      expect(q2?.paperScanId).toBe(SCAN);
    });
  });

  describe('rubric pages', () => {
    const level = (id: string, points: number) => ({ id, label: id, points });
    const RUBRIC = {
      id: 'rub',
      title: 'Essay',
      createdAt: 0,
      updatedAt: 0,
      criteria: [
        { id: 'c1', name: 'Ideas', levels: [level('c1a', 1), level('c1b', 2)] },
        { id: 'c2', name: 'Voice', levels: [level('c2a', 0), level('c2b', 3)] },
        { id: 'c3', name: 'Form', levels: [level('c3a', 1), level('c3b', 4)] },
      ],
    };
    const bubble = (levelId: string, points: number) => ({
      levelId,
      points,
      centerMm: { x: 0, y: 0 },
    });
    const criterionItem = (c: (typeof RUBRIC.criteria)[number]) => ({
      criterionId: c.id,
      rowMm: { x: 0, y: 0, w: 1, h: 1 },
      levels: c.levels.map((l) => bubble(l.id, l.points)),
    });
    const rubricItem = (
      criteria: typeof RUBRIC.criteria,
      continued = false
    ) => ({
      kind: 'rubric',
      questionId: 'q2',
      label: '2',
      tableMm: { x: 0, y: 0, w: 1, h: 1 },
      headerMm: 10,
      criteriaColMm: 50,
      textPt: 9,
      criteria: criteria.map(criterionItem),
      ...(continued ? { continued: true } : {}),
    });
    const rubricDocs = (): Record<string, Doc> => {
      const docs = v2Docs();
      docs[`quiz_sessions/${ASSIGNMENT}`] = {
        teacherUid: UID,
        publicQuestions: [
          { id: 'q1' },
          { id: 'q2', points: 9, rubricSnapshot: RUBRIC },
          { id: 'q3' },
          { id: 'q4' },
        ],
      };
      const batch = docs[`users/${UID}/paper_batches/${BATCH}`];
      docs[`users/${UID}/paper_batches/${BATCH}`] = {
        ...batch,
        rubricPages: true,
        pagesPerSheet: 4,
        pageMaps: [
          ...(batch.pageMaps as Doc[]),
          {
            page: 3,
            grid: 2,
            orientation: 'landscape',
            items: [rubricItem(RUBRIC.criteria.slice(0, 2))],
          },
          {
            page: 4,
            grid: 2,
            orientation: 'landscape',
            items: [rubricItem(RUBRIC.criteria.slice(2), true)],
          },
        ],
      };
      return docs;
    };
    type Pick = [string, string];
    const page = (n: number, picks: Pick[], questionId = 'q2') => ({
      questionId,
      page: n,
      levels: picks.map(([criterionId, levelId]) => ({ criterionId, levelId })),
    });
    const withRubrics = (rubrics: unknown[]) => v2Sheet(1, { rubrics });
    const gradeOf = (docs: Record<string, Doc>) =>
      (docs[RESP].grading as Record<string, Doc> | undefined)?.q2;
    const rescan = (
      docs: Record<string, Doc>,
      rubrics: unknown[],
      scanId = 'scan-2'
    ) =>
      handleImportPaperResponses(
        makeDb(docs).db,
        teacher,
        {
          batchId: BATCH,
          assignmentId: ASSIGNMENT,
          layoutVersion: 2,
          scanId,
          sheets: [withRubrics(rubrics)],
        },
        NOW + 1
      );
    const BOTH_PAGES = [
      page(3, [
        ['c1', 'c1b'],
        ['c2', 'c2a'],
      ]),
      page(4, [['c3', 'c3b']]),
    ];

    it('grades an ungraded answer with the bubbled levels and their points', async () => {
      const { result, docs } = await callV2(rubricDocs(), [
        withRubrics(BOTH_PAGES),
      ]);
      expect(result.keptRubrics).toBeUndefined();
      expect(result.skippedRubrics).toBeUndefined();
      const levels = [
        { criterionId: 'c1', levelId: 'c1b' },
        { criterionId: 'c2', levelId: 'c2a' },
        { criterionId: 'c3', levelId: 'c3b' },
      ];
      expect(gradeOf(docs)).toEqual({
        rubricScores: [
          { criterionId: 'c1', levelId: 'c1b', points: 2 },
          { criterionId: 'c2', levelId: 'c2a', points: 0 },
          { criterionId: 'c3', levelId: 'c3b', points: 4 },
        ],
        pointsAwarded: 6,
        gradedBy: UID,
        gradedAt: NOW,
        paperRubric: { scanId: SCAN, levels },
      });
      const q2 = (docs[RESP].answers as Doc[]).find(
        (a) => a.questionId === 'q2'
      );
      expect(q2).toMatchObject({ paperScanId: SCAN });
    });

    it('takes points from the rubric, never the payload', async () => {
      const docs = rubricDocs();
      const sheet = withRubrics([
        {
          ...page(3, [['c1', 'c1a']]),
          levels: [{ criterionId: 'c1', levelId: 'c1a', points: 99 }],
        },
      ]);
      await callV2(docs, [sheet]);
      expect(gradeOf(docs)).toMatchObject({
        rubricScores: [{ criterionId: 'c1', levelId: 'c1a', points: 1 }],
        pointsAwarded: 1,
      });
    });

    it('leaves blank categories unscored and an all-blank rubric ungraded', async () => {
      const { docs } = await callV2(rubricDocs(), [
        withRubrics([page(3, [['c2', 'c2b']]), page(4, [])]),
      ]);
      expect(gradeOf(docs)).toMatchObject({
        rubricScores: [{ criterionId: 'c2', levelId: 'c2b', points: 3 }],
        pointsAwarded: 3,
      });
      const none = await callV2(rubricDocs(), [
        withRubrics([page(3, []), page(4, [])]),
      ]);
      expect(none.docs[RESP].grading).toBeUndefined();
    });

    it.each([
      [
        'a page the rubric did not print on',
        [page(1, [['c1', 'c1a']])],
        'not a rubric page',
      ],
      [
        'a category printed on the other page',
        [page(3, [['c3', 'c3a']])],
        'not printed on that rubric page',
      ],
      [
        'an unknown category',
        [page(3, [['cX', 'c1a']])],
        'not printed on that rubric page',
      ],
      [
        'an unknown level',
        [page(3, [['c1', 'c2a']])],
        'not printed on that rubric page',
      ],
      [
        'a question with no rubric page',
        [page(3, [['c1', 'c1a']], 'q4')],
        'not a rubric page',
      ],
      [
        'a question not in the session',
        [page(3, [['c1', 'c1a']], 'qX')],
        'not in this session',
      ],
      ['a repeated page', [page(3, []), page(3, [])], 'repeats a rubric page'],
      [
        'a category marked twice',
        [
          page(3, [
            ['c1', 'c1a'],
            ['c1', 'c1b'],
          ]),
        ],
        'marked twice',
      ],
      ['a page number out of range', [page(0, [])], 'needs a page number'],
    ])('rejects %s before writing anything', async (_l, rubrics, msg) => {
      const docs = rubricDocs();
      await expect(callV2(docs, [withRubrics(rubrics)])).rejects.toThrow(msg);
      expect(docs[RESP]).toBeUndefined();
    });

    it('refuses rubric pages on a batch printed without them', async () => {
      const docs = v2Docs();
      await expect(
        callV2(docs, [withRubrics([page(1, [['c1', 'c1a']])])])
      ).rejects.toThrow('not a rubric page');
    });

    it('refuses rubric pages without layoutVersion 2', () => {
      expect(() =>
        parseImportPaperResponsesInput({
          batchId: BATCH,
          assignmentId: ASSIGNMENT,
          sheets: [sheet(1, { rubrics: [page(3, [])] })],
        })
      ).toThrow('layoutVersion 2');
    });

    it('skips levels the student’s own rubric lacks and lists them', async () => {
      const docs = rubricDocs();
      const own = {
        ...RUBRIC,
        id: 'own',
        criteria: [
          {
            id: 'c1',
            name: 'Ideas',
            levels: [level('c1a', 5), level('c1b', 6)],
          },
        ],
      };
      docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`] = {
        quizId: 'quiz-1',
        overridesByStudentUid: {
          'pin-period_1-01': { rubricOverrideByQuestion: { q2: own } },
        },
      };
      const { result } = await callV2(docs, [withRubrics(BOTH_PAGES)]);
      expect(result.skippedRubrics).toEqual([
        { seat: 1, questionId: 'q2', criterionId: 'c2' },
        { seat: 1, questionId: 'q2', criterionId: 'c3' },
      ]);
      expect(gradeOf(docs)).toMatchObject({
        rubricScores: [{ criterionId: 'c1', levelId: 'c1b', points: 6 }],
        pointsAwarded: 6,
        paperRubric: {
          scanId: SCAN,
          levels: [{ criterionId: 'c1', levelId: 'c1b' }],
        },
      });
    });

    it('grades a modified group on its modified rubric', async () => {
      const docs = rubricDocs();
      const modified = {
        ...RUBRIC,
        criteria: RUBRIC.criteria.map((c) => ({
          ...c,
          levels: c.levels.map((l) => ({ ...l, points: l.points + 10 })),
        })),
      };
      const session = docs[`quiz_sessions/${ASSIGNMENT}`];
      (session.publicQuestions as Doc[])[1] = {
        id: 'q2',
        points: 20,
        rubricSnapshot: RUBRIC,
        modifiedRubricSnapshot: modified,
      };
      docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`] = {
        quizId: 'quiz-1',
        overridesByStudentUid: {
          'pin-period_1-01': { modifiedQuestions: true },
        },
      };
      await callV2(docs, [withRubrics([page(4, [['c3', 'c3a']])])]);
      expect(gradeOf(docs)).toMatchObject({ pointsAwarded: 11 });
    });

    it('skips every level for a student graded by points', async () => {
      const docs = rubricDocs();
      docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`] = {
        quizId: 'quiz-1',
        overridesByStudentUid: {
          'pin-period_1-01': { rubricOverrideByQuestion: { q2: 'points' } },
        },
      };
      const { result } = await callV2(docs, [
        withRubrics([page(4, [['c3', 'c3a']])]),
      ]);
      expect(result.skippedRubrics).toEqual([
        { seat: 1, questionId: 'q2', criterionId: 'c3' },
      ]);
      expect(docs[RESP].grading).toBeUndefined();
    });

    it("checks levels against the version's swapped-in question", async () => {
      const docs = rubricDocs();
      const other = { ...RUBRIC, criteria: [RUBRIC.criteria[0]] };
      (docs[`quiz_sessions/${ASSIGNMENT}`].publicQuestions as Doc[]).push({
        id: 'q2b',
        rubricSnapshot: other,
      });
      docs[`users/${UID}/paper_batches/${BATCH}`] = {
        ...docs[`users/${UID}/paper_batches/${BATCH}`],
        versions: [
          { servedQuestionIds: ['q1', 'q2', 'q3', 'q4'], swaps: {} },
          {
            servedQuestionIds: ['q1', 'q2b', 'q3', 'q4'],
            swaps: { q2: 'q2b' },
          },
        ],
        seatVersions: { 1: 1 },
      };
      const sheet = v2Sheet(1, {
        written: [],
        rubrics: [
          page(
            3,
            [
              ['c1', 'c1a'],
              ['c2', 'c2b'],
            ],
            'q2b'
          ),
        ],
      });
      const { result } = await callV2(docs, [sheet]);
      expect(result.skippedRubrics).toEqual([
        { seat: 1, questionId: 'q2b', criterionId: 'c2' },
      ]);
      expect((docs[RESP].grading as Record<string, Doc>).q2b).toMatchObject({
        pointsAwarded: 1,
      });
    });

    it('moves a paper grade to the newer bubbled levels', async () => {
      const { docs } = await callV2(rubricDocs(), [withRubrics(BOTH_PAGES)]);
      const result = await rescan(docs, [
        page(3, [
          ['c1', 'c1a'],
          ['c2', 'c2b'],
        ]),
        page(4, [['c3', 'c3a']]),
      ]);
      expect(result.keptRubrics).toBeUndefined();
      expect(result.keptWritten).toEqual([]);
      expect(gradeOf(docs)).toMatchObject({
        pointsAwarded: 5,
        gradedAt: NOW + 1,
        paperRubric: { scanId: 'scan-2' },
      });
    });

    it('keeps categories from a page the rescan did not cover', async () => {
      const { docs } = await callV2(rubricDocs(), [withRubrics(BOTH_PAGES)]);
      await rescan(docs, [page(4, [['c3', 'c3a']])]);
      expect(gradeOf(docs)).toMatchObject({
        rubricScores: [
          { criterionId: 'c1', levelId: 'c1b', points: 2 },
          { criterionId: 'c2', levelId: 'c2a', points: 0 },
          { criterionId: 'c3', levelId: 'c3a', points: 1 },
        ],
        pointsAwarded: 3,
      });
    });

    it("keeps a teacher's override and saves the newer paper levels beside it", async () => {
      const { docs } = await callV2(rubricDocs(), [withRubrics(BOTH_PAGES)]);
      const grade = gradeOf(docs) as Doc;
      const override = {
        ...grade,
        rubricScores: [
          { criterionId: 'c1', levelId: 'c1a', points: 1 },
          { criterionId: 'c2', levelId: 'c2a', points: 0 },
          { criterionId: 'c3', levelId: 'c3b', points: 4 },
        ],
        pointsAwarded: 5,
        gradedAt: 2,
      };
      (docs[RESP].grading as Record<string, Doc>).q2 = override;
      const result = await rescan(docs, [page(4, [['c3', 'c3a']])]);
      expect(result.keptRubrics).toEqual([{ seat: 1, questionId: 'q2' }]);
      expect(result.keptWritten).toEqual([{ seat: 1, questionId: 'q2' }]);
      expect(gradeOf(docs)).toEqual({
        ...override,
        paperRubric: {
          scanId: 'scan-2',
          levels: [
            { criterionId: 'c1', levelId: 'c1b' },
            { criterionId: 'c2', levelId: 'c2a' },
            { criterionId: 'c3', levelId: 'c3a' },
          ],
        },
      });
    });

    it('treats a grade given before any paper rubric as an override', async () => {
      const docs = rubricDocs();
      docs[RESP] = {
        studentUid: 'pin-period_1-01',
        paperBatchId: BATCH,
        answers: [],
        grading: { q2: { pointsAwarded: 7, gradedBy: UID, gradedAt: 2 } },
      };
      const result = await rescan(docs, BOTH_PAGES);
      expect(result.keptRubrics).toEqual([{ seat: 1, questionId: 'q2' }]);
      expect(gradeOf(docs)).toMatchObject({
        pointsAwarded: 7,
        paperRubric: { scanId: 'scan-2' },
      });
      expect(gradeOf(docs)?.rubricScores).toBeUndefined();
    });

    it('does not list an override that matches the newer bubbles', async () => {
      const docs = rubricDocs();
      docs[RESP] = {
        studentUid: 'pin-period_1-01',
        paperBatchId: BATCH,
        answers: [],
        grading: {
          q2: {
            rubricScores: [{ criterionId: 'c3', levelId: 'c3b', points: 4 }],
            pointsAwarded: 4,
            gradedBy: UID,
            gradedAt: 2,
          },
        },
      };
      const result = await rescan(docs, [page(4, [['c3', 'c3b']])]);
      expect(result.keptRubrics).toBeUndefined();
      expect(gradeOf(docs)).toMatchObject({ gradedAt: 2 });
    });

    it('keeps a category note when its level is unchanged', async () => {
      const { docs } = await callV2(rubricDocs(), [withRubrics(BOTH_PAGES)]);
      const grade = gradeOf(docs) as Doc;
      (grade.rubricScores as Doc[])[0].note = 'Clear thesis';
      const result = await rescan(docs, BOTH_PAGES);
      expect(result.keptRubrics).toBeUndefined();
      expect((gradeOf(docs)?.rubricScores as Doc[])[0]).toEqual({
        criterionId: 'c1',
        levelId: 'c1b',
        points: 2,
        note: 'Clear thesis',
      });
      expect(result.keptWritten).toEqual([{ seat: 1, questionId: 'q2' }]);
    });

    it("caps the total at the question's points", async () => {
      const docs = rubricDocs();
      (docs[`quiz_sessions/${ASSIGNMENT}`].publicQuestions as Doc[])[1].points =
        4;
      const { docs: after } = await callV2(docs, [withRubrics(BOTH_PAGES)]);
      expect(gradeOf(after)).toMatchObject({ pointsAwarded: 4 });
      const result = await rescan(after, [page(4, [['c3', 'c3a']])]);
      expect(result.keptRubrics).toBeUndefined();
      expect(result.keptWritten).toEqual([]);
      expect(gradeOf(after)).toMatchObject({ pointsAwarded: 3 });
    });

    it('keeps a total the teacher typed over the paper levels', async () => {
      const { docs } = await callV2(rubricDocs(), [withRubrics(BOTH_PAGES)]);
      (gradeOf(docs) as Doc).pointsAwarded = 7;
      const result = await rescan(docs, [page(4, [['c3', 'c3a']])]);
      expect(result.keptRubrics).toEqual([{ seat: 1, questionId: 'q2' }]);
      expect(result.keptWritten).toEqual([{ seat: 1, questionId: 'q2' }]);
      expect(gradeOf(docs)).toMatchObject({
        pointsAwarded: 7,
        paperRubric: { scanId: 'scan-2' },
      });
    });

    it('replaces a grade an older score row wrote', async () => {
      const docs = rubricDocs();
      docs[RESP] = {
        studentUid: 'pin-period_1-01',
        paperBatchId: BATCH,
        answers: [],
        grading: {
          q2: {
            pointsAwarded: 3,
            gradedBy: UID,
            gradedAt: 2,
            paperScore: { scanId: 'old', score: 3 },
          },
        },
      };
      const result = await rescan(docs, [page(4, [['c3', 'c3b']])]);
      expect(result.keptRubrics).toBeUndefined();
      expect(gradeOf(docs)).toEqual({
        rubricScores: [{ criterionId: 'c3', levelId: 'c3b', points: 4 }],
        pointsAwarded: 4,
        gradedBy: UID,
        gradedAt: NOW + 1,
        paperRubric: {
          scanId: 'scan-2',
          levels: [{ criterionId: 'c3', levelId: 'c3b' }],
        },
      });
      const next = await rescan(docs, [page(4, [['c3', 'c3a']])], 'scan-3');
      expect(next.keptWritten).toEqual([]);
    });

    it('keeps a noted grade when a rescan bubbles another level', async () => {
      const { docs } = await callV2(rubricDocs(), [withRubrics(BOTH_PAGES)]);
      const grade = gradeOf(docs) as Doc;
      (grade.rubricScores as Doc[])[0].note = 'Needs a thesis';
      const result = await rescan(docs, [
        page(3, [
          ['c1', 'c1a'],
          ['c2', 'c2a'],
        ]),
      ]);
      expect(result.keptRubrics).toEqual([{ seat: 1, questionId: 'q2' }]);
      expect((gradeOf(docs)?.rubricScores as Doc[])[0]).toMatchObject({
        levelId: 'c1b',
        note: 'Needs a thesis',
      });
    });

    it('leaves the grade alone when a rescan has nothing bubbled', async () => {
      const { docs } = await callV2(rubricDocs(), [withRubrics(BOTH_PAGES)]);
      const before = structuredClone(gradeOf(docs));
      await rescan(docs, [page(3, []), page(4, [])]);
      expect(gradeOf(docs)).toEqual(before);
    });

    it('changes nothing when the same scan is replayed', async () => {
      const { docs } = await callV2(rubricDocs(), [withRubrics(BOTH_PAGES)]);
      const before = structuredClone(docs[RESP]);
      const result = await rescan(docs, BOTH_PAGES, SCAN);
      expect(result.keptRubrics).toBeUndefined();
      expect(docs[RESP].grading).toEqual(before.grading);
    });

    it('grades rubric pages in a hybrid stack too', async () => {
      const docs = rubricDocs();
      docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`] = {
        quizId: 'quiz-1',
        writtenOnPaper: true,
        paperBatchId: BATCH,
      };
      await callV2(docs, [
        v2Sheet(1, { answers: [], rubrics: [page(4, [['c3', 'c3b']])] }),
      ]);
      expect(gradeOf(docs)).toMatchObject({ pointsAwarded: 4 });
    });
  });

  describe('written answers on paper (hybrid)', () => {
    const DEVICE = `quiz_sessions/${ASSIGNMENT}/responses/pseudo-s2`;
    const hybridDocs = (): Record<string, Doc> => {
      const docs = v2Docs();
      docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`] = {
        quizId: 'quiz-1',
        writtenOnPaper: true,
        paperBatchId: BATCH,
        paperWrittenQuestionIds: ['q2', 'q4'],
      };
      docs[`users/${UID}/paper_batches/${BATCH}`] = {
        ...docs[`users/${UID}/paper_batches/${BATCH}`],
        pageMaps: [
          {
            page: 1,
            grid: 0,
            items: [{ kind: 'written', questionId: 'q2', label: '2' }],
          },
          {
            page: 2,
            grid: 0,
            items: [{ kind: 'written', questionId: 'q4', label: '4' }],
          },
        ],
      };
      return docs;
    };
    const hybridSheet = (seat: number, over: Doc = {}) =>
      v2Sheet(seat, { answers: [], ...over });
    const deviceRow = (over: Doc = {}): Doc => ({
      studentUid: 'pseudo-s2',
      classId: 'class-1',
      joinedAt: 100,
      status: 'completed',
      submittedAt: 5000,
      completedAttempts: 1,
      score: null,
      preSyncVersion: 0,
      lastWriteAt: 'DEVICE_TS',
      tabSwitchWarnings: 2,
      tabExits: [{ at: 1 }],
      unlocked: false,
      autoSubmitted: true,
      resultsLockedOut: true,
      servedQuestionIds: ['q1', 'q2', 'q3', 'q4'],
      answers: [
        { questionId: 'q1', answer: 'B', answeredAt: 10, status: 'submitted' },
        { questionId: 'q3', answer: 'A', answeredAt: 11, status: 'submitted' },
      ],
      ...over,
    });

    it('merges onto a submitted device response and keeps every device field', async () => {
      const docs = hybridDocs();
      const before = deviceRow();
      docs[DEVICE] = { ...before };
      const { result, docs: after } = await callV2(docs, [hybridSheet(2)]);
      expect(result.collisions).toEqual([]);
      expect(result.written).toEqual([2]);
      const doc = after[DEVICE];
      for (const field of [
        'studentUid',
        'classId',
        'joinedAt',
        'status',
        'submittedAt',
        'completedAttempts',
        'lastWriteAt',
        'tabSwitchWarnings',
        'tabExits',
        'unlocked',
        'autoSubmitted',
        'resultsLockedOut',
        'servedQuestionIds',
      ])
        expect(doc[field]).toEqual(before[field]);
      expect(doc).not.toHaveProperty('paperBatchId');
      expect(doc).not.toHaveProperty('paperSeat');
      expect(doc).not.toHaveProperty('pin');
      expect(doc.paperWrittenBatchId).toBe(BATCH);
      expect(doc.paperWrittenSeat).toBe(2);
      const answers = doc.answers as Doc[];
      expect(answers.map((a) => a.questionId)).toEqual([
        'q1',
        'q3',
        'q2',
        'q4',
      ]);
      expect(answers[0]).toEqual((before.answers as Doc[])[0]);
      expect(answers[2]).toMatchObject({
        paperScanId: SCAN,
        paperTranscript: 'pending',
      });
      expect(after[`${DEVICE}/paperPrivate/q2`]).toMatchObject({
        status: 'pending',
        seat: 2,
      });
      const assignment = after[`users/${UID}/quiz_assignments/${ASSIGNMENT}`];
      expect(assignment.hasPaperWritten).toBe(true);
      expect(assignment).not.toHaveProperty('hasPaperResponses');
      expect(assignment.paperWrittenScanned).toBe(1);
    });

    it('leaves the grade doc alone when a hybrid scan writes no grade', async () => {
      const docs = hybridDocs();
      docs[DEVICE] = deviceRow();
      const grade = DEVICE.replace('/responses/', '/grades/');
      docs[grade] = { score: 80, attempt: 1, updatedAt: 1 };
      await callV2(docs, [hybridSheet(2)]);
      expect(docs[grade]).toEqual({ score: 80, attempt: 1, updatedAt: 1 });
    });

    it('scanned mid-attempt, leaves the device attempt open', async () => {
      const docs = hybridDocs();
      docs[DEVICE] = deviceRow({
        status: 'in-progress',
        submittedAt: null,
        completedAttempts: 0,
      });
      const { docs: after } = await callV2(docs, [hybridSheet(2)]);
      expect(after[DEVICE]).toMatchObject({
        status: 'in-progress',
        submittedAt: null,
        completedAttempts: 0,
        lastWriteAt: 'DEVICE_TS',
        paperWrittenBatchId: BATCH,
      });
    });

    it('scanned before the student joins, starts an unsubmitted row the idle sweep skips', async () => {
      const { docs: after } = await callV2(hybridDocs(), [hybridSheet(2)]);
      const doc = after[DEVICE];
      expect(doc).toMatchObject({
        studentUid: 'pseudo-s2',
        classId: 'class-1',
        classPeriod: 'Period 1',
        joinedAt: NOW,
        status: 'joined',
        submittedAt: null,
        score: null,
        completedAttempts: 0,
        preSyncVersion: 0,
        paperWrittenBatchId: BATCH,
        paperWrittenSeat: 2,
      });
      expect(doc).not.toHaveProperty('lastWriteAt');
      expect(doc).not.toHaveProperty('paperBatchId');
      expect((doc.answers as Doc[]).map((a) => a.questionId)).toEqual([
        'q2',
        'q4',
      ]);
    });

    it('a student who answered on paper only still imports, and a rescan merges again', async () => {
      const docs = hybridDocs();
      await callV2(docs, [hybridSheet(1)]);
      const RESP1 = `quiz_sessions/${ASSIGNMENT}/responses/pin-period_1-01`;
      expect(docs[RESP1]).toMatchObject({ status: 'joined', pin: '0001' });
      const { result } = await callV2(docs, [hybridSheet(1)], {
        scanId: 'scan-2',
      });
      expect(result.collisions).toEqual([]);
      expect(docs[RESP1].status).toBe('joined');
      await callV2(docs, [hybridSheet(2)], { scanId: 'scan-3' });
      expect(
        docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`].paperWrittenScanned
      ).toBe(2);
      expect(
        (docs[RESP1].answers as Doc[]).find((a) => a.questionId === 'q2')
      ).toMatchObject({ paperScanId: 'scan-2' });
    });

    it('refuses bubble answers, which a written-only stack never printed', async () => {
      const docs = hybridDocs();
      await expect(
        callV2(docs, [
          hybridSheet(2, { answers: [{ questionId: 'q1', answer: 'B' }] }),
        ])
      ).rejects.toThrow(/bubble row/);
      expect(docs[DEVICE]).toBeUndefined();
    });

    it('another stack imported onto a hybrid assignment keeps the full-paper path', async () => {
      const docs = hybridDocs();
      docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`] = {
        ...docs[`users/${UID}/quiz_assignments/${ASSIGNMENT}`],
        paperBatchId: 'other-batch',
      };
      docs[DEVICE] = deviceRow();
      const { result } = await callV2(docs, [hybridSheet(2)]);
      expect(result.collisions).toHaveLength(1);
      expect(docs[DEVICE]).not.toHaveProperty('paperWrittenBatchId');
    });
  });

  it('reports pages past the daily page quota, and admins are unlimited', async () => {
    const docs = v2Docs();
    docs[`ai_usage/${UID}_paper-handwritten-responses_2026-09-18`] = {
      count: 299,
    };
    const inkBoth = (seat: number) =>
      v2Sheet(seat, {
        written: [
          { questionId: 'q2', page: 1, state: 'ink' },
          { questionId: 'q4', page: 2, state: 'ink' },
        ],
      });
    const capped = await callV2(docs, [inkBoth(1)]);
    expect(capped.result).toMatchObject({
      jobsCreated: 2,
      pagesQueued: 1,
      pagesOverQuota: 1,
    });
    expect(capped.docs[`${JOBS}/${SCAN}_1_2_0`]).toMatchObject({
      status: 'queued',
    });

    const adminDocs = v2Docs();
    adminDocs[`ai_usage/${UID}_paper-handwritten-responses_2026-09-18`] = {
      count: 300,
    };
    adminDocs['admins/paul@example.org'] = { roleId: 'super_admin' };
    const admin = await callV2(
      adminDocs,
      [inkBoth(1)],
      {},
      {
        ...teacher,
        email: 'paul@example.org',
      }
    );
    expect(admin.result).toMatchObject({ pagesQueued: 2, pagesOverQuota: 0 });
  });

  it('SECURITY: holds a deactivated admin to the daily page quota', async () => {
    const docs = v2Docs();
    docs[`ai_usage/${UID}_paper-handwritten-responses_2026-09-18`] = {
      count: 300,
    };
    docs['admins/paul@example.org'] = { roleId: 'super_admin' };
    docs['organizations/orono/members/paul@example.org'] = {
      status: 'deactivated',
    };
    const inked = v2Sheet(1, {
      written: [{ questionId: 'q2', page: 1, state: 'ink' }],
    });
    const out = await callV2(
      docs,
      [inked],
      {},
      {
        ...teacher,
        email: 'paul@example.org',
      }
    );
    expect(out.result).toMatchObject({ pagesQueued: 0, pagesOverQuota: 1 });
  });

  it('with transcription off, still queues the crops but counts no page as queued or over quota', async () => {
    const docs = v2Docs();
    docs[`ai_usage/${UID}_paper-handwritten-responses_2026-09-18`] = {
      count: 300,
    };
    const { db } = makeDb(docs);
    const result = await handleImportPaperResponses(
      db,
      teacher,
      {
        batchId: BATCH,
        assignmentId: ASSIGNMENT,
        layoutVersion: 2,
        scanId: SCAN,
        sheets: [v2Sheet(1)],
      },
      NOW,
      () => Promise.resolve(false)
    );
    expect(result).toMatchObject({
      jobsCreated: 2,
      pagesQueued: 0,
      pagesOverQuota: 0,
    });
    expect(docs[RESP].answers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          questionId: 'q2',
          paperTranscript: 'pending',
        }),
      ])
    );
  });
});

describe('parseImportPaperResponsesInput, layoutVersion 2', () => {
  const base = { batchId: 'b', assignmentId: 'a' };
  it('requires a scanId and refuses written boxes without layoutVersion 2', () => {
    expect(() =>
      parseImportPaperResponsesInput({
        ...base,
        layoutVersion: 2,
        sheets: [sheet(1)],
      })
    ).toThrow(/scanId/);
    expect(() =>
      parseImportPaperResponsesInput({
        ...base,
        layoutVersion: 2,
        scanId: 'a/b',
        sheets: [sheet(1)],
      })
    ).toThrow(/scanId/);
    expect(() =>
      parseImportPaperResponsesInput({
        ...base,
        layoutVersion: 3,
        sheets: [sheet(1)],
      })
    ).toThrow(/layoutVersion/);
    expect(() =>
      parseImportPaperResponsesInput({
        ...base,
        sheets: [
          sheet(1, { written: [{ questionId: 'q9', page: 1, state: 'ink' }] }),
        ],
      })
    ).toThrow(/layoutVersion 2/);
    expect(() =>
      parseImportPaperResponsesInput({
        ...base,
        layoutVersion: 2,
        scanId: 's',
        sheets: [
          sheet(1, { written: [{ questionId: 'q9', page: 64, state: 'ink' }] }),
        ],
      })
    ).toThrow(/page/);
  });
});
