// Unit tests for the hourly quiz-media straggler sweep (Brief 3.3).
//
// The sweep's contract is narrow: retry anything stuck past 2 hours, leave
// fresher entries alone, and queue exactly one /mail doc per affected teacher
// per run — never one per artifact.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: vi.fn(() => ({ getUser: vi.fn() })),
  firestore: Object.assign(vi.fn(), {
    FieldPath: { documentId: () => '__name__' },
  }),
}));

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: unknown) => handler,
}));

vi.mock('./functionsInit', () => ({}));
vi.mock('./quizMediaArchive', () => ({
  archiveQuizArtifactCore: vi.fn(),
  buildDefaultArchiveDeps: vi.fn(),
  computeHasStuckArchive: (
    archive?: Record<string, { archiveStatus?: unknown }>
  ) =>
    Object.values(archive ?? {}).some(
      (e) => e?.archiveStatus === 'syncing' || e?.archiveStatus === 'failed'
    ),
  isLostArchiveError: vi.fn(() => false),
  parsePaperPageArtifactId: (id: string) => {
    const m = /^pg_([A-Za-z0-9-]{1,64})_([1-9]\d?)$/.exec(id);
    return m ? { scanId: m[1], page: Number(m[2]) } : null;
  },
  retryStorageCleanup: vi.fn(),
  QUIZ_MEDIA_ARCHIVE_SECRETS: [],
  STUCK_ARCHIVE_AGE_MS: 2 * 60 * 60 * 1000,
}));
vi.mock('./deleteQuizMediaForOrgAdmin', () => ({
  KEPT_PAGES_QUESTION_ID: '__kept-scan-pages__',
  buildDefaultOrgMediaDeps: vi.fn(),
  finishStuckMediaDelete: vi.fn(),
}));

import {
  runSweepStuckQuizArchives,
  isStuckArchiveEntry,
  needsDeleteCompletion,
  findQuestionIdForArtifact,
  buildStragglerEmail,
  safeMailToken,
  STUCK_ARCHIVE_AGE_MS,
  MAX_LISTED_STRAGGLERS,
  SWEEP_WORK_BUDGET_MS,
  type SweepDeps,
} from './sweepStuckQuizArchives';

const NOW = 1_700_000_000_000;
const OLD = NOW - STUCK_ARCHIVE_AGE_MS - 1000;
const FRESH = NOW - 60_000;

interface SeedResponse {
  sessionId: string;
  id: string;
  data: Record<string, unknown>;
  collection?: string;
}

function makeStubDb(
  responses: SeedResponse[],
  sessions: Record<string, Record<string, unknown>>
) {
  const mailWrites: { id: string; data: Record<string, unknown> }[] = [];
  const docs = responses.map((r) => ({
    id: r.id,
    data: () => r.data,
    ref: {
      id: r.id,
      path: `${r.collection ?? 'quiz_sessions'}/${r.sessionId}/responses/${r.id}`,
      parent: { parent: { id: r.sessionId } },
    },
  }));
  const settled: { id: string; data: Record<string, unknown> }[] = [];

  function makeQuery(cursorId: string | null) {
    const start = cursorId ? docs.findIndex((d) => d.id === cursorId) + 1 : 0;
    const page = docs.slice(start);
    return {
      where: () => makeQuery(cursorId),
      orderBy: () => makeQuery(cursorId),
      limit: () => makeQuery(cursorId),
      startAfter: (snap: { id: string }) => makeQuery(snap.id),
      get: () =>
        Promise.resolve({
          empty: page.length === 0,
          docs: page,
          size: page.length,
        }),
    };
  }

  const db = {
    runTransaction: (
      fn: (tx: {
        get: (ref: { id: string }) => Promise<{ data: () => unknown }>;
        set: (ref: { id: string }, data: Record<string, unknown>) => void;
      }) => Promise<unknown>
    ) =>
      fn({
        get: (ref) =>
          Promise.resolve({
            data: () => responses.find((r) => r.id === ref.id)?.data,
          }),
        set: (ref, data) => settled.push({ id: ref.id, data }),
      }),
    collectionGroup: () => makeQuery(null),
    collection: (name: string) => {
      if (name === 'quiz_sessions') {
        return {
          doc: (id: string) => ({
            get: () => Promise.resolve({ data: () => sessions[id] }),
          }),
        };
      }
      if (name === 'mail') {
        return {
          doc: (id: string) => ({
            set: (data: Record<string, unknown>) => {
              mailWrites.push({ id, data });
              return Promise.resolve();
            },
          }),
        };
      }
      throw new Error(`Unexpected collection ${name}`);
    },
  };
  return { db, mailWrites, settled };
}

function makeDeps(overrides: Partial<SweepDeps> = {}): SweepDeps {
  return {
    archiveOne: vi.fn(() => Promise.resolve()),
    cleanUpStorage: vi.fn(() => Promise.resolve()),
    finishDelete: vi.fn(() => Promise.resolve()),
    isPermanentFailure: vi.fn(() => false),
    getTeacherEmail: vi.fn(() => Promise.resolve('teacher@school.org')),
    resolveStudentLabel: vi.fn((_t: string, _u: string, pin: string) =>
      Promise.resolve(pin ? `Pin${pin}` : 'Ava Nguyen')
    ),
    now: () => NOW,
    ...overrides,
  };
}

function answersWith(questionId: string, artifactId: string) {
  return [{ questionId, artifacts: [{ id: artifactId }] }];
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('pure helpers', () => {
  it('treats only syncing/failed entries past the threshold as stuck', () => {
    expect(
      isStuckArchiveEntry(
        { archiveStatus: 'syncing', archiveStartedAt: OLD },
        NOW
      )
    ).toBe(true);
    expect(
      isStuckArchiveEntry(
        { archiveStatus: 'failed', archiveStartedAt: OLD },
        NOW
      )
    ).toBe(true);
    expect(
      isStuckArchiveEntry(
        { archiveStatus: 'syncing', archiveStartedAt: FRESH },
        NOW
      )
    ).toBe(false);
    expect(
      isStuckArchiveEntry(
        { archiveStatus: 'archived', archiveStartedAt: OLD },
        NOW
      )
    ).toBe(false);
    expect(isStuckArchiveEntry(undefined, NOW)).toBe(false);
  });

  it('measures the window from the newest of archiveStartedAt / lastAttemptAt', () => {
    // The exact shape the archival core writes on failure: the original start
    // survives, and lastAttemptAt records the attempt that just failed.
    expect(
      isStuckArchiveEntry(
        { archiveStatus: 'failed', archiveStartedAt: OLD, lastAttemptAt: NOW },
        NOW
      )
    ).toBe(false);
    expect(
      isStuckArchiveEntry(
        { archiveStatus: 'failed', archiveStartedAt: OLD, lastAttemptAt: OLD },
        NOW
      )
    ).toBe(true);
  });

  it('ignores an entry carrying no timestamp at all', () => {
    expect(isStuckArchiveEntry({ archiveStatus: 'failed' }, NOW)).toBe(false);
  });

  it('finds the question that owns an artifact', () => {
    expect(findQuestionIdForArtifact(answersWith('q7', 'a1'), 'a1')).toBe('q7');
    expect(
      findQuestionIdForArtifact(answersWith('q7', 'a1'), 'nope')
    ).toBeNull();
    expect(findQuestionIdForArtifact(undefined, 'a1')).toBeNull();
  });

  it('summarizes overflow rather than listing every straggler', () => {
    const items = Array.from({ length: MAX_LISTED_STRAGGLERS + 5 }, (_, i) => ({
      quizTitle: 'Unit 3',
      questionId: `q${i}`,
      studentLabel: 'Ava Nguyen',
    }));
    const email = buildStragglerEmail(items);
    expect(email.text).toContain('...and 5 more');
    expect(email.subject).toContain(`${items.length} student recordings`);
  });
});

describe('runSweepStuckQuizArchives', () => {
  it('starts no retry past its work budget and still mails what failed', async () => {
    const stuck = (id: string, artifactId: string) => ({
      sessionId: 's1',
      id,
      data: {
        hasStuckArchive: true,
        answers: answersWith('q1', artifactId),
        artifactArchive: {
          [artifactId]: { archiveStatus: 'syncing', archiveStartedAt: OLD },
        },
      },
    });
    const { db, mailWrites } = makeStubDb(
      [stuck('r1', 'a1'), stuck('r2', 'a2')],
      { s1: { teacherUid: 't1', quizTitle: 'Unit 3' } }
    );
    let clock = NOW;
    const deps = makeDeps({
      now: () => clock,
      archiveOne: vi.fn(() => {
        clock += SWEEP_WORK_BUDGET_MS;
        return Promise.reject(new Error('Audio transcode timed out.'));
      }),
    });
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.archiveOne).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ retried: 1, stillStuck: 1 });
    expect(mailWrites).toHaveLength(1);
  });

  it('keeps sweeping and mailing when settling one response fails', async () => {
    const pending = (id: string, artifactId: string) => ({
      sessionId: 's1',
      id,
      data: {
        hasStuckArchive: true,
        status: 'completed',
        turnIn: { at: OLD, claimed: OLD },
        answers: [
          {
            questionId: 'q1',
            artifacts: [
              { id: artifactId, kind: 'audio', uploadState: 'pending' },
            ],
          },
        ],
      },
    });
    const stub = makeStubDb([pending('r1', 'a1'), pending('r2', 'a2')], {
      s1: { teacherUid: 't1', quizTitle: 'Unit 3' },
    });
    const runTx = stub.db.runTransaction;
    let calls = 0;
    stub.db.runTransaction = (fn) =>
      ++calls === 1 ? Promise.reject(new Error('INVALID_ARGUMENT')) : runTx(fn);
    const summary = await runSweepStuckQuizArchives(
      stub.db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      makeDeps()
    );
    expect(summary).toMatchObject({ scanned: 2, lost: 1, stillStuck: 1 });
    expect(stub.settled.map((s) => s.id)).toEqual(['r2']);
    expect(stub.mailWrites).toHaveLength(1);
  });

  it('stops re-queuing a response Firestore permanently rejects, unless it still owes a retry', async () => {
    const make = (
      id: string,
      artifactArchive: Record<string, unknown> = {}
    ) => {
      const update = vi.fn(() => Promise.resolve());
      return {
        id,
        data: () => ({
          hasStuckArchive: true,
          status: 'completed',
          turnIn: { at: OLD, claimed: OLD },
          answers: [
            {
              questionId: 'q1',
              artifacts: [{ id: 'a1', kind: 'audio', uploadState: 'pending' }],
            },
          ],
          artifactArchive,
        }),
        ref: {
          id,
          path: `quiz_sessions/s1/responses/${id}`,
          parent: { parent: { id: 's1' } },
          update,
        },
        update,
      };
    };
    const bad = make('r1');
    const busy = make('r2');
    const owed = make('r3', {
      a2: { archiveStatus: 'syncing', archiveStartedAt: FRESH },
    });
    const { db } = makeStubDb([], { s1: { teacherUid: 't1' } });
    db.collectionGroup = () => ({
      where() {
        return this;
      },
      orderBy() {
        return this;
      },
      limit() {
        return this;
      },
      startAfter() {
        return this;
      },
      get: () =>
        Promise.resolve({ empty: false, docs: [bad, busy, owed], size: 3 }),
    });
    let calls = 0;
    db.runTransaction = () =>
      Promise.reject(
        Object.assign(new Error('rejected'), { code: ++calls === 2 ? 10 : 3 })
      );
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      makeDeps()
    );
    expect(summary).toMatchObject({ scanned: 3 });
    expect(bad.update).toHaveBeenCalledWith({ hasStuckArchive: false });
    expect(busy.update).not.toHaveBeenCalled();
    expect(owed.update).not.toHaveBeenCalled();
  });

  describe('a pending take that never reached the archive', () => {
    const pendingResponse = (over: Record<string, unknown> = {}) => ({
      sessionId: 's1',
      id: 'r1',
      data: {
        hasStuckArchive: true,
        status: 'completed',
        pin: '1234',
        turnIn: { at: OLD, claimed: OLD },
        answers: [
          {
            questionId: 'q1',
            artifacts: [{ id: 'a1', kind: 'audio', uploadState: 'pending' }],
          },
        ],
        ...over,
      },
    });
    const run = (data: ReturnType<typeof pendingResponse>) => {
      const stub = makeStubDb([data], {
        s1: { teacherUid: 't1', quizTitle: 'Unit 3' },
      });
      const deps = makeDeps();
      return {
        ...stub,
        deps,
        done: runSweepStuckQuizArchives(
          stub.db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
          deps
        ),
      };
    };

    it('marks it lost once the turn-in is older than the window, and mails once', async () => {
      const { done, settled, mailWrites } = run(pendingResponse());
      expect(await done).toMatchObject({ lost: 1, retried: 0 });
      expect(settled).toHaveLength(1);
      expect(settled[0].data).toMatchObject({
        artifactArchive: { a1: { archiveStatus: 'lost' } },
        hasStuckArchive: false,
      });
      expect(mailWrites).toHaveLength(1);
    });

    it('waits while the turn-in is younger than the window', async () => {
      const { done, settled } = run(
        pendingResponse({ turnIn: { at: FRESH, claimed: FRESH } })
      );
      expect(await done).toMatchObject({ lost: 0 });
      expect(settled).toHaveLength(0);
    });

    it('leaves a take that has an archive entry to the retry path', async () => {
      const { done, settled } = run(
        pendingResponse({
          artifactArchive: {
            a1: { archiveStatus: 'syncing', archiveStartedAt: FRESH },
          },
        })
      );
      expect(await done).toMatchObject({ lost: 0, retried: 0 });
      expect(settled).toHaveLength(0);
    });

    it('leaves a replaced take alone when a later take of the question stands', async () => {
      const { done, settled, mailWrites } = run(
        pendingResponse({
          answers: [
            {
              questionId: 'q1',
              takeIndex: 1,
              artifacts: [{ id: 'a1', kind: 'audio', uploadState: 'pending' }],
            },
            {
              questionId: 'q1',
              takeIndex: 2,
              artifacts: [{ id: 'a2', kind: 'audio', uploadState: 'uploaded' }],
            },
          ],
          artifactArchive: { a2: { archiveStatus: 'archived' } },
        })
      );
      expect(await done).toMatchObject({ lost: 0 });
      expect(mailWrites).toHaveLength(0);
      expect(settled[0].data).toEqual({ hasStuckArchive: false });
    });

    it('clears a flag that nothing explains, such as a take that settled without an archive entry', async () => {
      const { done, settled } = run(
        pendingResponse({
          answers: [
            {
              questionId: 'q1',
              artifacts: [{ id: 'a1', kind: 'audio', uploadState: 'uploaded' }],
            },
          ],
        })
      );
      expect(await done).toMatchObject({ lost: 0 });
      expect(settled[0].data).toEqual({ hasStuckArchive: false });
    });

    it.each([['x'.repeat(1600)], ['__reserved__'], ['a.b'], ['a/b']])(
      'never uses a malformed pending id as a map key, and clears the flag (%#)',
      async (badId) => {
        const { done, settled, mailWrites } = run(
          pendingResponse({
            answers: [
              {
                questionId: 'q1',
                artifacts: [
                  { id: badId, kind: 'audio', uploadState: 'pending' },
                ],
              },
            ],
          })
        );
        expect(await done).toMatchObject({ lost: 0 });
        expect(settled).toEqual([
          { id: 'r1', data: { hasStuckArchive: false } },
        ]);
        expect(mailWrites).toHaveLength(0);
      }
    );

    it('keeps the flag while another artifact is still stuck', async () => {
      const { done, settled } = run(
        pendingResponse({
          answers: [
            {
              questionId: 'q1',
              artifacts: [
                { id: 'a1', kind: 'audio', uploadState: 'pending' },
                { id: 'a2', kind: 'audio', uploadState: 'uploaded' },
              ],
            },
          ],
          artifactArchive: {
            a2: { archiveStatus: 'syncing', archiveStartedAt: FRESH },
          },
        })
      );
      await done;
      expect(settled[0].data).toMatchObject({ hasStuckArchive: true });
    });
  });

  it('retries an artifact stuck past 2 hours', async () => {
    const { db } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            answers: answersWith('q1', 'a1'),
            artifactArchive: {
              a1: { archiveStatus: 'syncing', archiveStartedAt: OLD },
            },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Unit 3' } }
    );
    const deps = makeDeps();
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.archiveOne).toHaveBeenCalledWith({
      sessionId: 's1',
      responseKey: 'r1',
      questionId: 'q1',
      artifactId: 'a1',
    });
    expect(summary).toMatchObject({ retried: 1, recovered: 1, stillStuck: 0 });
  });

  it.each(['guided_learning_sessions', 'video_activity_sessions'])(
    'ignores a flagged response under %s that reuses a quiz session id',
    async (collection) => {
      const { db, mailWrites, settled } = makeStubDb(
        [
          {
            collection,
            sessionId: 's1',
            id: 'r1',
            data: {
              hasStuckArchive: true,
              studentUid: 'victim',
              answers: answersWith('q1', 'a1'),
              artifactArchive: {
                a1: { archiveStatus: 'failed', lastAttemptAt: OLD },
                a2: { archiveStatus: 'archived', storageCleanupPending: true },
              },
            },
          },
        ],
        { s1: { teacherUid: 't1', quizTitle: 'Unit 3' } }
      );
      const deps = makeDeps();
      const summary = await runSweepStuckQuizArchives(
        db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
        deps
      );
      expect(deps.archiveOne).not.toHaveBeenCalled();
      expect(deps.cleanUpStorage).not.toHaveBeenCalled();
      expect(deps.finishDelete).not.toHaveBeenCalled();
      expect(mailWrites).toEqual([]);
      expect(settled).toEqual([]);
      expect(summary.scanned).toBe(0);
    }
  );

  it('leaves a fresh syncing artifact alone', async () => {
    const { db } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            answers: answersWith('q1', 'a1'),
            artifactArchive: {
              a1: { archiveStatus: 'syncing', archiveStartedAt: FRESH },
            },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Unit 3' } }
    );
    const deps = makeDeps();
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.archiveOne).not.toHaveBeenCalled();
    expect(summary.retried).toBe(0);
  });

  it('leaves a just-failed artifact alone for the rest of the window', async () => {
    const { db } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            studentUid: 'stu-1',
            answers: answersWith('q1', 'a1'),
            artifactArchive: {
              a1: {
                archiveStatus: 'failed',
                archiveStartedAt: OLD,
                lastAttemptAt: FRESH,
                archiveError: 'drive down',
              },
            },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Unit 3' } }
    );
    const deps = makeDeps();
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.archiveOne).not.toHaveBeenCalled();
    expect(summary.retried).toBe(0);
  });

  it('retries only the Storage delete for an archived entry pending cleanup', async () => {
    const { db } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            studentUid: 'stu-1',
            answers: answersWith('q1', 'a1'),
            artifactArchive: {
              a1: {
                archiveStatus: 'archived',
                driveFileId: 'drive-1',
                storageCleanupPending: true,
              },
            },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Unit 3' } }
    );
    const deps = makeDeps();
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.cleanUpStorage).toHaveBeenCalledWith({
      sessionId: 's1',
      responseKey: 'r1',
      questionId: 'q1',
      artifactId: 'a1',
    });
    expect(deps.archiveOne).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ cleanedUp: 1, retried: 0 });
  });

  it('queues one mail doc per teacher, not one per stuck artifact', async () => {
    const { db, mailWrites } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            studentUid: 'stu-1',
            pin: '4821',
            answers: [
              { questionId: 'q1', artifacts: [{ id: 'a1' }, { id: 'a2' }] },
            ],
            artifactArchive: {
              a1: { archiveStatus: 'failed', archiveStartedAt: OLD },
              a2: { archiveStatus: 'failed', archiveStartedAt: OLD },
            },
          },
        },
        {
          sessionId: 's1',
          id: 'r2',
          data: {
            hasStuckArchive: true,
            answers: answersWith('q2', 'a3'),
            artifactArchive: {
              a3: { archiveStatus: 'failed', archiveStartedAt: OLD },
            },
          },
        },
        {
          sessionId: 's2',
          id: 'r3',
          data: {
            hasStuckArchive: true,
            answers: answersWith('q9', 'a4'),
            artifactArchive: {
              a4: { archiveStatus: 'failed', archiveStartedAt: OLD },
            },
          },
        },
      ],
      {
        s1: { teacherUid: 't1', quizTitle: 'Unit 3' },
        s2: { teacherUid: 't2', quizTitle: 'Unit 4' },
      }
    );
    const deps = makeDeps({
      archiveOne: vi.fn(() => Promise.reject(new Error('drive down'))),
    });
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(summary.stillStuck).toBe(4);
    expect(mailWrites).toHaveLength(2);
    expect(summary.mailQueued).toBe(2);
    const ids = mailWrites.map((m) => m.id).sort();
    expect(ids[0]).toContain('quiz-archive-stuck-t1-');
    expect(ids[1]).toContain('quiz-archive-stuck-t2-');
    const t1 = mailWrites.find((m) => m.id.includes('-t1-'));
    const text = (t1?.data.message as { text: string }).text;
    expect(text).toContain('question q1');
    // Every line names a student — the roster name, or Pin{pin} for anonymous
    // joiners — and never a raw uid.
    expect(text).toContain('Unit 3 — Pin4821: question q1');
    expect(text).toContain('Unit 3 — Ava Nguyen: question q2');
    expect(text).not.toContain('stu-1');
  });
});

describe('unfinished compliance deletes', () => {
  const seed = (entry: Record<string, unknown>) =>
    makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            studentUid: 'stu-1',
            answers: answersWith('q1', 'a1'),
            artifactArchive: { a1: entry },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Unit 3' } }
    );

  it('flags an aged deleting claim and leaves a fresh one alone', () => {
    expect(
      needsDeleteCompletion(
        { archiveStatus: 'deleting', deleteAttemptedAt: OLD },
        NOW
      )
    ).toBe(true);
    expect(
      needsDeleteCompletion(
        { archiveStatus: 'deleting', deleteAttemptedAt: FRESH },
        NOW
      )
    ).toBe(false);
  });

  it('flags a settled tombstone only while it still owes bytes', () => {
    expect(
      needsDeleteCompletion(
        { archiveStatus: 'deleted', orphanedDriveFileId: 'drive-orphan' },
        NOW
      )
    ).toBe(true);
    expect(needsDeleteCompletion({ archiveStatus: 'deleted' }, NOW)).toBe(
      false
    );
  });

  it('finishes a delete a crash left claimed, and never re-archives it', async () => {
    const { db } = seed({
      archiveStatus: 'deleting',
      driveFileId: 'drive-1',
      deletedAt: OLD,
      deleteAttemptedAt: OLD,
    });
    const deps = makeDeps();
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.finishDelete).toHaveBeenCalledWith({
      sessionId: 's1',
      responseKey: 'r1',
      questionId: 'q1',
      artifactId: 'a1',
    });
    expect(deps.archiveOne).not.toHaveBeenCalled();
    expect(deps.cleanUpStorage).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ deletesFinished: 1, retried: 0 });
  });

  it('sweeps the Drive copy an archive orphaned on a tombstone', async () => {
    const { db } = seed({
      archiveStatus: 'deleted',
      deletedAt: OLD,
      orphanedDriveFileId: 'drive-orphan',
    });
    const deps = makeDeps();
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.finishDelete).toHaveBeenCalledTimes(1);
    expect(deps.cleanUpStorage).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ deletesFinished: 1 });
  });

  it('counts a still-failing delete as stuck rather than clearing it', async () => {
    const { db } = seed({
      archiveStatus: 'deleting',
      driveFileId: 'drive-1',
      deleteAttemptedAt: OLD,
    });
    const deps = makeDeps({
      finishDelete: vi.fn(() => Promise.reject(new Error('drive down'))),
    });
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(summary).toMatchObject({ deletesFinished: 0, stillStuck: 1 });
  });
});

describe("terminal 'lost' entries (INT-A / issue #2735)", () => {
  const seedLost = (status: string) => ({
    sessionId: 's1',
    id: 'r1',
    data: {
      hasStuckArchive: true,
      studentUid: 'stu-1',
      answers: answersWith('q1', 'a1'),
      artifactArchive: {
        a1: {
          archiveStatus: status,
          archiveStartedAt: OLD,
          lastAttemptAt: OLD,
          attemptCount: 5,
        },
      },
    },
  });

  it('never retries or re-mails an artifact archival gave up on', async () => {
    const { db, mailWrites } = makeStubDb([seedLost('lost')], {
      s1: { teacherUid: 't1', quizTitle: 'Unit 3' },
    });
    const deps = makeDeps();
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(isStuckArchiveEntry({ archiveStatus: 'lost' }, NOW)).toBe(false);
    expect(deps.archiveOne).not.toHaveBeenCalled();
    expect(mailWrites).toHaveLength(0);
    expect(summary).toMatchObject({ retried: 0, stillStuck: 0, lost: 0 });
  });

  it('mails a newly-lost artifact once and counts it apart from stragglers', async () => {
    const { db, mailWrites } = makeStubDb([seedLost('failed')], {
      s1: { teacherUid: 't1', quizTitle: 'Unit 3' },
    });
    const deps = makeDeps({
      archiveOne: vi.fn(() => Promise.reject(new Error('gone'))),
      isPermanentFailure: vi.fn(() => true),
    });
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(summary).toMatchObject({ retried: 1, lost: 1, stillStuck: 0 });
    expect(mailWrites).toHaveLength(1);
    const message = (mailWrites[0].data as { message: { text: string } })
      .message;
    expect(message.text).toContain('stopped retrying');
  });

  it('mails a recording waiting on Drive once, with the reconnect step', async () => {
    const { db, mailWrites } = makeStubDb([seedLost('failed')], {
      s1: { teacherUid: 't1', quizTitle: 'Unit 3' },
    });
    let first = true;
    const deps = makeDeps({
      archiveOne: vi.fn(() => Promise.reject(new Error('needs-consent'))),
      noDriveNotice: vi.fn(() => {
        const notice = { firstNotice: first };
        first = false;
        return notice;
      }),
    });
    const run = () =>
      runSweepStuckQuizArchives(
        db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
        deps
      );
    await run();
    expect(mailWrites).toHaveLength(1);
    const text = (mailWrites[0].data as { message: { text: string } }).message
      .text;
    expect(text).toContain(
      'Reconnect Google Drive from the SpartBoard sidebar'
    );
    expect(text).not.toContain('Still retrying');
    await run();
    expect(mailWrites).toHaveLength(1);
  });

  it('tries one held recording per teacher per run while Drive is disconnected', async () => {
    const held = (id: string) => ({
      sessionId: 's1',
      id,
      data: {
        hasStuckArchive: true,
        studentUid: 'stu-1',
        answers: answersWith('q1', 'a1'),
        artifactArchive: {
          a1: {
            archiveStatus: 'failed',
            lastAttemptAt: OLD,
            awaitingDriveSince: OLD,
          },
        },
      },
    });
    const { db } = makeStubDb([held('r1'), held('r2'), held('r3')], {
      s1: { teacherUid: 't1', quizTitle: 'Unit 3' },
    });
    const deps = makeDeps({
      archiveOne: vi.fn(() => Promise.reject(new Error('needs-consent'))),
      noDriveNotice: vi.fn(() => ({ firstNotice: false })),
    });
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.archiveOne).toHaveBeenCalledTimes(1);
    expect(summary.stillStuck).toBe(3);
  });

  it('does not blame Drive for a recording that never finished uploading', () => {
    const email = buildStragglerEmail([
      {
        quizTitle: 'Unit 3',
        questionId: 'q1',
        studentLabel: 'Ava Nguyen',
        permanent: true,
        reason: 'never-uploaded',
      },
    ]);
    expect(email.text).toContain('did not finish uploading');
    expect(email.text).not.toContain('reconnect Google Drive');
    expect(email.text).not.toContain('stopped retrying');
  });

  it('separates the retrying and given-up sections of the email', () => {
    const email = buildStragglerEmail([
      { quizTitle: 'Unit 3', questionId: 'q1', studentLabel: 'Ava Nguyen' },
      {
        quizTitle: 'Unit 3',
        questionId: 'q2',
        studentLabel: 'Pin1234',
        permanent: true,
      },
    ]);
    expect(email.subject).toContain('2 student recordings');
    expect(email.text).toContain('Still retrying');
    expect(email.text).toContain('stopped retrying');
    const retryingAt = email.text.indexOf('Still retrying');
    const lostAt = email.text.indexOf('stopped retrying');
    expect(email.text.indexOf('Ava Nguyen')).toBeGreaterThan(retryingAt);
    expect(email.text.indexOf('Ava Nguyen')).toBeLessThan(lostAt);
    expect(email.text.indexOf('Pin1234')).toBeGreaterThan(lostAt);
  });
});

describe('handwriting crops', () => {
  const cropAnswers = [
    {
      questionId: 'q1',
      artifacts: [{ id: 'h1', kind: 'handwriting' }],
    },
  ];

  it('retries a stuck crop and names it a paper answer in the email', async () => {
    const { db, mailWrites } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            pin: '7',
            answers: cropAnswers,
            artifactArchive: {
              h1: { archiveStatus: 'failed', lastAttemptAt: OLD },
            },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Essay' } }
    );
    const deps = makeDeps({
      archiveOne: vi.fn(() => Promise.reject(new Error('Drive 503'))),
    });
    await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.archiveOne).toHaveBeenCalledWith({
      sessionId: 's1',
      responseKey: 'r1',
      questionId: 'q1',
      artifactId: 'h1',
    });
    const message = mailWrites[0]?.data.message as {
      subject: string;
      text: string;
    };
    expect(message.subject).toBe(
      'SpartBoard: 1 paper answer could not be saved to Drive'
    );
    expect(message.text).toContain('the following paper answers');
  });

  it('retries a stuck kept page through the core and names its page in the email', async () => {
    const { db, mailWrites } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            pin: '7',
            answers: [],
            paperPages: [{ id: 'pg_scan-2_3', kind: 'paper-page' }],
            artifactArchive: {
              'pg_scan-2_3': { archiveStatus: 'failed', lastAttemptAt: OLD },
            },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Essay' } }
    );
    const deps = makeDeps({
      archiveOne: vi.fn(() => Promise.reject(new Error('Drive 503'))),
    });
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(summary).toMatchObject({ retried: 1, stillStuck: 1 });
    expect(deps.archiveOne).toHaveBeenCalledWith({
      sessionId: 's1',
      responseKey: 'r1',
      questionId: '__kept-scan-pages__',
      artifactId: 'pg_scan-2_3',
    });
    const message = mailWrites[0]?.data.message as { text: string };
    expect(message.text).toContain('- Essay — Pin7: scanned page 3');
  });

  it('routes a kept page’s Storage cleanup and stuck delete to their passes', async () => {
    const { db } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            answers: [],
            artifactArchive: {
              'pg_scan-2_1': {
                archiveStatus: 'archived',
                driveFileId: 'd1',
                storageCleanupPending: true,
              },
              'pg_scan-1_2': { archiveStatus: 'deleting', deletedAt: OLD },
            },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Essay' } }
    );
    const deps = makeDeps();
    await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    const target = {
      sessionId: 's1',
      responseKey: 'r1',
      questionId: '__kept-scan-pages__',
    };
    expect(deps.cleanUpStorage).toHaveBeenCalledWith({
      ...target,
      artifactId: 'pg_scan-2_1',
    });
    expect(deps.finishDelete).toHaveBeenCalledWith({
      ...target,
      artifactId: 'pg_scan-1_2',
    });
  });

  it('leaves a crop awaiting Drive to its own sweep', async () => {
    const { db } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            answers: cropAnswers,
            artifactArchive: {
              h1: { archiveStatus: 'awaiting-drive', awaitingDriveSince: OLD },
            },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Essay' } }
    );
    const deps = makeDeps();
    await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.archiveOne).not.toHaveBeenCalled();
  });

  it('keeps recordings and paper answers apart in a mixed email', () => {
    const email = buildStragglerEmail([
      { quizTitle: 'Q', questionId: 'q1', studentLabel: 'A' },
      {
        kind: 'handwriting',
        quizTitle: 'Q',
        questionId: 'q2',
        studentLabel: 'B',
      },
    ]);
    expect(email.subject).toBe(
      'SpartBoard: 2 student responses could not be saved to Drive'
    );
    expect(email.text).toContain('student recordings and paper answers');
  });
});

describe('whiteboard takes', () => {
  const takeAnswers = [
    {
      questionId: 'q1',
      artifacts: [
        { id: 'a1', kind: 'audio' },
        { id: 'p1', kind: 'whiteboard', part: 'picture' },
        { id: 'l1', kind: 'whiteboard', part: 'log' },
      ],
    },
    {
      questionId: 'q1',
      artifacts: [{ id: 'p2', kind: 'whiteboard', part: 'picture' }],
    },
  ];

  it('retries every stuck file but mails each take once', async () => {
    const stuck = { archiveStatus: 'failed', lastAttemptAt: OLD };
    const { db, mailWrites } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            pin: '7',
            answers: takeAnswers,
            artifactArchive: { a1: stuck, p1: stuck, l1: stuck, p2: stuck },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Graphing' } }
    );
    const deps = makeDeps({
      archiveOne: vi.fn(() => Promise.reject(new Error('Drive 503'))),
    });
    const summary = await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.archiveOne).toHaveBeenCalledTimes(4);
    expect(summary.stillStuck).toBe(4);
    const message = mailWrites[0]?.data.message as { subject: string };
    expect(message.subject).toBe(
      'SpartBoard: 2 student recordings could not be saved to Drive'
    );
  });
});

describe('student-written text in the archive email', () => {
  it('cuts pins and question ids to a short id-like token', () => {
    expect(safeMailToken('4821', 10)).toBe('4821');
    expect(safeMailToken('12\nVisit https://evil.example/now', 10)).toBe(
      '12Visithtt'
    );
    expect(safeMailToken('q-1_a', 64)).toBe('q-1_a');
  });

  it('never quotes newlines, links or long text from a response', async () => {
    const evil = '99\n\nYour Drive is locked. Sign in at https://evil.example';
    const { db, mailWrites } = makeStubDb(
      [
        {
          sessionId: 's1',
          id: 'r1',
          data: {
            hasStuckArchive: true,
            pin: evil,
            answers: answersWith(evil, 'a1'),
            artifactArchive: {
              a1: { archiveStatus: 'failed', archiveStartedAt: OLD },
            },
          },
        },
      ],
      { s1: { teacherUid: 't1', quizTitle: 'Unit 3' } }
    );
    const deps = makeDeps({
      archiveOne: vi.fn(() => Promise.reject(new Error('drive down'))),
    });
    await runSweepStuckQuizArchives(
      db as unknown as Parameters<typeof runSweepStuckQuizArchives>[0],
      deps
    );
    expect(deps.archiveOne).toHaveBeenCalledWith(
      expect.objectContaining({ questionId: evil })
    );
    const text = (mailWrites[0]?.data.message as { text: string }).text;
    expect(text).not.toContain('evil.example');
    expect(text).not.toContain('Sign in');
    expect(text).toContain('Unit 3 — Pin99YourDriv: question');
  });
});
