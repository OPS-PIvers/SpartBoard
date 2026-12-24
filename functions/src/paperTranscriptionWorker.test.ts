import { describe, it, expect, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: () => 'ts' },
  }),
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('./classlinkShared', () => ({ ALLOWED_ORIGINS: [] }));
vi.mock('./quizMediaArchive', () => ({
  archiveQuizArtifactCore: vi.fn(),
  buildDefaultArchiveDeps: vi.fn(),
  QUIZ_MEDIA_ARCHIVE_SECRETS: [],
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentCreated: (_opts: unknown, handler: unknown) => handler,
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

import * as admin from './firebaseAdmin';
import {
  handleRetryPaperTranscription,
  isVerifiedAdmin,
  parseRetryRequest,
  requeuePaperJob,
  runPaperTranscriptionJob,
  seatFromJobId,
  type WorkerDeps,
} from './paperTranscriptionWorker';
import type { PaperPageTranscript } from './paperTranscribe';

const NOW = Date.parse('2026-09-25T15:00:00Z');
const SESSION = 'quiz_sessions/s1';
const RESPONSE = `${SESSION}/responses/r1`;
const PRIV = (q: string) => `${RESPONSE}/paperPrivate/${q}`;
const JOBS = 'users/t1/paper_transcription_jobs';
const JOB = `${JOBS}/scan1_3_1_0`;
const USAGE = 'ai_usage/t1_paper-handwritten-responses_2026-09-25';
const crop = (q: string, scan = 'scan1') =>
  `paper_written_crops/t1/${scan}/3/${q}.webp`;

function answer(
  q: string,
  transcript: 'pending' | 'blank' | 'done' | 'image',
  scan = 'scan1'
) {
  return {
    questionId: q,
    answer: '',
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

function seed(overrides: Record<string, StubData> = {}) {
  return {
    [SESSION]: { teacherUid: 't1', quizTitle: 'Cells' },
    [RESPONSE]: {
      studentUid: 'p1',
      answers: [
        { questionId: 'm1', answer: 'B', status: 'submitted' },
        answer('q1', 'pending'),
        answer('q2', 'blank'),
      ],
    },
    [PRIV('q1')]: {
      scanId: 'scan1',
      status: 'pending',
      attempts: 0,
      charged: false,
      updatedAt: 1,
    },
    [PRIV('q2')]: {
      scanId: 'scan1',
      status: 'blank',
      attempts: 0,
      charged: false,
      updatedAt: 1,
    },
    [JOB]: {
      sessionId: 's1',
      responseKey: 'r1',
      scanId: 'scan1',
      page: 1,
      boxes: [
        { questionId: 'q1', storagePath: crop('q1') },
        { questionId: 'q2', storagePath: crop('q2') },
      ],
      status: 'queued',
      attempt: 0,
      charged: false,
      createdAt: NOW - 1000,
      updatedAt: NOW - 1000,
    },
    ...overrides,
  };
}

function okPage(...ids: string[]): PaperPageTranscript {
  return {
    model: 'gemini-standard',
    boxes: ids.map((questionId) => ({
      questionId,
      ok: true as const,
      rawTranscript: `words for ${questionId}`,
      html: `<p>words for ${questionId}</p>`,
      uncertainSpans: [{ start: 0, end: 5 }],
      illegibleCount: 0,
    })),
  };
}

function setup(
  overrides: Record<string, StubData> = {},
  deps: Partial<Omit<WorkerDeps, 'db'>> = {}
) {
  const stub = makeStubFirestore(seed(overrides));
  const transcribe = vi.fn<WorkerDeps['transcribe']>((boxes) =>
    Promise.resolve(okPage(...boxes.map((b) => b.questionId)))
  );
  const archive = vi.fn<WorkerDeps['archive']>(() =>
    Promise.resolve({ archiveStatus: 'archived', driveFileId: 'd1' })
  );
  const full: WorkerDeps = {
    db: stub.db as unknown as Firestore,
    now: () => NOW,
    isAdmin: () => Promise.resolve(false),
    featureGranted: () => Promise.resolve(true),
    transcriptionGranted: () => Promise.resolve(true),
    transcribe,
    archive,
    cropExists: () => Promise.resolve(true),
    getAccessToken: () => Promise.resolve('tok'),
    downloadDriveFile: () => Promise.reject(new Error('404')),
    ...deps,
  };
  return { ...stub, deps: full, transcribe, archive };
}

const answerOf = (s: ReturnType<typeof setup>, q: string) =>
  (s.get(RESPONSE)!.answers as Array<Record<string, unknown>>).find(
    (a) => a.questionId === q
  )!;

describe('runPaperTranscriptionJob', () => {
  it('writes the transcript, charges one page and archives ink and blank crops', async () => {
    const s = setup();
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
    expect(s.transcribe).toHaveBeenCalledTimes(1);
    expect(s.transcribe.mock.calls[0][0]).toEqual([
      { questionId: 'q1', storagePath: crop('q1') },
    ]);
    expect(s.transcribe.mock.calls[0][1]).toBe('standard');
    expect(answerOf(s, 'q1')).toMatchObject({
      answer: '<p>words for q1</p>',
      paperTranscript: 'done',
    });
    expect(answerOf(s, 'q2')).toMatchObject({
      answer: '',
      paperTranscript: 'blank',
    });
    expect(answerOf(s, 'm1')).toMatchObject({ answer: 'B' });
    expect(s.get(PRIV('q1'))).toMatchObject({
      scanId: 'scan1',
      status: 'done',
      rawTranscript: 'words for q1',
      uncertainSpans: [{ start: 0, end: 5 }],
      attempts: 1,
      charged: true,
    });
    expect(s.get(PRIV('q2'))).toMatchObject({ status: 'blank' });
    expect(s.get(USAGE)).toMatchObject({ count: 1 });
    expect(s.get(JOB)).toMatchObject({ status: 'done', charged: true });
    expect(s.archive.mock.calls.map((c) => c[0])).toEqual([
      {
        sessionId: 's1',
        responseKey: 'r1',
        questionId: 'q1',
        artifactId: 'hw_scan1_q1',
        expectedStoragePath: crop('q1'),
      },
      {
        sessionId: 's1',
        responseKey: 'r1',
        questionId: 'q2',
        artifactId: 'hw_scan1_q2',
        expectedStoragePath: crop('q2'),
      },
    ]);
  });

  it('stores a fill-in-the-blank box as one answer per line, ready for scoring', async () => {
    const job = seed()[JOB];
    const s = setup(
      {
        [JOB]: {
          ...job,
          boxes: [
            { questionId: 'q1', storagePath: crop('q1'), blanks: 2 },
            { questionId: 'q2', storagePath: crop('q2') },
          ],
        },
      },
      {
        transcribe: () =>
          Promise.resolve({
            model: 'gemini-standard',
            boxes: [
              {
                questionId: 'q1',
                ok: true as const,
                rawTranscript: 'nucleus\n[empty]',
                html: '<p>nucleus</p><p>[empty]</p>',
                uncertainSpans: [],
                illegibleCount: 0,
              },
            ],
          }),
      }
    );
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
    expect(answerOf(s, 'q1')).toMatchObject({
      answer: 'nucleus\u001F',
      paperTranscript: 'done',
    });
  });

  it('leaves an illegible fill-in-the-blank box for the teacher to mark', async () => {
    const job = seed()[JOB];
    const s = setup(
      {
        [JOB]: {
          ...job,
          boxes: [{ questionId: 'q1', storagePath: crop('q1'), blanks: 2 }],
        },
      },
      {
        transcribe: () =>
          Promise.resolve({
            model: 'gemini-standard',
            boxes: [
              {
                questionId: 'q1',
                ok: true as const,
                rawTranscript: 'nucleus\n[illegible]',
                html: '<p>nucleus</p>',
                uncertainSpans: [],
                illegibleCount: 1,
              },
            ],
          }),
      }
    );
    await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps);
    expect(answerOf(s, 'q1')).toMatchObject({ paperTranscript: 'image' });
  });

  it("keeps a teacher's mark on a fill-in-the-blank box when the read lands later", async () => {
    const seeded = seed();
    const s = setup(
      {
        [JOB]: {
          ...seeded[JOB],
          boxes: [{ questionId: 'q1', storagePath: crop('q1'), blanks: 2 }],
        },
        [RESPONSE]: {
          ...seeded[RESPONSE],
          grading: { q1: { pointsAwarded: 1 } },
        },
      },
      {
        transcribe: () =>
          Promise.resolve({
            model: 'gemini-standard',
            boxes: [
              {
                questionId: 'q1',
                ok: true as const,
                rawTranscript: 'nucleus\nwall',
                html: '<p>nucleus</p>',
                uncertainSpans: [],
                illegibleCount: 0,
              },
            ],
          }),
      }
    );
    await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps);
    expect(answerOf(s, 'q1')).toMatchObject({ paperTranscript: 'pending' });
  });

  it('does not double-charge or re-transcribe on replay', async () => {
    const s = setup();
    await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps);
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'not-claimed'
    );
    expect(s.transcribe).toHaveBeenCalledTimes(1);
    expect(s.get(USAGE)).toMatchObject({ count: 1 });
  });

  it('leaves a job another run holds under a live lease', async () => {
    const s = setup({
      [JOB]: { ...seed()[JOB], status: 'running', leaseUntil: NOW + 60_000 },
    });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'not-claimed'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
  });

  it('ignores a job created over quota', async () => {
    const s = setup({ [JOB]: { ...seed()[JOB], status: 'over-quota' } });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'not-claimed'
    );
  });

  it('ends superseded without writing when the answer moved to a newer scan', async () => {
    const s = setup({
      [RESPONSE]: {
        studentUid: 'p1',
        answers: [
          answer('q1', 'pending', 'scan2'),
          answer('q2', 'blank', 'scan2'),
        ],
      },
    });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'superseded'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.archive).not.toHaveBeenCalled();
    expect(s.get(JOB)).toMatchObject({ status: 'superseded', charged: false });
    expect(s.get(USAGE)?.count ?? 0).toBe(0);
    expect(s.get(JOB)).toMatchObject({ charged: false });
  });

  it('never overwrites an answer the teacher edited', async () => {
    const s = setup({
      [PRIV('q1')]: {
        scanId: 'scan1',
        status: 'pending',
        attempts: 0,
        charged: false,
        editedAt: NOW - 5,
        editedBy: 't1',
        updatedAt: 1,
      },
    });
    await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps);
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(answerOf(s, 'q1')).toMatchObject({ answer: '' });
    expect(s.get(USAGE)?.count ?? 0).toBe(0);
    expect(s.get(JOB)).toMatchObject({ charged: false });
  });

  it('skips an answer edited while Gemini was running', async () => {
    const s = setup();
    s.transcribe.mockImplementationOnce(() => {
      s.store.set(PRIV('q1'), {
        ...s.get(PRIV('q1'))!,
        editedAt: NOW,
        editedBy: 't1',
      });
      return Promise.resolve(okPage('q1'));
    });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'superseded'
    );
    expect(answerOf(s, 'q1')).toMatchObject({ answer: '' });
    expect(s.get(USAGE)?.count ?? 0).toBe(0);
    expect(s.get(JOB)).toMatchObject({ charged: false });
  });

  it('never transcribes for a teacher without the feature', async () => {
    const s = setup({}, { featureGranted: () => Promise.resolve(false) });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'failed'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.get(USAGE)?.count ?? 0).toBe(0);
    expect(s.get(JOB)).toMatchObject({ charged: false });
  });

  it('with transcription off, keeps the crop for grading without calling the model or charging', async () => {
    const s = setup({}, { transcriptionGranted: () => Promise.resolve(false) });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(answerOf(s, 'q1')).toMatchObject({
      answer: '',
      paperTranscript: 'image',
    });
    expect(answerOf(s, 'q2')).toMatchObject({ paperTranscript: 'blank' });
    expect(s.get(PRIV('q1'))).toMatchObject({
      scanId: 'scan1',
      status: 'image',
      charged: false,
    });
    expect(s.get(USAGE)?.count ?? 0).toBe(0);
    expect(s.get(JOB)).toMatchObject({ status: 'done', charged: false });
    expect(s.archive.mock.calls.map((c) => c[0].questionId)).toEqual([
      'q1',
      'q2',
    ]);
  });

  it('marks the page over quota, then a retry succeeds once pages are free', async () => {
    const s = setup({ [USAGE]: { count: 300 } });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'over-quota'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.get(JOB)).toMatchObject({ status: 'over-quota', charged: false });
    expect(s.get(PRIV('q1'))).toMatchObject({ status: 'over-quota' });
    expect(answerOf(s, 'q1')).toMatchObject({ paperTranscript: 'pending' });

    s.store.set(USAGE, { count: 299 });
    expect(
      await requeuePaperJob(s.deps.db, 't1', 'scan1_3_1_0', {
        now: NOW,
        maxAttempt: 10,
      })
    ).toBe('requeued');
    expect(s.get(JOB)).toMatchObject({
      status: 'superseded',
      supersededBy: 'scan1_3_1_1',
    });
    expect(s.get(`${JOBS}/scan1_3_1_1`)).toMatchObject({
      status: 'queued',
      attempt: 1,
      charged: false,
      boxes: [
        { questionId: 'q1', storagePath: crop('q1') },
        { questionId: 'q2', storagePath: crop('q2') },
      ],
    });
    expect(s.get(PRIV('q1'))).toMatchObject({ status: 'pending' });
    expect(s.get(PRIV('q2'))).toMatchObject({ status: 'blank' });

    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_1', s.deps)).toBe(
      'done'
    );
    expect(answerOf(s, 'q1')).toMatchObject({ paperTranscript: 'done' });
    expect(s.get(USAGE)).toMatchObject({ count: 300 });
  });

  it('SECURITY: concurrent workers cannot pass the daily page limit', async () => {
    const JOB2 = `${JOBS}/scan2_4_1_0`;
    const RESPONSE2 = `${SESSION}/responses/r2`;
    const base = seed();
    const s = setup({
      'global_permissions/paper-handwritten-responses': {
        enabled: true,
        config: { dailyLimit: 1, dailyLimitEnabled: true },
      },
      [RESPONSE2]: {
        studentUid: 'p2',
        answers: [answer('q1', 'pending', 'scan2')],
      },
      [`${RESPONSE2}/paperPrivate/q1`]: base[PRIV('q1')],
      [JOB2]: {
        ...base[JOB],
        responseKey: 'r2',
        scanId: 'scan2',
        boxes: [{ questionId: 'q1', storagePath: crop('q1', 'scan2') }],
      },
    });
    s.store.set(`${RESPONSE2}/paperPrivate/q1`, {
      scanId: 'scan2',
      status: 'pending',
      attempts: 0,
      charged: false,
      updatedAt: 1,
    });
    s.store.set(JOB2, {
      ...(base[JOB] as Record<string, unknown>),
      responseKey: 'r2',
      scanId: 'scan2',
      boxes: [{ questionId: 'q1', storagePath: crop('q1', 'scan2') }],
    });
    const rawDb = s.deps.db;
    let chain: Promise<unknown> = Promise.resolve();
    s.deps.db = {
      ...rawDb,
      collection: rawDb.collection.bind(rawDb),
      doc: rawDb.doc.bind(rawDb),
      runTransaction: (fn: never) => {
        const run = chain.then(() => rawDb.runTransaction(fn));
        chain = run.catch(() => undefined);
        return run;
      },
    } as unknown as Firestore;
    const outcomes = await Promise.all([
      runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps),
      runPaperTranscriptionJob('t1', 'scan2_4_1_0', s.deps),
    ]);
    expect(outcomes.sort()).toEqual(['done', 'over-quota']);
    expect(s.transcribe).toHaveBeenCalledTimes(1);
    expect(s.get(USAGE)).toMatchObject({ count: 1 });
  });

  it('keeps a page reserved during the call and gives it back when the call fails', async () => {
    let usageDuringCall: unknown;
    const holder: { current?: ReturnType<typeof setup> } = {};
    const s = setup(
      {},
      {
        transcribe: () => {
          usageDuringCall = holder.current?.get(USAGE)?.count;
          return Promise.reject(new Error('vertex 503'));
        },
      }
    );
    holder.current = s;
    await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps);
    expect(usageDuringCall).toBe(1);
    expect(s.get(USAGE)?.count).toBe(0);
  });

  it('gives back the page a reclaimed run held when it exits before the model call', async () => {
    const s = setup({
      [JOB]: {
        ...seed()[JOB],
        status: 'running',
        leaseUntil: NOW - 1,
        charged: true,
        chargedAt: NOW,
      },
      [USAGE]: { count: 5 },
      [PRIV('q1')]: { scanId: 'scan1', status: 'done', editedAt: 1 },
    });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.get(USAGE)?.count).toBe(4);
    expect(s.get(JOB)).toMatchObject({ charged: false });
  });

  it('does not charge a reclaimed run twice, even at the limit', async () => {
    const s = setup({
      [JOB]: {
        ...seed()[JOB],
        status: 'running',
        leaseUntil: NOW - 1,
        charged: true,
        chargedAt: NOW,
      },
      [USAGE]: { count: 300 },
    });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
    expect(s.get(USAGE)?.count).toBe(300);
  });

  it('lets admins past the page limit', async () => {
    const s = setup(
      { [USAGE]: { count: 300 } },
      { isAdmin: () => Promise.resolve(true) }
    );
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
  });

  it('respects the gemini-functions kill switch', async () => {
    const s = setup(
      { 'global_permissions/gemini-functions': { enabled: false } },
      { isAdmin: () => Promise.resolve(true) }
    );
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'over-quota'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
  });

  it('keeps the crop and still writes the transcript when Drive is not connected', async () => {
    const s = setup(
      {},
      {
        archive: vi.fn(() =>
          Promise.resolve({ archiveStatus: 'awaiting-drive' as const })
        ),
      }
    );
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
    expect(answerOf(s, 'q1')).toMatchObject({ paperTranscript: 'done' });
  });

  it('keeps the transcript when archival throws', async () => {
    const s = setup(
      {},
      {
        archive: vi.fn(() => Promise.reject(new Error('drive down'))),
      }
    );
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
    expect(s.get(JOB)).toMatchObject({ status: 'done', charged: true });
  });

  it('archives a custom image box without transcribing it', async () => {
    const s = setup({
      [RESPONSE]: {
        studentUid: 'p1',
        answers: [answer('q2', 'image')],
      },
      [PRIV('q2')]: {
        scanId: 'scan1',
        status: 'image',
        noTranscript: true,
        attempts: 0,
        charged: false,
        updatedAt: 1,
      },
      [JOB]: {
        sessionId: 's1',
        responseKey: 'r1',
        scanId: 'scan1',
        page: 1,
        boxes: [{ questionId: 'q2', storagePath: crop('q2') }],
        status: 'queued',
        attempt: 0,
        charged: false,
        createdAt: NOW - 1000,
        updatedAt: NOW - 1000,
      },
    });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.get(USAGE)?.count ?? 0).toBe(0);
    expect(s.archive).toHaveBeenCalledTimes(1);
    expect(s.get(PRIV('q2'))).toMatchObject({
      status: 'image',
      noTranscript: true,
    });
  });

  it('records a failed call without charging', async () => {
    const s = setup();
    s.transcribe.mockRejectedValueOnce(new Error('vertex 503'));
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'failed'
    );
    expect(s.get(JOB)).toMatchObject({
      status: 'failed',
      charged: false,
      lastError: 'vertex 503',
    });
    expect(s.get(PRIV('q1'))).toMatchObject({
      status: 'failed',
      attempts: 1,
      lastError: 'vertex 503',
    });
    expect(s.get(USAGE)?.count ?? 0).toBe(0);
    expect(s.get(JOB)).toMatchObject({ charged: false });
    expect(s.archive).toHaveBeenCalledTimes(1);
  });

  it('charges once but fails the job when one box could not be read', async () => {
    const s = setup({
      [RESPONSE]: {
        studentUid: 'p1',
        answers: [answer('q1', 'pending'), answer('q3', 'pending')],
      },
      [PRIV('q3')]: {
        scanId: 'scan1',
        status: 'pending',
        attempts: 0,
        charged: false,
        updatedAt: 1,
      },
      [JOB]: {
        ...seed()[JOB],
        boxes: [
          { questionId: 'q1', storagePath: crop('q1') },
          { questionId: 'q3', storagePath: crop('q3') },
        ],
      },
    });
    s.transcribe.mockResolvedValueOnce({
      model: 'm',
      boxes: [
        okPage('q1').boxes[0],
        { questionId: 'q3', ok: false, error: 'missing from the model reply' },
      ],
    });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'failed'
    );
    expect(s.get(JOB)).toMatchObject({ status: 'failed', charged: true });
    expect(s.get(USAGE)).toMatchObject({ count: 1 });
    expect(s.get(PRIV('q3'))).toMatchObject({ status: 'failed', attempts: 1 });
    expect(answerOf(s, 'q1')).toMatchObject({ paperTranscript: 'done' });

    await requeuePaperJob(s.deps.db, 't1', 'scan1_3_1_0', {
      now: NOW,
      maxAttempt: 10,
    });
    expect(s.get(`${JOBS}/scan1_3_1_1`)).toMatchObject({
      boxes: [{ questionId: 'q3', storagePath: crop('q3') }],
    });
  });

  it('fails only the box whose crop is missing, without calling Gemini for it', async () => {
    const s = setup(
      {},
      {
        cropExists: (path) => Promise.resolve(!path.endsWith('q1.webp')),
      }
    );
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'failed'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.get(PRIV('q1'))).toMatchObject({
      status: 'failed',
      lastError: 'The answer image is missing from Storage.',
    });
    expect(s.get(USAGE)?.count ?? 0).toBe(0);
    expect(s.get(JOB)).toMatchObject({ charged: false });
  });

  it('still transcribes a crop that was archived to Drive and removed from Storage', async () => {
    const image = { data: Buffer.from('img'), mimeType: 'image/webp' };
    const loadArchivedCrop = vi.fn<NonNullable<WorkerDeps['loadArchivedCrop']>>(
      () => Promise.resolve(image)
    );
    const s = setup(
      {},
      {
        cropExists: (path) => Promise.resolve(!path.endsWith('q1.webp')),
        loadArchivedCrop,
      }
    );
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'done'
    );
    expect(loadArchivedCrop).toHaveBeenCalledWith(
      expect.objectContaining({ uid: 't1', storagePath: crop('q1') })
    );
    const sent = s.transcribe.mock.calls[0][0];
    expect(sent.find((b) => b.questionId === 'q1')?.image).toBe(image);
  });

  it('refuses a job whose session belongs to another teacher', async () => {
    const s = setup({ [SESSION]: { teacherUid: 'other' } });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'failed'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
  });

  it('never reads a crop outside the teacher and scan prefix', async () => {
    const s = setup({
      [JOB]: {
        ...seed()[JOB],
        boxes: [
          {
            questionId: 'q1',
            storagePath: 'paper_written_crops/t2/scan1/3/q1.webp',
          },
        ],
      },
    });
    expect(await runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps)).toBe(
      'superseded'
    );
    expect(s.transcribe).not.toHaveBeenCalled();
  });

  it('reports a missing job', async () => {
    const s = setup();
    expect(await runPaperTranscriptionJob('t1', 'nope_1_1_0', s.deps)).toBe(
      'missing'
    );
  });
});

describe('re-scoring a response whose score a new scan cleared', () => {
  const ASSIGNMENT = 'users/t1/quiz_assignments/s1';
  const KEY = `${ASSIGNMENT}/key/answers`;
  const GRADE = `${SESSION}/grades/r1`;
  const questions = [
    {
      id: 'm1',
      type: 'MC',
      points: 1,
      correctAnswer: 'B',
      incorrectAnswers: ['A'],
    },
    { id: 'q1', type: 'FIB', points: 1, correctAnswer: 'words for q1' },
    { id: 'q2', type: 'FIB', points: 2, correctAnswer: 'cell' },
  ];
  const marked = (extra: StubData = {}): Record<string, StubData> => ({
    [SESSION]: {
      teacherUid: 't1',
      scoreVisibility: 'score-and-responses',
      paperWrittenQuestionIds: ['q1', 'q2'],
    },
    [RESPONSE]: {
      studentUid: 'p1',
      status: 'completed',
      completedAttempts: 1,
      paperWrittenBatchId: 'b1',
      score: null,
      scoreClearedBy: 'newScan',
      answers: [
        { questionId: 'm1', answer: 'B' },
        answer('q1', 'pending'),
        answer('q2', 'blank'),
      ],
      ...extra,
    },
    [ASSIGNMENT]: { quizId: 'quiz1', quizDriveFileId: 'old-file' },
    [KEY]: { questions },
    [JOB]: {
      sessionId: 's1',
      responseKey: 'r1',
      scanId: 'scan1',
      page: 1,
      boxes: [{ questionId: 'q1', storagePath: crop('q1'), blanks: 1 }],
      status: 'queued',
      attempt: 0,
      charged: false,
      createdAt: NOW - 1000,
      updatedAt: NOW - 1000,
    },
  });
  const run = (s: ReturnType<typeof setup>) =>
    runPaperTranscriptionJob('t1', 'scan1_3_1_0', s.deps);

  it('scores it once the new transcript lands', async () => {
    const s = setup(marked());
    expect(await run(s)).toBe('done');
    expect(s.get(RESPONSE)).toMatchObject({
      score: 50,
      scorePoints: { earned: 2, possible: 4, attempt: 1 },
      scoreClearedBy: null,
    });
    expect(s.get(GRADE)).toMatchObject({
      score: 50,
      isCorrect: { m1: true, q1: true },
      attempt: 1,
    });
  });

  it('reads the quiz from Drive when the assignment has no key doc', async () => {
    const downloadDriveFile = vi.fn(() =>
      Promise.resolve(Buffer.from(JSON.stringify({ questions })))
    );
    const store = marked();
    delete store[KEY];
    store['users/t1/quizzes/quiz1'] = { driveFileId: 'library-file' };
    const s = setup(store, { downloadDriveFile });
    await run(s);
    expect(downloadDriveFile).toHaveBeenCalledWith('tok', 'library-file');
    expect(s.get(RESPONSE)).toMatchObject({ score: 50 });
  });

  it('leaves the score pending when the assignment uses a frozen copy', async () => {
    const stale = questions.map((q) =>
      q.id === 'q1' ? { ...q, correctAnswer: 'old key' } : q
    );
    const files: Record<string, unknown[]> = {
      'frozen-file': stale,
      'library-file': questions,
    };
    const downloadDriveFile = vi.fn((_token: string, id: string) =>
      Promise.resolve(Buffer.from(JSON.stringify({ questions: files[id] })))
    );
    const store = marked();
    delete store[KEY];
    store[ASSIGNMENT] = { quizId: 'quiz1', frozenDriveFileId: 'frozen-file' };
    store['users/t1/quizzes/quiz1'] = { driveFileId: 'library-file' };
    const s = setup(store, { downloadDriveFile });
    await run(s);
    expect(s.get(RESPONSE)).toMatchObject({
      score: null,
      scoreClearedBy: 'newScan',
    });
    expect(s.get(GRADE)).toBeUndefined();
  });

  it('leaves the score pending when Drive cannot be read', async () => {
    const store = marked();
    delete store[KEY];
    store['users/t1/quizzes/quiz1'] = { driveFileId: 'library-file' };
    const downloadDriveFile = vi.fn(() => Promise.reject(new Error('404')));
    const s = setup(store, { downloadDriveFile });
    expect(await run(s)).toBe('done');
    expect(downloadDriveFile).toHaveBeenCalled();
    expect(s.get(RESPONSE)).toMatchObject({
      score: null,
      scoreClearedBy: 'newScan',
    });
  });

  it('counts the grades a teacher already gave', async () => {
    const store = marked({
      grading: { e1: { pointsAwarded: 4, gradedBy: 't1' } },
    });
    store[KEY] = {
      questions: [...questions, { id: 'e1', type: 'free-response', points: 4 }],
    };
    const s = setup(store);
    await run(s);
    expect(s.get(RESPONSE)).toMatchObject({ score: 75 });
  });

  it('leaves a freshly imported response for publish to score', async () => {
    const s = setup(marked({ scoreClearedBy: null }));
    await run(s);
    expect(s.get(RESPONSE)).toMatchObject({ score: null });
    expect(s.get(GRADE)).toBeUndefined();
  });

  it('keeps the mark while another answer is still waiting', async () => {
    const s = setup(
      marked({
        answers: [
          { questionId: 'm1', answer: 'B' },
          answer('q1', 'pending'),
          answer('q2', 'pending'),
        ],
      })
    );
    await run(s);
    expect(s.get(RESPONSE)).toMatchObject({
      score: null,
      scoreClearedBy: 'newScan',
    });
  });

  it('scores a new scan that came back blank', async () => {
    const store = marked({
      answers: [
        { questionId: 'm1', answer: 'B' },
        answer('q1', 'blank'),
        answer('q2', 'blank'),
      ],
    });
    store[PRIV('q1')] = { scanId: 'scan1', status: 'blank' };
    const s = setup(store);
    expect(await run(s)).toBe('done');
    expect(s.get(RESPONSE)).toMatchObject({ score: 25 });
  });
});

describe('requeuePaperJob', () => {
  it('gives back a dead run’s page when it is stopped at the attempt cap', async () => {
    const s = setup({
      [JOB]: {
        ...seed()[JOB],
        status: 'running',
        leaseUntil: NOW - 1,
        attempt: 10,
        charged: true,
        chargedAt: NOW,
      },
      [USAGE]: { count: 5 },
    });
    expect(
      await requeuePaperJob(s.deps.db, 't1', 'scan1_3_1_0', {
        now: NOW,
        maxAttempt: 10,
      })
    ).toBe('skipped');
    expect(s.get(USAGE)?.count).toBe(4);
    expect(s.get(JOB)).toMatchObject({ status: 'failed', charged: false });
  });

  it('gives back the page a dead run reserved', async () => {
    const s = setup({
      [JOB]: {
        ...seed()[JOB],
        status: 'running',
        leaseUntil: NOW - 1,
        charged: true,
        chargedAt: NOW,
      },
      [USAGE]: { count: 5 },
    });
    expect(
      await requeuePaperJob(s.deps.db, 't1', 'scan1_3_1_0', {
        now: NOW,
        maxAttempt: 10,
      })
    ).toBe('requeued');
    expect(s.get(USAGE)?.count).toBe(4);
    expect(s.get(JOB)).toMatchObject({ charged: false, status: 'superseded' });
  });

  it('collides instead of duplicating when the next attempt exists', async () => {
    const s = setup({
      [JOB]: { ...seed()[JOB], status: 'failed' },
      [`${JOBS}/scan1_3_1_1`]: { ...seed()[JOB], attempt: 1 },
    });
    expect(
      await requeuePaperJob(s.deps.db, 't1', 'scan1_3_1_0', {
        now: NOW,
        maxAttempt: 10,
      })
    ).toBe('skipped');
  });

  it('fails a stuck run that reached the attempt cap', async () => {
    const s = setup({
      [JOB]: {
        ...seed()[JOB],
        status: 'running',
        attempt: 3,
        leaseUntil: NOW - 1,
      },
    });
    expect(
      await requeuePaperJob(s.deps.db, 't1', 'scan1_3_1_0', {
        now: NOW,
        maxAttempt: 3,
      })
    ).toBe('skipped');
    expect(s.get(JOB)).toMatchObject({ status: 'failed' });
  });

  it('supersedes a job with nothing left to transcribe', async () => {
    const s = setup({
      [JOB]: { ...seed()[JOB], status: 'failed' },
      [PRIV('q1')]: { scanId: 'scan1', status: 'done', attempts: 1 },
    });
    expect(
      await requeuePaperJob(s.deps.db, 't1', 'scan1_3_1_0', {
        now: NOW,
        maxAttempt: 10,
      })
    ).toBe('superseded');
    expect(s.has(`${JOBS}/scan1_3_1_1`)).toBe(false);
  });
});

describe('handleRetryPaperTranscription', () => {
  const teacher = { uid: 't1', anonymous: false, studentRole: false };

  it('re-queues the failed jobs of one answer for the session teacher', async () => {
    const s = setup({ [JOB]: { ...seed()[JOB], status: 'failed' } });
    const result = await handleRetryPaperTranscription(
      s.deps.db,
      teacher,
      { sessionId: 's1', responseKey: 'r1', questionId: 'q1' },
      NOW
    );
    expect(result).toEqual({ requeued: 1, superseded: 0, skipped: 0 });
    expect(s.get(`${JOBS}/scan1_3_1_1`)).toMatchObject({ status: 'queued' });
  });

  it('leaves done and queued jobs alone', async () => {
    const s = setup();
    const result = await handleRetryPaperTranscription(
      s.deps.db,
      teacher,
      { sessionId: 's1' },
      NOW
    );
    expect(result).toEqual({ requeued: 0, superseded: 0, skipped: 0 });
  });

  it('denies other teachers, students and signed-out callers', async () => {
    const s = setup({ [JOB]: { ...seed()[JOB], status: 'failed' } });
    await expect(
      handleRetryPaperTranscription(
        s.deps.db,
        { uid: 't2', anonymous: false, studentRole: false },
        { sessionId: 's1' },
        NOW
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleRetryPaperTranscription(
        s.deps.db,
        { uid: 't1', anonymous: true, studentRole: false },
        { sessionId: 's1' },
        NOW
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleRetryPaperTranscription(
        s.deps.db,
        { uid: 't1', anonymous: false, studentRole: true },
        { sessionId: 's1' },
        NOW
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleRetryPaperTranscription(s.deps.db, null, { sessionId: 's1' }, NOW)
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });
});

describe('helpers', () => {
  it('parses the retry request', () => {
    expect(parseRetryRequest({ sessionId: 's1' })).toEqual({ sessionId: 's1' });
    expect(() => parseRetryRequest({})).toThrow();
    expect(() => parseRetryRequest({ sessionId: 'a/b' })).toThrow();
    expect(() =>
      parseRetryRequest({ sessionId: 's1', questionId: 'q1' })
    ).toThrow();
  });

  it('reads the seat from a job id', () => {
    expect(seatFromJobId('scan1_3_1_0', 'scan1')).toBe(3);
    expect(seatFromJobId('a_b_12_2_0', 'a_b')).toBe(12);
    expect(seatFromJobId('other_3_1_0', 'scan1')).toBeNull();
  });
});

describe('isVerifiedAdmin', () => {
  const asUser = (
    seed: Record<string, StubData>,
    customClaims?: Record<string, unknown>
  ) => {
    const stub = makeStubFirestore(seed);
    vi.mocked(admin.firestore).mockReturnValue(
      stub.db as unknown as ReturnType<typeof admin.firestore>
    );
    vi.mocked(admin.auth).mockReturnValue({
      getUser: () =>
        Promise.resolve({
          emailVerified: true,
          email: 'Boss@Orono.k12.mn.us',
          customClaims,
        }),
    } as unknown as ReturnType<typeof admin.auth>);
  };
  const ADMIN = { 'admins/boss@orono.k12.mn.us': {} };

  it('lets a verified admin past the page limit', async () => {
    asUser(ADMIN);
    expect(await isVerifiedAdmin('u1')).toBe(true);
  });

  it('SECURITY: refuses a deactivated admin, by claim or member doc', async () => {
    asUser(ADMIN, { deactivated: true });
    expect(await isVerifiedAdmin('u1')).toBe(false);
    asUser({
      ...ADMIN,
      'organizations/orono/members/boss@orono.k12.mn.us': {
        status: 'deactivated',
      },
    });
    expect(await isVerifiedAdmin('u1')).toBe(false);
  });
});
