import { describe, it, expect, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: () => 'ts' },
  }),
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('./classlinkShared', () => ({ ALLOWED_ORIGINS: [] }));
vi.mock('./googleOAuth', () => ({ refreshGoogleAccessTokenForUid: vi.fn() }));
vi.mock('./quizMediaArchive', () => ({
  archiveQuizArtifactCore: vi.fn(),
  buildDefaultArchiveDeps: vi.fn(),
  QUIZ_MEDIA_ARCHIVE_SECRETS: [],
  QUIZ_MEDIA_GOOGLE_SECRETS: [],
  isQuizMediaResponseGranted: vi.fn(),
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentCreated: (_opts: unknown, handler: unknown) => handler,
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

import {
  handleApplyPaperNewerScan,
  handleGetPaperWrittenCrop,
  handleSetPaperBubbleAnswer,
  handleTranscribePaperBlank,
  handleUpdatePaperTranscript,
  isTeacherCropPath,
  type Caller,
  type PaperWrittenDeps,
} from './paperWrittenCallables';
import {
  resolveServerResultsVisibility,
  studentMaySeeHandwriting,
} from './quizResultsVisibilityServer';

const NOW = Date.parse('2026-09-25T15:00:00Z');
const SESSION = 'quiz_sessions/s1';
const RESPONSE = `${SESSION}/responses/r1`;
const GRADE = `${SESSION}/grades/r1`;
const PRIV = (q: string) => `${RESPONSE}/paperPrivate/${q}`;
const JOBS = 'users/t1/paper_transcription_jobs';
const crop = (q: string, scan = 'scan1') =>
  `paper_written_crops/t1/${scan}/3/${q}.webp`;

const TEACHER: Caller = { uid: 't1', anonymous: false, studentRole: false };
const OTHER_TEACHER: Caller = {
  uid: 't2',
  anonymous: false,
  studentRole: false,
};
const STUDENT: Caller = { uid: 'p1', anonymous: false, studentRole: true };
const OTHER_STUDENT: Caller = {
  uid: 'p2',
  anonymous: false,
  studentRole: true,
};

function written(
  q: string,
  transcript: 'pending' | 'blank' | 'done',
  scan = 'scan1',
  answer = ''
) {
  return {
    questionId: q,
    answer,
    status: 'submitted',
    paperScanId: scan,
    paperTranscript: transcript,
    artifacts: [
      {
        id: `hw_${scan}_${q}`,
        slot: 'primary',
        kind: 'handwriting',
        storagePath: crop(q, scan),
        mimeType: 'image/webp',
        uploadState: 'uploaded',
      },
    ],
  };
}

function job(
  scan: string,
  page: number,
  attempt: number,
  status: string,
  boxes: string[],
  extra: StubData = {}
): StubData {
  return {
    sessionId: 's1',
    responseKey: 'r1',
    scanId: scan,
    page,
    boxes: boxes.map((q) => ({ questionId: q, storagePath: crop(q, scan) })),
    status,
    attempt,
    charged: false,
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  };
}

function seed(
  overrides: Record<string, StubData> = {}
): Record<string, StubData> {
  return {
    [SESSION]: {
      teacherUid: 't1',
      scoreVisibility: 'score-and-responses',
      writtenReturnMode: 'handwriting',
    },
    [RESPONSE]: {
      studentUid: 'p1',
      paperSeat: 3,
      answers: [
        { questionId: 'm1', answer: 'B', status: 'submitted' },
        written('q1', 'done', 'scan1', '<p>old</p>'),
        written('q2', 'blank'),
        { questionId: 'f1', answer: '<p>typed</p>', status: 'submitted' },
      ],
    },
    [PRIV('q1')]: {
      scanId: 'scan1',
      status: 'done',
      rawTranscript: 'old',
      attempts: 1,
      charged: true,
      updatedAt: 1,
    },
    [PRIV('q2')]: {
      scanId: 'scan1',
      status: 'blank',
      attempts: 0,
      charged: false,
      updatedAt: 1,
    },
    [`${JOBS}/scan1_3_1_0`]: job('scan1', 1, 0, 'done', ['q1', 'q2']),
    ...overrides,
  };
}

function hideResponsesInTransactions(
  stub: ReturnType<typeof makeStubFirestore>
) {
  const run = stub.db.runTransaction.bind(stub.db);
  stub.db.runTransaction = ((fn: Parameters<typeof run>[0]) => {
    stub.store.set(SESSION, {
      ...stub.get(SESSION),
      scoreVisibility: 'score-only',
    });
    return run(fn);
  }) as typeof run;
}

function makeDeps(
  store: Record<string, StubData>,
  objects: Record<string, { bytes: string; contentType?: string }> = {},
  drive: Record<string, string> = {}
) {
  const stub = makeStubFirestore(store);
  const deps: PaperWrittenDeps = {
    db: stub.db as unknown as Firestore,
    now: () => NOW,
    readObject: vi.fn((path: string) => {
      const o = objects[path];
      return Promise.resolve(
        o ? { data: Buffer.from(o.bytes), contentType: o.contentType } : null
      );
    }),
    statObject: vi.fn((path: string) => {
      const o = objects[path];
      return Promise.resolve(
        o ? { contentType: o.contentType, size: o.bytes.length } : null
      );
    }),
    getAccessToken: vi.fn(() => Promise.resolve('tok')),
    downloadDriveFile: vi.fn((_t: string, id: string) =>
      drive[id]
        ? Promise.resolve(Buffer.from(drive[id]))
        : Promise.reject(new Error('404'))
    ),
  };
  return { stub, deps };
}

const b64 = (s: string) => Buffer.from(s).toString('base64');
const target = { sessionId: 's1', responseKey: 'r1', questionId: 'q1' };

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toMatchObject({ code });
}

describe('isTeacherCropPath', () => {
  it('accepts only the caller prefix with the full shape', () => {
    expect(isTeacherCropPath(crop('q1'), 't1')).toBe(true);
    expect(isTeacherCropPath(crop('q1'), 't2')).toBe(false);
    expect(
      isTeacherCropPath('paper_written_crops/t1/scan1/q1.webp', 't1')
    ).toBe(false);
    expect(isTeacherCropPath('paper_written_crops/t1/../3/q1.webp', 't1')).toBe(
      false
    );
    expect(isTeacherCropPath('other/t1/scan1/3/q1.webp', 't1')).toBe(false);
  });
});

describe('resolveServerResultsVisibility', () => {
  const session = { scoreVisibility: 'score-and-responses' };
  it('follows the class without an override', () => {
    expect(resolveServerResultsVisibility(session, {}, NOW).visibility).toBe(
      'score-and-responses'
    );
  });
  it('lets an unexpired override win and an expired one lapse', () => {
    const hidden = { resultsOverride: { mode: 'hidden', publishedAt: 1 } };
    expect(
      resolveServerResultsVisibility(session, hidden, NOW).visibility
    ).toBe('none');
    const expired = {
      resultsOverride: { mode: 'hidden', publishedAt: 1, expiresAt: NOW - 1 },
    };
    expect(
      resolveServerResultsVisibility(session, expired, NOW).visibility
    ).toBe('score-and-responses');
    const shown = {
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-only',
        publishedAt: 1,
      },
    };
    expect(
      resolveServerResultsVisibility({ scoreVisibility: 'none' }, shown, NOW)
        .visibility
    ).toBe('score-only');
  });
  it('fails closed on unknown values', () => {
    expect(
      resolveServerResultsVisibility({ scoreVisibility: 'all' }, {}, NOW)
        .visibility
    ).toBe('none');
  });
  it('needs responses and a handwriting mode', () => {
    expect(studentMaySeeHandwriting(session, {}, NOW)).toBe(true);
    expect(
      studentMaySeeHandwriting(
        { ...session, writtenReturnMode: 'typed' },
        {},
        NOW
      )
    ).toBe(false);
    expect(
      studentMaySeeHandwriting(
        { ...session, writtenReturnMode: 'both' },
        {},
        NOW
      )
    ).toBe(true);
    expect(
      studentMaySeeHandwriting({ scoreVisibility: 'score-only' }, {}, NOW)
    ).toBe(false);
  });
});

describe('getPaperWrittenCropV1', () => {
  const objects = { [crop('q1')]: { bytes: 'img', contentType: 'image/png' } };

  it('serves the owning teacher the Storage copy', async () => {
    const { deps } = makeDeps(seed(), objects);
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, target)
    ).resolves.toEqual({
      status: 'ready',
      mimeType: 'image/png',
      data: b64('img'),
      source: 'storage',
    });
  });

  it('denies another teacher', async () => {
    const { deps } = makeDeps(seed(), objects);
    await expectCode(
      handleGetPaperWrittenCrop(deps, OTHER_TEACHER, target),
      'permission-denied'
    );
  });

  it('requires sign-in', async () => {
    const { deps } = makeDeps(seed(), objects);
    await expectCode(
      handleGetPaperWrittenCrop(deps, null, target),
      'unauthenticated'
    );
  });

  it('falls back to the archived Drive copy once Storage is cleared', async () => {
    const store = seed();
    store[RESPONSE] = {
      ...store[RESPONSE],
      artifactArchive: {
        hw_scan1_q1: { archiveStatus: 'archived', driveFileId: 'd1' },
      },
    };
    const { deps } = makeDeps(store, {}, { d1: 'drive-img' });
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, target)
    ).resolves.toEqual({
      status: 'ready',
      mimeType: 'image/webp',
      data: b64('drive-img'),
      source: 'drive',
    });
    expect(deps.getAccessToken).toHaveBeenCalledWith('t1');
  });

  it('never serves a Drive copy archived from another crop', async () => {
    const store = seed();
    store[RESPONSE] = {
      ...store[RESPONSE],
      artifactArchive: {
        hw_scan1_q1: {
          archiveStatus: 'archived',
          driveFileId: 'd1',
          sourcePath: 'paper_written_crops/t1/scan1/4/q1.webp',
        },
      },
    };
    const { deps } = makeDeps(store, {}, { d1: 'victim-img' });
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, target)
    ).resolves.toEqual({ status: 'not-available', reason: 'missing' });
    expect(deps.getAccessToken).not.toHaveBeenCalled();
  });

  it('reports a deleted crop without reading anything', async () => {
    const store = seed();
    store[RESPONSE] = {
      ...store[RESPONSE],
      artifactArchive: { hw_scan1_q1: { archiveStatus: 'deleted' } },
    };
    const { deps } = makeDeps(store, objects);
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, target)
    ).resolves.toEqual({ status: 'not-available', reason: 'deleted' });
    expect(deps.readObject).not.toHaveBeenCalled();
  });

  it('reports no crop for a typed answer', async () => {
    const { deps } = makeDeps(seed(), objects);
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, { ...target, questionId: 'f1' })
    ).resolves.toEqual({ status: 'not-available', reason: 'no-crop' });
  });

  it('serves the student their own crop when responses are published', async () => {
    const { deps } = makeDeps(seed(), objects);
    await expect(
      handleGetPaperWrittenCrop(deps, STUDENT, target)
    ).resolves.toMatchObject({ status: 'ready' });
  });

  describe('class gate on student tokens', () => {
    const inClass = (classIds: string[], extra: StubData = {}): Caller => ({
      ...STUDENT,
      claims: { studentRole: true, classIds, ...extra },
    });
    const targeted = () =>
      seed({
        [SESSION]: {
          ...seed()[SESSION],
          classIds: ['c1'],
        },
      });

    it('serves a student token that holds a targeted class', async () => {
      const { deps } = makeDeps(targeted(), objects);
      await expect(
        handleGetPaperWrittenCrop(deps, inClass(['c1', 'c2']), target)
      ).resolves.toMatchObject({ status: 'ready' });
    });

    it('SECURITY: refuses a student token for another class', async () => {
      const { deps } = makeDeps(targeted(), objects);
      await expectCode(
        handleGetPaperWrittenCrop(deps, inClass(['c9']), target),
        'permission-denied'
      );
      expect(deps.readObject).not.toHaveBeenCalled();
    });

    it('SECURITY: refuses a PIN token proven for another session', async () => {
      const { deps } = makeDeps(targeted(), objects);
      await expectCode(
        handleGetPaperWrittenCrop(
          deps,
          inClass(['c1'], { pinLogin: true, pinSessionId: 's9' }),
          target
        ),
        'permission-denied'
      );
    });

    it('serves a student token in a legacy classId-only session', async () => {
      const store = seed({ [SESSION]: { ...seed()[SESSION], classId: 'c1' } });
      const { deps } = makeDeps(store, objects);
      await expect(
        handleGetPaperWrittenCrop(deps, inClass(['c1']), target)
      ).resolves.toMatchObject({ status: 'ready' });
    });

    it('SECURITY: refuses another class in a legacy classId-only session', async () => {
      const store = seed({ [SESSION]: { ...seed()[SESSION], classId: 'c1' } });
      const { deps } = makeDeps(store, objects);
      await expectCode(
        handleGetPaperWrittenCrop(deps, inClass(['c9']), target),
        'permission-denied'
      );
      expect(deps.readObject).not.toHaveBeenCalled();
    });

    it('serves a PIN token proven for this session', async () => {
      const { deps } = makeDeps(targeted(), objects);
      await expect(
        handleGetPaperWrittenCrop(
          deps,
          inClass(['c1'], { pinLogin: true, pinSessionId: 's1' }),
          target
        )
      ).resolves.toMatchObject({ status: 'ready' });
    });
  });

  it("refuses a student's answer pointed at a classmate's crop", async () => {
    const store = seed();
    const res = store[RESPONSE] as { answers: StubData[] };
    store[RESPONSE] = {
      ...store[RESPONSE],
      answers: res.answers.map((a) =>
        a.questionId === 'q1'
          ? {
              ...a,
              artifacts: [
                {
                  id: 'hw_scan1_q1',
                  kind: 'handwriting',
                  storagePath: 'paper_written_crops/t1/scan1/4/q1.webp',
                },
              ],
            }
          : a
      ),
    };
    const { deps } = makeDeps(store, {
      'paper_written_crops/t1/scan1/4/q1.webp': { bytes: 'other' },
    });
    await expect(
      handleGetPaperWrittenCrop(deps, STUDENT, target)
    ).resolves.toEqual({ status: 'not-available', reason: 'no-crop' });
  });

  it.each([
    ['another seat', { storagePath: 'paper_written_crops/t1/scan1/4/q1.webp' }],
    ['another scan', { storagePath: 'paper_written_crops/t1/scan9/3/q1.webp' }],
    [
      'another question',
      { storagePath: 'paper_written_crops/t1/scan1/3/q2.webp' },
    ],
    ['a different artifact id', { id: 'hw_scan9_q1' }],
  ])(
    "SECURITY: shows the teacher no crop when a student's answer names %s",
    async (_label, forged) => {
      const store = seed();
      const res = store[RESPONSE] as { answers: StubData[] };
      store[RESPONSE] = {
        ...store[RESPONSE],
        answers: res.answers.map((a) =>
          a.questionId === 'q1'
            ? {
                ...a,
                artifacts: [
                  {
                    id: 'hw_scan1_q1',
                    kind: 'handwriting',
                    storagePath: crop('q1'),
                    ...forged,
                  },
                ],
              }
            : a
        ),
      };
      const { deps } = makeDeps(store, {
        ...objects,
        'paper_written_crops/t1/scan1/4/q1.webp': { bytes: 'other' },
        'paper_written_crops/t1/scan9/3/q1.webp': { bytes: 'other' },
        'paper_written_crops/t1/scan1/3/q2.webp': { bytes: 'other' },
      });
      await expect(
        handleGetPaperWrittenCrop(deps, TEACHER, target)
      ).resolves.toEqual({ status: 'not-available', reason: 'no-crop' });
      expect(deps.readObject).not.toHaveBeenCalled();
    }
  );

  it('shows the teacher no crop when the private record names no scan', async () => {
    const store = seed();
    delete store[PRIV('q1')];
    const { deps } = makeDeps(store, objects);
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, target)
    ).resolves.toEqual({ status: 'not-available', reason: 'no-crop' });
  });

  it('denies another student', async () => {
    const { deps } = makeDeps(seed(), objects);
    await expectCode(
      handleGetPaperWrittenCrop(deps, OTHER_STUDENT, target),
      'permission-denied'
    );
  });

  it.each([
    ['nothing published', { scoreVisibility: 'none' }, {}],
    ['score only', { scoreVisibility: 'score-only' }, {}],
    ['typed return mode', { writtenReturnMode: 'typed' }, {}],
    [
      'a per-student hidden override',
      {},
      { resultsOverride: { mode: 'hidden', publishedAt: 1 } },
    ],
  ])('denies the student at %s', async (_label, session, response) => {
    const store = seed();
    store[SESSION] = { ...store[SESSION], ...session };
    store[RESPONSE] = { ...store[RESPONSE], ...response };
    const { deps } = makeDeps(store, objects);
    await expectCode(
      handleGetPaperWrittenCrop(deps, STUDENT, target),
      'permission-denied'
    );
  });

  it('lets a per-student shown override open the crop before the class publish', async () => {
    const store = seed();
    store[SESSION] = { ...store[SESSION], scoreVisibility: 'none' };
    store[RESPONSE] = {
      ...store[RESPONSE],
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-and-responses',
        publishedAt: 1,
      },
    };
    const { deps } = makeDeps(store, objects);
    await expect(
      handleGetPaperWrittenCrop(deps, STUDENT, target)
    ).resolves.toMatchObject({ status: 'ready' });
  });

  it('never gives a student the newer scan', async () => {
    const { deps } = makeDeps(seed(), objects);
    await expectCode(
      handleGetPaperWrittenCrop(deps, STUDENT, { ...target, scan: 'newer' }),
      'permission-denied'
    );
  });

  it('serves the teacher the newer scan crop', async () => {
    const store = seed();
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      newerScan: { scanId: 'scan2', page: 1, state: 'ink' },
    };
    const { deps } = makeDeps(store, {
      [crop('q1', 'scan2')]: { bytes: 'new', contentType: 'image/webp' },
    });
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, { ...target, scan: 'newer' })
    ).resolves.toMatchObject({ status: 'ready', data: b64('new') });
  });

  it('reads an owner storage path directly and refuses anyone else', async () => {
    const { deps } = makeDeps(seed(), objects);
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, { storagePath: crop('q1') })
    ).resolves.toMatchObject({ status: 'ready' });
    await expectCode(
      handleGetPaperWrittenCrop(deps, OTHER_TEACHER, {
        storagePath: crop('q1'),
      }),
      'permission-denied'
    );
    await expectCode(
      handleGetPaperWrittenCrop(
        deps,
        { uid: 't1', anonymous: true, studentRole: false },
        { storagePath: crop('q1') }
      ),
      'permission-denied'
    );
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, { storagePath: crop('zz') })
    ).resolves.toEqual({ status: 'not-available', reason: 'missing' });
  });
});

describe('setPaperBubbleAnswerV1', () => {
  const paper = (extra: StubData = {}) =>
    seed({
      [RESPONSE]: {
        ...seed()[RESPONSE],
        paperBatchId: 'b1',
        ...extra,
      },
    });
  const bubble = { ...target, questionId: 'm1' };

  it("replaces the bubbled answer with the teacher's pick", async () => {
    const { deps, stub } = makeDeps(paper());
    await expect(
      handleSetPaperBubbleAnswer(deps, TEACHER, { ...bubble, answer: 'C' })
    ).resolves.toEqual({ answer: 'C' });
    const answers = stub.get(RESPONSE)?.answers as Array<StubData>;
    expect(answers[0]).toEqual({
      questionId: 'm1',
      answer: 'C',
      status: 'submitted',
      paperBubbleEditedAt: NOW,
    });
    expect(answers[1]).toMatchObject({ questionId: 'q1' });
  });

  it('drops a published verdict from the changed answer', async () => {
    const base = seed()[RESPONSE];
    const answers = (base.answers as StubData[]).map((a, i) =>
      i === 0
        ? {
            ...a,
            isCorrect: true,
            earnedPoints: 1,
            possiblePoints: 1,
            rightPicks: ['A'],
          }
        : a
    );
    const { deps, stub } = makeDeps(paper({ answers }));
    await handleSetPaperBubbleAnswer(deps, TEACHER, { ...bubble, answer: 'C' });
    const saved = stub.get(RESPONSE)?.answers as Array<StubData>;
    expect(saved[0]).not.toHaveProperty('isCorrect');
    expect(saved[0]).not.toHaveProperty('earnedPoints');
    expect(saved[0]).not.toHaveProperty('rightPicks');
  });

  it('drops the changed verdict from the grade doc too', async () => {
    const base = seed()[RESPONSE];
    const answers = (base.answers as StubData[]).map((a, i) =>
      i === 0 ? { ...a, isCorrect: true } : a
    );
    const { deps, stub } = makeDeps(
      paper({ answers, status: 'completed', score: 80, completedAttempts: 1 })
    );
    await handleSetPaperBubbleAnswer(deps, TEACHER, { ...bubble, answer: 'C' });
    expect(stub.get(GRADE)).toEqual({
      score: 80,
      attempt: 1,
      updatedAt: NOW,
    });
  });

  it('uses the visibility the session has when the grade doc is written', async () => {
    const base = seed()[RESPONSE];
    const answers = (base.answers as StubData[]).map((a) => ({
      ...a,
      isCorrect: true,
    }));
    const { deps, stub } = makeDeps(
      paper({ answers, status: 'completed', score: 80, completedAttempts: 1 })
    );
    hideResponsesInTransactions(stub);
    await handleSetPaperBubbleAnswer(deps, TEACHER, { ...bubble, answer: 'C' });
    expect(stub.get(GRADE)).toEqual({ score: 80, attempt: 1, updatedAt: NOW });
  });

  it('writes no grade doc when the answer had no verdict', async () => {
    const { deps, stub } = makeDeps(paper());
    await handleSetPaperBubbleAnswer(deps, TEACHER, { ...bubble, answer: 'C' });
    expect(stub.get(GRADE)).toBeUndefined();
  });

  it('records a cleared bubble as blank', async () => {
    const { deps, stub } = makeDeps(paper());
    await handleSetPaperBubbleAnswer(deps, TEACHER, { ...bubble, answer: '' });
    const answers = stub.get(RESPONSE)?.answers as Array<StubData>;
    expect(answers[0]).toMatchObject({ answer: '', unresponded: 'passed' });
  });

  it('refuses another teacher, a written answer and an online response', async () => {
    const { deps } = makeDeps(paper());
    await expect(
      handleSetPaperBubbleAnswer(deps, OTHER_TEACHER, {
        ...bubble,
        answer: 'C',
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleSetPaperBubbleAnswer(deps, TEACHER, { ...target, answer: 'C' })
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    const online = makeDeps(seed());
    await expect(
      handleSetPaperBubbleAnswer(online.deps, TEACHER, {
        ...bubble,
        answer: 'C',
      })
    ).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});

describe('updatePaperTranscriptV1', () => {
  it('writes the escaped transcript and records the edit', async () => {
    const { deps, stub } = makeDeps(seed());
    await expect(
      handleUpdatePaperTranscript(deps, TEACHER, {
        ...target,
        text: 'New <b>text</b>\n\nSecond',
      })
    ).resolves.toEqual({
      answer: '<p>New &lt;b&gt;text&lt;/b&gt;</p><p>Second</p>',
      snapshotRewritten: false,
    });
    const answers = stub.get(RESPONSE)?.answers as Array<StubData>;
    expect(answers[1]).toMatchObject({
      answer: '<p>New &lt;b&gt;text&lt;/b&gt;</p><p>Second</p>',
      paperTranscript: 'done',
    });
    expect(stub.get(PRIV('q1'))).toMatchObject({
      status: 'done',
      rawTranscript: 'old',
      editedBy: 't1',
      editedAt: NOW,
    });
  });

  it('re-scores a response a new scan cleared', async () => {
    const store = seed({
      [`${JOBS}/scan1_3_1_0`]: job('scan1', 1, 0, 'done', [], {
        boxes: [{ questionId: 'q1', storagePath: crop('q1'), blanks: 1 }],
      }),
      'users/t1/quiz_assignments/s1/key/answers': {
        questions: [
          {
            id: 'm1',
            type: 'MC',
            points: 1,
            correctAnswer: 'B',
            incorrectAnswers: ['A'],
          },
          { id: 'q1', type: 'FIB', points: 1, correctAnswer: 'cell' },
          { id: 'q2', type: 'FIB', points: 2, correctAnswer: 'wall' },
        ],
      },
    });
    store[RESPONSE] = {
      ...store[RESPONSE],
      status: 'completed',
      score: null,
      scoreClearedBy: 'newScan',
    };
    const { deps, stub } = makeDeps(store);
    await handleUpdatePaperTranscript(deps, TEACHER, {
      ...target,
      text: 'cell',
    });
    expect(stub.get(RESPONSE)).toMatchObject({
      score: 50,
      scoreClearedBy: null,
    });
    expect(stub.get(GRADE)).toMatchObject({ score: 50 });
  });

  it('stores a fill-in-the-blank edit as one answer per blank', async () => {
    const store = seed({
      [`${JOBS}/scan1_3_1_0`]: job('scan1', 1, 0, 'done', [], {
        boxes: [
          { questionId: 'q1', storagePath: crop('q1'), blanks: 2 },
          { questionId: 'q2', storagePath: crop('q2') },
        ],
      }),
    });
    const { deps, stub } = makeDeps(store);
    await expect(
      handleUpdatePaperTranscript(deps, TEACHER, {
        ...target,
        text: ' cell \n\n wall ',
      })
    ).resolves.toEqual({ answer: 'cell\u001Fwall', snapshotRewritten: false });
    const answers = stub.get(RESPONSE)?.answers as Array<StubData>;
    expect(answers[1]).toMatchObject({
      answer: 'cell\u001Fwall',
      paperTranscript: 'done',
    });
  });

  it('keeps a multi-blank answer per blank when its job is gone', async () => {
    const store = seed();
    store[RESPONSE] = {
      ...store[RESPONSE],
      answers: [
        { questionId: 'm1', answer: 'B', status: 'submitted' },
        written('q1', 'done', 'scan1', 'cell\u001Fwall'),
      ],
    };
    delete store[`${JOBS}/scan1_3_1_0`];
    const { deps } = makeDeps(store);
    await expect(
      handleUpdatePaperTranscript(deps, TEACHER, {
        ...target,
        text: '[empty]\nwall',
      })
    ).resolves.toMatchObject({ answer: '\u001Fwall' });
  });

  it('asks for confirmation before replacing graded text', async () => {
    const store = seed();
    store[RESPONSE] = {
      ...store[RESPONSE],
      grading: {
        q1: {
          pointsAwarded: 2,
          overallComment: 'Good',
          rubricScores: [{ criterionId: 'c', levelId: 'l' }],
          gradingSnapshot: '<p>old</p>',
          annotations: [{ id: 'a', from: 0, to: 2 }],
          gradedBy: 't1',
        },
        q9: { pointsAwarded: 1, gradedBy: 't1' },
      },
    };
    const { deps, stub } = makeDeps(store);
    await expect(
      handleUpdatePaperTranscript(deps, TEACHER, { ...target, text: 'fixed' })
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'confirm-snapshot-rewrite' },
    });
    await expect(
      handleUpdatePaperTranscript(deps, TEACHER, {
        ...target,
        text: 'fixed',
        confirmSnapshotRewrite: true,
      })
    ).resolves.toEqual({ answer: '<p>fixed</p>', snapshotRewritten: true });
    const grading = stub.get(RESPONSE)?.grading as Record<string, StubData>;
    expect(grading.q1).toEqual({
      pointsAwarded: 2,
      overallComment: 'Good',
      rubricScores: [{ criterionId: 'c', levelId: 'l' }],
      gradingSnapshot: '<p>fixed</p>',
      gradedBy: 't1',
    });
    expect(grading.q9).toEqual({ pointsAwarded: 1, gradedBy: 't1' });
    expect(stub.get(GRADE)).toMatchObject({ attempt: 0, updatedAt: NOW });
    expect(stub.get(GRADE)).not.toHaveProperty('grading');
  });

  it('copies the rewritten grade into the grade doc where responses are shown', async () => {
    const store = seed();
    store[RESPONSE] = {
      ...store[RESPONSE],
      status: 'completed',
      completedAttempts: 2,
      grading: {
        q1: { pointsAwarded: 2, gradingSnapshot: '<p>old</p>', gradedBy: 't1' },
      },
    };
    const { deps, stub } = makeDeps(store);
    await handleUpdatePaperTranscript(deps, TEACHER, {
      ...target,
      text: 'fixed',
      confirmSnapshotRewrite: true,
    });
    expect(stub.get(GRADE)).toEqual({
      grading: stub.get(RESPONSE)?.grading,
      attempt: 2,
      updatedAt: NOW,
    });
  });

  it('uses the visibility the session has when the transcript grade is written', async () => {
    const store = seed();
    store[RESPONSE] = {
      ...store[RESPONSE],
      status: 'completed',
      completedAttempts: 2,
      grading: {
        q1: { pointsAwarded: 2, gradingSnapshot: '<p>old</p>', gradedBy: 't1' },
      },
    };
    const { deps, stub } = makeDeps(store);
    hideResponsesInTransactions(stub);
    await handleUpdatePaperTranscript(deps, TEACHER, {
      ...target,
      text: 'fixed',
      confirmSnapshotRewrite: true,
    });
    expect(stub.get(GRADE)).toEqual({ attempt: 2, updatedAt: NOW });
  });

  it('refuses typed answers, other teachers and students', async () => {
    const { deps } = makeDeps(seed());
    await expectCode(
      handleUpdatePaperTranscript(deps, TEACHER, {
        ...target,
        questionId: 'f1',
        text: 'x',
      }),
      'failed-precondition'
    );
    await expectCode(
      handleUpdatePaperTranscript(deps, OTHER_TEACHER, {
        ...target,
        text: 'x',
      }),
      'permission-denied'
    );
    await expectCode(
      handleUpdatePaperTranscript(deps, STUDENT, { ...target, text: 'x' }),
      'permission-denied'
    );
  });

  it('aborts when a rescan replaced the answer', async () => {
    const { deps } = makeDeps(seed());
    await expectCode(
      handleUpdatePaperTranscript(deps, TEACHER, {
        ...target,
        text: 'x',
        expectedScanId: 'scan0',
      }),
      'aborted'
    );
  });
});

describe('applyPaperNewerScanV1', () => {
  function newerSeed(extra: Record<string, StubData> = {}) {
    const store = seed(extra);
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      editedBy: 't1',
      editedAt: 5,
      newerScan: { scanId: 'scan2', page: 1, state: 'ink' },
    };
    store[RESPONSE] = {
      ...store[RESPONSE],
      grading: {
        q1: {
          pointsAwarded: 2,
          gradingSnapshot: '<p>old</p>',
          annotations: [{ id: 'a', from: 0, to: 1 }],
          gradedBy: 't1',
        },
      },
    };
    return store;
  }
  const scan2Crop = {
    [crop('q1', 'scan2')]: { bytes: 'n', contentType: 'image/png' },
  };

  it('swaps the answer to the new scan and queues its page', async () => {
    const { deps, stub } = makeDeps(newerSeed(), scan2Crop);
    await expect(
      handleApplyPaperNewerScan(deps, TEACHER, target)
    ).resolves.toEqual({
      scanId: 'scan2',
      paperTranscript: 'pending',
      jobId: 'scan2_3_1_0',
    });
    const answers = stub.get(RESPONSE)?.answers as Array<StubData>;
    expect(answers[1]).toMatchObject({
      answer: '',
      paperScanId: 'scan2',
      paperTranscript: 'pending',
      artifacts: [
        {
          id: 'hw_scan2_q1',
          kind: 'handwriting',
          storagePath: crop('q1', 'scan2'),
          mimeType: 'image/png',
        },
      ],
    });
    expect(stub.get(PRIV('q1'))).toEqual({
      scanId: 'scan2',
      seat: 3,
      status: 'pending',
      attempts: 0,
      charged: false,
      updatedAt: NOW,
    });
    const grading = stub.get(RESPONSE)?.grading as Record<string, StubData>;
    expect(grading.q1).toEqual({ pointsAwarded: 2, gradedBy: 't1' });
    expect(stub.get(GRADE)).toEqual({ attempt: 0, updatedAt: NOW });
    expect(stub.get(`${JOBS}/scan2_3_1_0`)).toMatchObject({
      status: 'queued',
      attempt: 0,
      boxes: [{ questionId: 'q1', storagePath: crop('q1', 'scan2') }],
    });
  });

  it('uses the visibility the session has when the new scan clears the grade', async () => {
    const store = newerSeed();
    store[RESPONSE] = {
      ...store[RESPONSE],
      status: 'completed',
      completedAttempts: 1,
    };
    const shown = makeDeps(structuredClone(store), scan2Crop);
    await handleApplyPaperNewerScan(shown.deps, TEACHER, target);
    expect(shown.stub.get(GRADE)).toHaveProperty('grading');
    const { deps, stub } = makeDeps(store, scan2Crop);
    hideResponsesInTransactions(stub);
    await handleApplyPaperNewerScan(deps, TEACHER, target);
    expect(stub.get(GRADE)).toEqual({ attempt: 1, updatedAt: NOW });
  });

  it('carries the newer crop size onto the picture', async () => {
    const store = newerSeed();
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      newerScan: {
        scanId: 'scan2',
        page: 1,
        state: 'ink',
        cropSize: { width: 1087, height: 260 },
      },
    };
    const { deps, stub } = makeDeps(store, scan2Crop);
    await handleApplyPaperNewerScan(deps, TEACHER, target);
    const answers = stub.get(RESPONSE)?.answers as Array<StubData>;
    expect((answers[1].artifacts as StubData[])[0]).toMatchObject({
      id: 'hw_scan2_q1',
      width: 1087,
      height: 260,
    });
  });

  it('carries a fill-in-the-blank box blank count into the new job', async () => {
    const store = newerSeed();
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      newerScan: { scanId: 'scan2', page: 1, state: 'ink', blanks: 3 },
    };
    const { deps, stub } = makeDeps(store, scan2Crop);
    await handleApplyPaperNewerScan(deps, TEACHER, target);
    expect(stub.get(`${JOBS}/scan2_3_1_0`)?.boxes).toEqual([
      { questionId: 'q1', storagePath: crop('q1', 'scan2'), blanks: 3 },
    ]);
  });

  it('clears the old mark on a fill-in-the-blank box', async () => {
    const store = newerSeed();
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      newerScan: { scanId: 'scan2', page: 1, state: 'ink', blanks: 2 },
    };
    store[RESPONSE] = {
      ...store[RESPONSE],
      status: 'completed',
      completedAttempts: 1,
      answers: (store[RESPONSE]?.answers as StubData[]).map((a) =>
        a.questionId === 'q1'
          ? { ...a, isCorrect: true, earnedPoints: 2, possiblePoints: 2 }
          : a
      ),
      grading: {
        q1: { pointsAwarded: 2, gradedBy: 't1' },
        q2: { pointsAwarded: 1, gradedBy: 't1' },
      },
    };
    const { deps, stub } = makeDeps(store, scan2Crop);
    await handleApplyPaperNewerScan(deps, TEACHER, target);
    const answer = (stub.get(RESPONSE)?.answers as StubData[])[1];
    expect(answer).not.toHaveProperty('isCorrect');
    expect(answer).not.toHaveProperty('earnedPoints');
    expect(answer).not.toHaveProperty('possiblePoints');
    expect(stub.get(RESPONSE)?.grading).toEqual({
      q2: { pointsAwarded: 1, gradedBy: 't1' },
    });
    expect(stub.get(GRADE)).toMatchObject({
      grading: { q2: { pointsAwarded: 1, gradedBy: 't1' } },
    });
    expect(stub.get(GRADE)?.grading).not.toHaveProperty('q1');
  });

  it('marks a score the new scan cleared', async () => {
    const store = newerSeed();
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      newerScan: { scanId: 'scan2', page: 1, state: 'ink', blanks: 1 },
    };
    store[RESPONSE] = { ...store[RESPONSE], score: 80 };
    const { deps, stub } = makeDeps(store, scan2Crop);
    await handleApplyPaperNewerScan(deps, TEACHER, target);
    expect(stub.get(RESPONSE)).toMatchObject({
      score: null,
      scoreClearedBy: 'newScan',
    });
  });

  it('rewrites the grade doc for a fill-in-the-blank box with only a verdict', async () => {
    const store = newerSeed();
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      newerScan: { scanId: 'scan2', page: 1, state: 'ink', blanks: 2 },
    };
    store[RESPONSE] = {
      ...store[RESPONSE],
      status: 'completed',
      completedAttempts: 1,
      grading: {},
      answers: (store[RESPONSE]?.answers as StubData[]).map((a) => ({
        ...a,
        answer: 'x',
        isCorrect: true,
      })),
    };
    store[GRADE] = { attempt: 1, isCorrect: { q1: true }, updatedAt: 1 };
    const { deps, stub } = makeDeps(store, scan2Crop);
    await handleApplyPaperNewerScan(deps, TEACHER, target);
    const verdicts = stub.get(GRADE)?.isCorrect as StubData;
    expect(Object.keys(verdicts).length).toBeGreaterThan(0);
    expect(verdicts).not.toHaveProperty('q1');
  });

  it('clears the stale score with a fill-in-the-blank mark', async () => {
    const store = newerSeed();
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      newerScan: { scanId: 'scan2', page: 1, state: 'ink', blanks: 2 },
    };
    store[RESPONSE] = {
      ...store[RESPONSE],
      status: 'completed',
      completedAttempts: 1,
      score: 100,
      scorePoints: { earned: 4, possible: 4, attempt: 1 },
    };
    const { deps, stub } = makeDeps(store, scan2Crop);
    await handleApplyPaperNewerScan(deps, TEACHER, target);
    expect(stub.get(RESPONSE)).toMatchObject({
      score: null,
      scorePoints: null,
    });
    expect(stub.get(GRADE)).not.toHaveProperty('score');
    expect(stub.get(GRADE)).not.toHaveProperty('scorePoints');
  });

  it('falls back to the old scan job for the blank count, capped', async () => {
    const old = job('scan1', 1, 0, 'done', ['q1', 'q2']);
    old.boxes = [
      { questionId: 'q1', storagePath: crop('q1'), blanks: 999 },
      { questionId: 'q2', storagePath: crop('q2') },
    ];
    const { deps, stub } = makeDeps(
      newerSeed({ [`${JOBS}/scan1_3_1_0`]: old }),
      scan2Crop
    );
    await handleApplyPaperNewerScan(deps, TEACHER, target);
    expect(
      (stub.get(`${JOBS}/scan2_3_1_0`)?.boxes as StubData[])[0]
    ).toMatchObject({ blanks: 50 });
  });

  it('folds into an unfinished job on the same page', async () => {
    const { deps, stub } = makeDeps(
      newerSeed({
        [`${JOBS}/scan2_3_1_0`]: job('scan2', 1, 0, 'failed', ['q3']),
      }),
      scan2Crop
    );
    await expect(
      handleApplyPaperNewerScan(deps, TEACHER, target)
    ).resolves.toMatchObject({ jobId: 'scan2_3_1_1' });
    expect(stub.get(`${JOBS}/scan2_3_1_0`)).toMatchObject({
      status: 'superseded',
      supersededBy: 'scan2_3_1_1',
    });
    expect(
      (stub.get(`${JOBS}/scan2_3_1_1`)?.boxes as StubData[]).map(
        (b) => b.questionId
      )
    ).toEqual(['q3', 'q1']);
  });

  it('waits while the page is being transcribed', async () => {
    const { deps } = makeDeps(
      newerSeed({
        [`${JOBS}/scan2_3_1_0`]: job('scan2', 1, 0, 'running', ['q3'], {
          leaseUntil: NOW + 1000,
        }),
      }),
      scan2Crop
    );
    await expectCode(
      handleApplyPaperNewerScan(deps, TEACHER, target),
      'aborted'
    );
  });

  it('returns the page a crashed run was charged before queueing it again', async () => {
    const usage = 'ai_usage/t1_paper-handwritten-responses_2026-09-25';
    const { deps, stub } = makeDeps(
      newerSeed({
        [`${JOBS}/scan2_3_1_0`]: {
          ...job('scan2', 1, 0, 'running', ['q3']),
          leaseUntil: NOW - 1,
          charged: true,
          chargedAt: NOW - 1000,
        },
        [usage]: { count: 4 },
      }),
      scan2Crop
    );
    await handleApplyPaperNewerScan(deps, TEACHER, target);
    expect(stub.get(usage)).toMatchObject({ count: 3 });
    expect(stub.get(`${JOBS}/scan2_3_1_0`)).toMatchObject({
      status: 'superseded',
      charged: false,
    });
  });

  it('needs a newer scan and its image', async () => {
    const { deps } = makeDeps(seed(), scan2Crop);
    await expectCode(
      handleApplyPaperNewerScan(deps, TEACHER, target),
      'failed-precondition'
    );
    const { deps: noImage } = makeDeps(newerSeed());
    await expectCode(
      handleApplyPaperNewerScan(noImage, TEACHER, target),
      'failed-precondition'
    );
  });

  it('is teacher only', async () => {
    const { deps } = makeDeps(newerSeed(), scan2Crop);
    await expectCode(
      handleApplyPaperNewerScan(deps, OTHER_TEACHER, target),
      'permission-denied'
    );
    await expectCode(
      handleApplyPaperNewerScan(deps, STUDENT, target),
      'permission-denied'
    );
  });
});

describe('transcribePaperBlankV1', () => {
  const blank = { ...target, questionId: 'q2' };

  it('flips a blank answer to pending and queues the next attempt', async () => {
    const { deps, stub } = makeDeps(seed());
    await expect(
      handleTranscribePaperBlank(deps, TEACHER, blank)
    ).resolves.toEqual({ jobId: 'scan1_3_1_1' });
    const answers = stub.get(RESPONSE)?.answers as Array<StubData>;
    expect(answers[2]).toMatchObject({ paperTranscript: 'pending' });
    expect(stub.get(PRIV('q2'))).toMatchObject({
      status: 'pending',
      updatedAt: NOW,
    });
    expect(stub.get(`${JOBS}/scan1_3_1_1`)).toMatchObject({
      status: 'queued',
      attempt: 1,
      boxes: [{ questionId: 'q2', storagePath: crop('q2') }],
    });
    expect(stub.get(`${JOBS}/scan1_3_1_0`)?.status).toBe('done');
  });

  it('keeps a fill-in-the-blank box blank count on the re-queued job', async () => {
    const old = job('scan1', 1, 0, 'done', ['q1', 'q2']);
    old.boxes = [
      { questionId: 'q1', storagePath: crop('q1') },
      { questionId: 'q2', storagePath: crop('q2'), blanks: 2 },
    ];
    const { deps, stub } = makeDeps(seed({ [`${JOBS}/scan1_3_1_0`]: old }));
    await handleTranscribePaperBlank(deps, TEACHER, blank);
    expect(stub.get(`${JOBS}/scan1_3_1_1`)?.boxes).toEqual([
      { questionId: 'q2', storagePath: crop('q2'), blanks: 2 },
    ]);
  });

  it('refuses a blank answer whose artifact names another seat crop', async () => {
    const store = seed();
    const answers = (store[RESPONSE].answers as StubData[]).map((a) =>
      a.questionId === 'q2'
        ? {
            ...a,
            artifacts: (a.artifacts as StubData[]).map((art) => ({
              ...art,
              storagePath: 'paper_written_crops/t1/scan1/4/q2.webp',
            })),
          }
        : a
    );
    store[RESPONSE] = { ...store[RESPONSE], answers };
    const { deps } = makeDeps(store);
    await expectCode(
      handleTranscribePaperBlank(deps, TEACHER, blank),
      'failed-precondition'
    );
  });

  it('checks the crop against the seat recorded with the scan after a re-import moved the seat', async () => {
    const store = seed();
    store[RESPONSE] = { ...store[RESPONSE], paperSeat: 4 };
    store[PRIV('q2')] = { ...store[PRIV('q2')], seat: 3 };
    const { deps } = makeDeps(store);
    await expect(
      handleTranscribePaperBlank(deps, TEACHER, blank)
    ).resolves.toEqual({ jobId: 'scan1_3_1_1' });
  });

  it('refuses an answer that is not blank', async () => {
    const { deps } = makeDeps(seed());
    await expectCode(
      handleTranscribePaperBlank(deps, TEACHER, target),
      'failed-precondition'
    );
  });

  it('is teacher only', async () => {
    const { deps } = makeDeps(seed());
    await expectCode(
      handleTranscribePaperBlank(deps, OTHER_TEACHER, blank),
      'permission-denied'
    );
    await expectCode(
      handleTranscribePaperBlank(deps, STUDENT, blank),
      'permission-denied'
    );
  });
});

describe('hybrid responses never take a seat from the student-editable crop path', () => {
  const forged = (q: string, scan = 'scan1') =>
    `paper_written_crops/t1/${scan}/4/${q}.webp`;
  function hybrid(seatFields: StubData = { paperWrittenSeat: 3 }) {
    const store = seed();
    const rest = { ...store[RESPONSE] };
    delete rest.paperSeat;
    const answers = (rest.answers as StubData[]).map((a) =>
      Array.isArray(a.artifacts)
        ? {
            ...a,
            artifacts: (a.artifacts as StubData[]).map((art) => ({
              ...art,
              storagePath: forged(a.questionId as string),
            })),
          }
        : a
    );
    store[RESPONSE] = { ...rest, ...seatFields, answers };
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      editedBy: 't1',
      editedAt: 5,
      newerScan: { scanId: 'scan2', page: 1, state: 'ink' },
    };
    return store;
  }
  const both = {
    [crop('q1', 'scan2')]: { bytes: 'own', contentType: 'image/png' },
    [forged('q1', 'scan2')]: { bytes: 'classmate', contentType: 'image/png' },
  };

  it('Use new scan queues the import-recorded seat, not the forged one', async () => {
    const { deps, stub } = makeDeps(hybrid(), both);
    await expect(
      handleApplyPaperNewerScan(deps, TEACHER, target)
    ).resolves.toMatchObject({ jobId: 'scan2_3_1_0' });
    expect(stub.get(`${JOBS}/scan2_3_1_0`)).toMatchObject({
      boxes: [{ questionId: 'q1', storagePath: crop('q1', 'scan2') }],
    });
    expect(stub.get(`${JOBS}/scan2_4_1_0`)).toBeUndefined();
    expect(stub.get(PRIV('q1'))?.seat).toBe(3);
  });

  it('Use new scan prefers the seat recorded with the newer scan', async () => {
    const store = hybrid({ paperWrittenSeat: 4 });
    store[PRIV('q1')] = {
      ...store[PRIV('q1')],
      newerScan: { scanId: 'scan2', page: 1, state: 'ink', seat: 3 },
    };
    const { deps } = makeDeps(store, both);
    await expect(
      handleApplyPaperNewerScan(deps, TEACHER, target)
    ).resolves.toMatchObject({ jobId: 'scan2_3_1_0' });
  });

  it('Use new scan refuses when no server-written seat exists', async () => {
    const { deps, stub } = makeDeps(hybrid({}), both);
    await expectCode(
      handleApplyPaperNewerScan(deps, TEACHER, target),
      'failed-precondition'
    );
    expect(stub.get(`${JOBS}/scan2_4_1_0`)).toBeUndefined();
  });

  it('the newer crop read serves the import-recorded seat', async () => {
    const { deps } = makeDeps(hybrid(), both);
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, { ...target, scan: 'newer' })
    ).resolves.toMatchObject({ status: 'ready', data: b64('own') });
  });

  it('the current crop read refuses a forged path', async () => {
    const { deps } = makeDeps(hybrid(), {
      [forged('q1')]: { bytes: 'classmate', contentType: 'image/png' },
    });
    await expect(
      handleGetPaperWrittenCrop(deps, TEACHER, target)
    ).resolves.toEqual({ status: 'not-available', reason: 'no-crop' });
  });

  it('Not blank? Transcribe refuses a forged path and accepts the real one', async () => {
    const blank = { ...target, questionId: 'q2' };
    const { deps } = makeDeps(hybrid());
    await expectCode(
      handleTranscribePaperBlank(deps, TEACHER, blank),
      'failed-precondition'
    );
    const real = hybrid();
    real[RESPONSE] = {
      ...real[RESPONSE],
      answers: (real[RESPONSE].answers as StubData[]).map((a) =>
        a.questionId === 'q2' ? written('q2', 'blank') : a
      ),
    };
    const { deps: ok } = makeDeps(real);
    await expect(
      handleTranscribePaperBlank(ok, TEACHER, blank)
    ).resolves.toEqual({ jobId: 'scan1_3_1_1' });
  });
});
