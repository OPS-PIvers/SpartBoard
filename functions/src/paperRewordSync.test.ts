import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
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
vi.mock('./viewAsGuard', () => ({ assertViewAsAllowed: vi.fn() }));

import { handlePaperRewordSync, isRewordOnly } from './paperRewordSync';

type Doc = Record<string, unknown>;
type Db = Parameters<typeof handlePaperRewordSync>[0];

function makeDb(docs: Record<string, Doc>) {
  const ref = (path: string) => ({
    id: path.split('/').pop() as string,
    path,
    get: () => Promise.resolve(snap(path)),
    collection: (name: string) => col(`${path}/${name}`),
    update: (fields: Doc) => {
      const next: Doc = { ...docs[path] };
      for (const [key, value] of Object.entries(fields)) {
        const [head, tail] = key.split('.');
        if (tail) next[head] = { ...(next[head] as Doc), [tail]: value };
        else next[head] = value;
      }
      docs[path] = next;
      return Promise.resolve();
    },
    set: (data: Doc) => {
      docs[path] = data;
      return Promise.resolve();
    },
  });
  const snap = (path: string) => ({
    id: path.split('/').pop() as string,
    ref: ref(path),
    exists: path in docs,
    data: () => docs[path],
  });
  const list = (prefix: string, filter?: [string, unknown]) =>
    Object.keys(docs)
      .filter(
        (p) =>
          p.startsWith(`${prefix}/`) &&
          !p.slice(prefix.length + 1).includes('/') &&
          (!filter || docs[p][filter[0]] === filter[1])
      )
      .map(snap);
  function col(path: string) {
    return {
      doc: (id: string) => ref(`${path}/${id}`),
      get: () => Promise.resolve({ docs: list(path) }),
      where: (field: string, _op: string, value: unknown) => ({
        get: () => Promise.resolve({ docs: list(path, [field, value]) }),
      }),
    };
  }
  return {
    collection: col,
    doc: ref,
    runTransaction: (
      fn: (tx: {
        get: (r: { path: string }) => Promise<ReturnType<typeof snap>>;
        update: (r: { path: string }, f: Doc) => void;
        set: (r: { path: string }, d: Doc) => void;
      }) => Promise<number>
    ) =>
      fn({
        get: (r) => Promise.resolve(snap(r.path)),
        update: (r, f) => {
          docs[r.path] = { ...docs[r.path], ...f };
        },
        set: (r, d) => {
          docs[r.path] = d;
        },
      }),
  } as unknown as Db;
}

const caller = { uid: 'u1', studentRole: false, anonymous: false };
const granted = () => Promise.resolve(true);
const R1 = 'quiz_sessions/s1/responses/r1';
const BATCH = 'users/u1/paper_batches/b1';

const seed = (over: Record<string, Doc> = {}): Record<string, Doc> => ({
  'admin_settings/paper_answer_sheets': { enabled: true },
  [BATCH]: {
    quizId: 'quiz',
    choiceOrder: { q1: ['same', 'a lower', 'higher'] },
  },
  'users/u1/quiz_assignments/s1': { quizId: 'quiz' },
  'quiz_sessions/s1': { teacherUid: 'u1' },
  [R1]: {
    paperBatchId: 'b1',
    answers: [{ questionId: 'q1', answer: 'a lower', status: 'submitted' }],
  },
  ...over,
});

const run = (docs: Record<string, Doc>, choices: string[]) =>
  handlePaperRewordSync(
    makeDb(docs),
    caller,
    { quizId: 'quiz', questions: [{ questionId: 'q1', choices }] },
    1000,
    granted
  );

describe('isRewordOnly', () => {
  it('accepts new wording at the same letters', () => {
    expect(isRewordOnly(['A', 'B'], ['one', 'two'])).toBe(true);
  });
  it('accepts short or templated choices the similarity cannot separate', () => {
    expect(isRewordOnly(['2', '4'], ['3', '5'])).toBe(true);
    expect(isRewordOnly(['12 cm', '15 cm'], ['13 cm', '16 cm'])).toBe(true);
  });
  it('accepts every number changing when a choice is one character', () => {
    expect(isRewordOnly(['2', '4', '8', '16'], ['3', '6', '12', '24'])).toBe(
      true
    );
  });
  it('rejects a long choice that moved past a one-character choice', () => {
    expect(
      isRewordOnly(
        ['7', 'The mitochondria', 'nucleus', 'ribosome'],
        ['The mitochondria.', '8', 'nucleus', 'ribosome']
      )
    ).toBe(false);
  });
  it('accepts any new wording over a letter stub in any order', () => {
    expect(isRewordOnly(['B', 'A', 'C'], ['one', 'two', 'three'])).toBe(true);
  });
  it('accepts genuine rewrites that share no wording', () => {
    expect(
      isRewordOnly(['increase', 'decrease'], ['goes up', 'goes down'])
    ).toBe(true);
    expect(isRewordOnly(['True', 'False'], ['Correct', 'Incorrect'])).toBe(
      true
    );
    expect(isRewordOnly(['Yes', 'No'], ['Agree', 'Disagree'])).toBe(true);
    expect(
      isRewordOnly(
        ['mitosis', 'meiosis', 'binary fission'],
        ['two identical cells', 'four unique cells', 'splitting in half']
      )
    ).toBe(true);
    expect(
      isRewordOnly(
        ['It speeds up', 'It slows down', 'It stays the same'],
        ['Faster', 'Slower', 'No change']
      )
    ).toBe(true);
  });
  it('accepts a single changed choice', () => {
    expect(
      isRewordOnly(['10 cm', '15 cm', '20 cm'], ['10 cm', '15 cm', '25 cm'])
    ).toBe(true);
  });
  it('accepts a typo fix, a plural and a tie the word count could not break', () => {
    expect(isRewordOnly(['Pariss', 'Lyon'], ['Paris', 'Lyon'])).toBe(true);
    expect(isRewordOnly(['cat', 'dog'], ['cats', 'dogs'])).toBe(true);
    expect(
      isRewordOnly(
        ['a lower activity', 'a higher activity', 'the same'],
        ['a low activity level', 'a high activity level', 'the same']
      )
    ).toBe(true);
  });
  it('accepts a reworded CJK choice', () => {
    expect(isRewordOnly(['猫です', '犬です'], ['猫ですよ', '犬ですよ'])).toBe(
      true
    );
  });
  it('rejects a swap combined with a reword', () => {
    expect(isRewordOnly(['A1', 'B1', 'C'], ['B2', 'A2', 'C'])).toBe(false);
    expect(
      isRewordOnly(
        ['Paris is big', 'Lyon is small'],
        ['Lyon is quite small', 'Paris is quite big']
      )
    ).toBe(false);
  });
  it('rejects other swaps combined with a reword', () => {
    expect(isRewordOnly(['Paris', 'Lyon'], ['Lyon city', 'Paris city'])).toBe(
      false
    );
    expect(
      isRewordOnly(
        ['All of the above', 'None of the above'],
        ['None of the above choices', 'All of the above choices']
      )
    ).toBe(false);
  });
  it('rejects a choice that moved letters', () => {
    expect(isRewordOnly(['x', 'y'], ['y', 'x'])).toBe(false);
  });
  it('rejects a changed count, a blank and a duplicate', () => {
    expect(isRewordOnly(['x', 'y'], ['x'])).toBe(false);
    expect(isRewordOnly(['x', 'y'], ['x', ' '])).toBe(false);
    expect(isRewordOnly(['x', 'y'], ['z', 'z'])).toBe(false);
  });
});

describe('handlePaperRewordSync', () => {
  it('updates the answer, keeps a log, and moves the print record', async () => {
    const docs = seed();
    const result = await run(docs, ['same', 'lower', 'higher']);
    expect(result).toEqual({
      answersUpdated: 1,
      responsesUpdated: 1,
      batchesUpdated: 1,
    });
    expect((docs[R1].answers as Doc[])[0]).toEqual({
      questionId: 'q1',
      answer: 'lower',
      status: 'submitted',
      paperSlot: 1,
    });
    expect(docs[`${R1}/paper_reword_log/1000`].changes).toEqual([
      { questionId: 'q1', from: 'a lower', to: 'lower' },
    ]);
    expect((docs[BATCH].choiceOrder as Doc).q1).toEqual([
      'same',
      'lower',
      'higher',
    ]);
  });

  it('does nothing the second time', async () => {
    const docs = seed();
    await run(docs, ['same', 'lower', 'higher']);
    expect(await run(docs, ['same', 'lower', 'higher'])).toEqual({
      answersUpdated: 0,
      responsesUpdated: 0,
      batchesUpdated: 0,
    });
  });

  it('turns stub letters into the filled wording', async () => {
    const docs = seed({
      [BATCH]: { quizId: 'quiz', choiceOrder: { q1: ['A', 'B', 'C'] } },
      [R1]: {
        paperBatchId: 'b1',
        answers: [{ questionId: 'q1', answer: 'B' }],
      },
    });
    await run(docs, ['liver', 'mouth', 'stomach']);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('mouth');
  });

  it('maps a stub letter when the real question has fewer choices', async () => {
    const docs = seed({
      [BATCH]: { quizId: 'quiz', choiceOrder: { q1: ['A', 'B', 'C', 'D'] } },
      [R1]: {
        paperBatchId: 'b1',
        answers: [{ questionId: 'q1', answer: 'B' }],
      },
    });
    await run(docs, ['Reaction 1', 'Reaction 2']);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('Reaction 2');
    // The stub keeps its letters so later scans follow the quiz.
    expect((docs[BATCH].choiceOrder as Doc).q1).toEqual(['A', 'B', 'C', 'D']);
  });

  it('maps a stub recorded out of order when the question has fewer choices', async () => {
    const docs = seed({
      [BATCH]: { quizId: 'quiz', choiceOrder: { q1: ['C', 'A', 'B'] } },
      [R1]: {
        paperBatchId: 'b1',
        answers: [{ questionId: 'q1', answer: 'A' }],
      },
    });
    await run(docs, ['Reaction 1', 'Reaction 2']);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('Reaction 2');
  });

  it('follows a second reword on a stub batch by slot', async () => {
    const docs = seed({
      [BATCH]: { quizId: 'quiz', choiceOrder: { q1: ['A', 'B', 'C'] } },
      [R1]: {
        paperBatchId: 'b1',
        answers: [{ questionId: 'q1', answer: 'B' }],
      },
    });
    await run(docs, ['liver', 'mouth', 'stomach']);
    await run(docs, ['liver', 'the mouth', 'stomach']);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('the mouth');
  });

  it('recovers an answer left by a run that stopped before the batch moved', async () => {
    const docs = seed({
      [R1]: {
        paperBatchId: 'b1',
        answers: [{ questionId: 'q1', answer: 'interim', paperSlot: 1 }],
      },
    });
    await run(docs, ['same', 'lower', 'higher']);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('lower');
  });

  it('keeps a corrected answer whose saved letter is stale', async () => {
    const docs = seed({
      [R1]: {
        paperBatchId: 'b1',
        answers: [{ questionId: 'q1', answer: 'higher', paperSlot: 1 }],
      },
    });
    await run(docs, ['same', 'lower', 'higher']);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('higher');
  });

  it('recovers that answer when the wording returns to the record', async () => {
    const docs = seed({
      [R1]: {
        paperBatchId: 'b1',
        answers: [{ questionId: 'q1', answer: 'interim', paperSlot: 1 }],
      },
    });
    await run(docs, ['same', 'a lower', 'higher']);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('a lower');
  });

  it('leaves answers alone when choices moved letters', async () => {
    const docs = seed();
    await run(docs, ['a lower', 'same', 'higher']);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('a lower');
    expect((docs[BATCH].choiceOrder as Doc).q1).toEqual([
      'same',
      'a lower',
      'higher',
    ]);
  });

  it('names the questions whose reword was refused', async () => {
    const result = await run(seed(), ['a lower', 'same', 'higher']);
    expect(result.questionsSkipped).toEqual(['q1']);
    expect(result.answersUpdated).toBe(0);
  });

  it('leaves device responses and other teachers sessions alone', async () => {
    const device = 'quiz_sessions/s1/responses/r2';
    const docs = seed({
      [device]: { answers: [{ questionId: 'q1', answer: 'a lower' }] },
      'quiz_sessions/s1': { teacherUid: 'someone-else' },
    });
    await run(docs, ['same', 'lower', 'higher']);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('a lower');
    expect((docs[device].answers as Doc[])[0].answer).toBe('a lower');
  });

  it('refuses when the feature is off', async () => {
    await expect(
      handlePaperRewordSync(
        makeDb(seed()),
        caller,
        { quizId: 'quiz', questions: [] },
        1,
        () => Promise.resolve(false)
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('refuses when paper answer sheets are off', async () => {
    const docs = seed({
      'admin_settings/paper_answer_sheets': { enabled: false },
    });
    await expect(run(docs, ['same', 'lower', 'higher'])).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect((docs[R1].answers as Doc[])[0].answer).toBe('a lower');
  });

  it('skips question ids that are not safe field names', async () => {
    const docs = seed({
      [BATCH]: {
        quizId: 'quiz',
        choiceOrder: { 'q.1': ['same', 'a lower', 'higher'] },
      },
      [R1]: {
        paperBatchId: 'b1',
        answers: [{ questionId: 'q.1', answer: 'a lower' }],
      },
    });
    const result = await handlePaperRewordSync(
      makeDb(docs),
      caller,
      {
        quizId: 'quiz',
        questions: [
          { questionId: 'q.1', choices: ['same', 'lower', 'higher'] },
        ],
      },
      1000,
      granted
    );
    expect(result.answersUpdated).toBe(0);
  });

  it('passes malformed student entries through and still updates later responses', async () => {
    const bad = 'quiz_sessions/s1/responses/r0';
    const base = seed();
    const docs: Record<string, Doc> = {};
    for (const [k, v] of Object.entries(base)) {
      if (k === R1) {
        docs[bad] = {
          paperBatchId: 'b1',
          answers: [
            null,
            7,
            'x',
            ['q1'],
            { questionId: 'q1', answer: 'interim', paperSlot: 0.5 },
            { questionId: 'q1', answer: 'interim', paperSlot: -1 },
            { questionId: 'q1', answer: 'interim', paperSlot: Number.NaN },
            { questionId: 'q1', answer: 'interim', paperSlot: 99 },
          ],
        };
      }
      docs[k] = v;
    }
    const before = docs[bad].answers;
    const result = await run(docs, ['same', 'lower', 'higher']);
    expect(result).toEqual({
      answersUpdated: 1,
      responsesUpdated: 1,
      batchesUpdated: 1,
    });
    expect(docs[bad].answers).toBe(before);
    expect((docs[R1].answers as Doc[])[0].answer).toBe('lower');
  });

  it('contains a failing response and keeps the batch record for a retry', async () => {
    const bad = 'quiz_sessions/s1/responses/r0';
    const base = seed();
    const docs: Record<string, Doc> = {};
    for (const [k, v] of Object.entries(base)) {
      if (k === R1) docs[bad] = { ...base[R1] };
      docs[k] = v;
    }
    const db = makeDb(docs) as unknown as {
      runTransaction: (fn: (tx: unknown) => Promise<number>) => Promise<number>;
    };
    const real = db.runTransaction;
    let call = 0;
    db.runTransaction = (fn) =>
      call++ === 0 ? Promise.reject(new Error('boom')) : real(fn);
    const result = await handlePaperRewordSync(
      db as unknown as Db,
      caller,
      {
        quizId: 'quiz',
        questions: [{ questionId: 'q1', choices: ['same', 'lower', 'higher'] }],
      },
      1000,
      granted
    );
    expect(result).toEqual({
      answersUpdated: 1,
      responsesUpdated: 1,
      batchesUpdated: 0,
      responsesSkipped: 1,
    });
    expect((docs[R1].answers as Doc[])[0].answer).toBe('lower');
    expect((docs[BATCH].choiceOrder as Doc).q1).toEqual([
      'same',
      'a lower',
      'higher',
    ]);
  });

  it('refuses students', async () => {
    await expect(
      handlePaperRewordSync(
        makeDb(seed()),
        { ...caller, studentRole: true },
        { quizId: 'quiz', questions: [] },
        1,
        granted
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });
});
