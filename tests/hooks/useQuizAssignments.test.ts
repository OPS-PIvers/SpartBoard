import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { AuthContext } from '@/context/AuthContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { hashQuestionForTranslation } from '@/utils/quizTranslationHash';
import type {
  QuizPublicQuestion,
  QuizSession,
  SharedQuizAssignment,
  QuizData,
  PeriodAccess,
} from '@/types';

// `deleteField()` and `serverTimestamp()` return Firestore sentinels; the
// production code stores the sentinel in the patch object and Firestore SDK
// interprets it on the wire. For tests we use unique branded markers so
// assertions can verify the sentinel landed in the right field without
// depending on the real SDK.
const DELETE_FIELD_SENTINEL = Symbol('test:deleteField()');
const SERVER_TIMESTAMP_SENTINEL = Symbol('test:serverTimestamp()');
// Every candidate code is unclaimed and unused, so allocateJoinCode takes the first one.
vi.mock('@/utils/quizJoinCodes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/quizJoinCodes')>()),
  readJoinCodeOwner: vi.fn(() => Promise.resolve(null)),
  findQuizSessionsByCode: vi.fn(() => Promise.resolve([])),
}));

const finalizeOpenQuizResponsesMock = vi
  .fn<(sessionId: string) => Promise<void>>()
  .mockResolvedValue(undefined);
vi.mock('@/utils/quizFinalizeOpenResponses', () => ({
  END_TURN_IN_DELAY_MS: 125_000,
  finalizeOpenQuizResponses: (sessionId: string) =>
    finalizeOpenQuizResponsesMock(sessionId),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  deleteField: vi.fn(() => DELETE_FIELD_SENTINEL),
  doc: vi.fn(),
  documentId: vi.fn(() => '__documentId'),
  FieldPath: class {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  },
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  addDoc: vi.fn(),
  query: vi.fn(),
  startAfter: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  serverTimestamp: vi.fn(() => SERVER_TIMESTAMP_SENTINEL),
  // Timestamp.fromMillis is used by resumeAssignment to compute the
  // idle-refresh cutoff filter. Return a branded object so tests can
  // verify the value flowed through to the query() args without pulling
  // in the real SDK Timestamp class.
  Timestamp: {
    fromMillis: vi.fn((ms: number) => ({ __testTimestamp: ms })),
  },
  runTransaction: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

// Mock the synced-quiz integration so the hook tests don't pull a real
// Firestore listener or Cloud Function callable into scope. The mocks
// expose `vi.fn()` shims so individual tests can override per-call
// behavior (e.g. canonical content for syncAssignmentToLatest).
vi.mock('@/hooks/useSyncedQuizGroups', () => ({
  callJoinSyncedQuizGroup: vi.fn(),
  callLeaveSyncedQuizGroup: vi.fn(),
  createSyncedQuizGroup: vi.fn(),
  pullSyncedQuizContent: vi.fn(),
  publishSyncedQuiz: vi.fn(),
  useSyncedQuizGroupsByIds: vi.fn(() => ({
    groups: new Map(),
    loading: false,
  })),
  SyncedQuizVersionConflictError: class extends Error {},
}));

// `useQuizAssignments.createAssignment` reads `auth.currentUser` to
// snapshot the owner's display name + email into the PLC assignment
// index when the new assignment opts into PLC mode. Hold the user object
// in a mutable cell so individual PLC-side-effect tests can swap it.
const authMock: {
  currentUser: { displayName?: string; email?: string } | null;
} = {
  currentUser: null,
};
vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
  get auth() {
    return authMock;
  },
}));

// PLC dashboard index — `createAssignment` calls this best-effort when
// `settings.plc` is set. Mocked so tests can assert the canonical payload
// (assignmentId, ownerUid/Name/Email, title, sheetUrl, createdAt) lands
// without exercising the helper's own setDoc path. Resolves to a Promise
// so the production code's `void` discard is safe.
const writePlcAssignmentIndexEntryMock = vi
  .fn<(plcId: string, entry: Record<string, unknown>) => Promise<void>>()
  .mockResolvedValue(undefined);
const mirrorPlcAssignmentStatusMock = vi
  .fn<(plcId: string, assignmentId: string, status: string) => Promise<void>>()
  .mockResolvedValue(undefined);
vi.mock('@/hooks/usePlcAssignmentIndex', () => ({
  writePlcAssignmentIndexEntry: (
    plcId: string,
    entry: Record<string, unknown>
  ) => writePlcAssignmentIndexEntryMock(plcId, entry),
  mirrorPlcAssignmentStatus: (
    plcId: string,
    assignmentId: string,
    status: string
  ) => mirrorPlcAssignmentStatusMock(plcId, assignmentId, status),
}));

const writePlcAssignmentTemplateMock = vi
  .fn<
    (
      plcId: string,
      uid: string,
      input: Record<string, unknown>
    ) => Promise<void>
  >()
  .mockResolvedValue(undefined);
vi.mock('@/hooks/usePlcAssignments', () => ({
  writePlcAssignmentTemplate: (
    plcId: string,
    uid: string,
    input: Record<string, unknown>
  ) => writePlcAssignmentTemplateMock(plcId, uid, input),
}));

const mockCollection = collection as Mock;
const mockDeleteField = deleteField as Mock;
const mockDoc = doc as Mock;
const mockGetDoc = getDoc as Mock;
const mockOnSnapshot = onSnapshot as Mock;
const mockWriteBatch = writeBatch as Mock;

const TEACHER_UID = 'teacher-1';
const ASSIGNMENT_ID = 'assignment-1';

function makePublicQuestions(n: number): QuizPublicQuestion[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `q${i}`,
    type: 'MC',
    text: `Question ${i}`,
    timeLimit: 30,
    choices: ['a', 'b', 'c', 'd'],
  }));
}

describe('useQuizAssignments - reopenAssignment', () => {
  const batchUpdate = vi.fn();
  const batchCommit = vi.fn();
  const mockGetDocs = getDocs as Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    // Address docs as path strings so assertions can inspect which
    // collection+doc the batch.update targeted.
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockReturnValue('coll-ref');
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      commit: batchCommit,
    });
    // `resumeAssignment` now batch-refreshes `lastWriteAt` on every
    // joined/in-progress response so the idle-finalize cron doesn't
    // force-finalize students on the next tick after resume. The
    // reopen + resume tests don't seed any live responses, so an
    // empty snapshot is the right default; tests that exercise the
    // refresh behavior override this with their own mock.
    mockGetDocs.mockResolvedValue({ empty: true, docs: [] });
    // Lifecycle writes run in a transaction that reads the session through getDoc's mock.
    (runTransaction as Mock).mockImplementation(
      async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          get: async (ref: unknown) =>
            ((await mockGetDoc(ref)) as unknown) ?? { data: () => undefined },
          update: batchUpdate,
        })
    );
  });

  function findSessionPatch(): Record<string, unknown> {
    // The session doc path is `quiz_sessions/<id>` (see
    // QUIZ_SESSIONS_COLLECTION). Locate that call among the two
    // batch.update invocations (assignment doc + session doc).
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall)
      throw new Error('expected batch.update on quiz_sessions/*');
    return sessionCall[1] as Record<string, unknown>;
  }

  function findAssignmentPatch(): Record<string, unknown> {
    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/quiz_assignments/`)
    );
    if (!assignmentCall)
      throw new Error(
        'expected batch.update on users/<uid>/quiz_assignments/*'
      );
    return assignmentCall[1] as Record<string, unknown>;
  }

  it('resets currentQuestionIndex to -1 and questionPhase to "answering" for a teacher-paced session that auto-ended', async () => {
    const totalQuestions = 5;
    const session: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'teacher',
      status: 'ended',
      // Natural auto-end: advanceQuestion set index to totalQuestions.
      currentQuestionIndex: totalQuestions,
      totalQuestions,
      publicQuestions: makePublicQuestions(totalQuestions),
      startedAt: 1000,
      endedAt: 2000,
    };
    mockGetDoc.mockResolvedValueOnce({ data: () => session });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.reopenAssignment(ASSIGNMENT_ID);
    });

    const sessionPatch = findSessionPatch();
    expect(sessionPatch).toMatchObject({
      status: 'paused',
      autoProgressAt: null,
      endedAt: null,
      currentQuestionIndex: -1,
      questionPhase: 'answering',
    });

    const assignmentPatch = findAssignmentPatch();
    expect(assignmentPatch).toMatchObject({ status: 'paused' });
    // A reopened quiz is no longer closed or moved to Finished (ASSIGNED_TAB D24).
    expect(assignmentPatch).toMatchObject({
      closedAt: DELETE_FIELD_SENTINEL,
      doneAt: DELETE_FIELD_SENTINEL,
    });

    expect(runTransaction).toHaveBeenCalledTimes(1);
  });

  it('resets currentQuestionIndex to 0 for a student-paced session that auto-ended (defensive)', async () => {
    const totalQuestions = 3;
    const session: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'student',
      status: 'ended',
      // Even though student-paced sessions don't call advanceQuestion in
      // practice, be defensive: any session that somehow ended with an
      // out-of-bounds index should resume at the start.
      currentQuestionIndex: totalQuestions,
      totalQuestions,
      publicQuestions: makePublicQuestions(totalQuestions),
      startedAt: 1000,
      endedAt: 2000,
    };
    mockGetDoc.mockResolvedValueOnce({ data: () => session });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.reopenAssignment(ASSIGNMENT_ID);
    });

    const sessionPatch = findSessionPatch();
    expect(sessionPatch).toMatchObject({
      status: 'paused',
      autoProgressAt: null,
      endedAt: null,
      currentQuestionIndex: 0,
      questionPhase: 'answering',
    });
  });

  it('does NOT touch currentQuestionIndex when the session was manually stopped mid-quiz', async () => {
    // deactivateAssignment sets status='ended' but leaves currentQuestionIndex alone.
    // Re-opening should leave the teacher on the same question they stopped on.
    const session: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'teacher',
      status: 'ended',
      currentQuestionIndex: 2,
      totalQuestions: 5,
      publicQuestions: makePublicQuestions(5),
      startedAt: 1000,
      endedAt: 2000,
    };
    mockGetDoc.mockResolvedValueOnce({ data: () => session });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.reopenAssignment(ASSIGNMENT_ID);
    });

    const sessionPatch = findSessionPatch();
    expect(sessionPatch).toMatchObject({
      status: 'paused',
      autoProgressAt: null,
      endedAt: null,
    });
    expect(sessionPatch).not.toHaveProperty('currentQuestionIndex');
    expect(sessionPatch).not.toHaveProperty('questionPhase');
  });

  it('keeps the first pausedAt when Pause hits an already-paused run', async () => {
    mockGetDoc.mockResolvedValueOnce({
      data: () => ({
        id: ASSIGNMENT_ID,
        sessionMode: 'student',
        status: 'paused',
        pausedAt: 1000,
      }),
    });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.pauseAssignment(ASSIGNMENT_ID);
    });
    expect(findSessionPatch()).not.toHaveProperty('pausedAt');
  });

  it('keeps the first pausedAt when Reopen hits an already-paused run', async () => {
    mockGetDoc.mockResolvedValueOnce({
      data: () => ({
        id: ASSIGNMENT_ID,
        sessionMode: 'student',
        status: 'paused',
        pausedAt: 1000,
      }),
    });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.reopenAssignment(ASSIGNMENT_ID);
    });
    expect(findSessionPatch()).not.toHaveProperty('pausedAt');
  });

  it('sets pausedAt on a repeat Pause when the paused run has none', async () => {
    mockGetDoc.mockResolvedValueOnce({
      data: () => ({
        id: ASSIGNMENT_ID,
        sessionMode: 'student',
        status: 'paused',
      }),
    });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.pauseAssignment(ASSIGNMENT_ID);
    });
    expect(findSessionPatch()).toHaveProperty('pausedAt');
  });

  it('keeps a pause left open at End when the run is reopened', async () => {
    mockGetDoc.mockResolvedValueOnce({
      data: () => ({
        id: ASSIGNMENT_ID,
        sessionMode: 'student',
        status: 'ended',
        pausedAt: 1000,
        endedAt: 3000,
      }),
    });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.reopenAssignment(ASSIGNMENT_ID);
    });
    expect(findSessionPatch()).not.toHaveProperty('pausedAt');
  });

  it('records the reopened pause so Resume credits it to the time limit', async () => {
    const sessionState: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'student',
      status: 'ended',
      pausedAt: 1000,
      pauseSpans: [{ from: 1000, to: 2000 }],
      endedAt: 3000,
    };
    mockGetDoc.mockImplementation(() =>
      Promise.resolve({ data: () => sessionState })
    );
    batchUpdate.mockImplementation(
      (ref: string, patch: Record<string, unknown>) => {
        if (ref.startsWith('quiz_sessions/'))
          Object.assign(sessionState, patch);
      }
    );
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.reopenAssignment(ASSIGNMENT_ID);
    });
    await new Promise((r) => setTimeout(r, 20));
    await act(async () => {
      await result.current.resumeAssignment(ASSIGNMENT_ID);
    });
    expect(sessionState.pauseSpans).toHaveLength(2);
  });

  it('resumes right after a reopen even when a plain read still returns the ended session', async () => {
    const fresh = {
      status: 'paused',
      startedAt: 1,
      currentQuestionIndex: 0,
    };
    // getDoc is the stale copy; only the transaction sees the reopen.
    mockGetDoc.mockResolvedValue({
      data: () => ({ ...fresh, status: 'ended' }),
    });
    (runTransaction as Mock).mockImplementation(
      async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          get: () => Promise.resolve({ data: () => fresh }),
          update: batchUpdate,
        })
    );
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.resumeAssignment(ASSIGNMENT_ID);
    });
    expect(findSessionPatch().status).toBe('active');
  });

  it('leaves the session usable: after reopen+resume, student-side polling at index 0 returns a real question', async () => {
    // End-to-end coverage for the bug: a teacher-paced session that
    // auto-ended used to leave currentQuestionIndex = totalQuestions, so
    // any subsequent resume flipped to 'active' and students looked up
    // publicQuestions[totalQuestions] === undefined → stalled loading UI.
    // After the fix, reopen resets to -1 so resumeAssignment routes to
    // 'waiting'; once the teacher advances, students land on question 0.
    const totalQuestions = 4;
    const publicQuestions = makePublicQuestions(totalQuestions);
    // Mutable shared state so resumeAssignment reads what reopenAssignment wrote.
    const sessionState: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'teacher',
      status: 'ended',
      currentQuestionIndex: totalQuestions, // natural auto-end
      totalQuestions,
      publicQuestions,
      startedAt: 1000,
      endedAt: 2000,
    };

    mockGetDoc.mockImplementation(() =>
      Promise.resolve({ data: () => sessionState })
    );

    // Stitch the batch through sessionState so the second call (resume)
    // sees the state written by the first (reopen).
    batchUpdate.mockImplementation(
      (ref: string, patch: Record<string, unknown>) => {
        if (ref.startsWith('quiz_sessions/')) {
          Object.assign(sessionState, patch);
        }
      }
    );

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.reopenAssignment(ASSIGNMENT_ID);
    });

    // After reopen: index is back in a sane resume point and publicQuestions[0]
    // is the real first question — the session is no longer stalled.
    expect(sessionState.currentQuestionIndex).toBe(-1);
    expect(sessionState.questionPhase).toBe('answering');
    expect(sessionState.status).toBe('paused');
    expect(sessionState.endedAt).toBeNull();
    // The bug was `publicQuestions[currentQuestionIndex]` being undefined;
    // question 0 must still be there and available for students to see once
    // the teacher advances.
    expect(publicQuestions[0]).toBeDefined();
    expect(publicQuestions[0].id).toBe('q0');

    batchUpdate.mockClear();
    batchCommit.mockClear();

    await act(async () => {
      await result.current.resumeAssignment(ASSIGNMENT_ID);
    });

    // resumeAssignment sees `currentQuestionIndex < 0` and routes to
    // 'waiting' rather than 'active'. That means a student polling the
    // session sees the waiting room instead of a missing question — and
    // publicQuestions[0] is still intact for the teacher's first advance.
    const resumeSessionCall = batchUpdate.mock.calls.find(([ref]) =>
      (ref as string).startsWith('quiz_sessions/')
    );
    if (!resumeSessionCall)
      throw new Error('expected resume batch.update on quiz_sessions/*');
    expect(resumeSessionCall[1]).toMatchObject({ status: 'waiting' });
  });

  it('resumeAssignment refreshes responses idle only a few minutes, not just those past 80 minutes', async () => {
    // A response idle 30-80 min at resume would otherwise hit the 90-minute idle sweep soon after.
    mockGetDoc.mockResolvedValueOnce({
      data: () =>
        ({
          id: ASSIGNMENT_ID,
          sessionMode: 'teacher',
          status: 'paused',
          currentQuestionIndex: 2,
          totalQuestions: 5,
          startedAt: 1000,
        }) as Partial<QuizSession>,
    });
    mockGetDocs.mockResolvedValueOnce({ empty: true, docs: [] });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    const before = Date.now();
    await act(async () => {
      await result.current.resumeAssignment(ASSIGNMENT_ID);
    });
    const cutoffMs = (
      Timestamp as unknown as { fromMillis: Mock }
    ).fromMillis.mock.calls.at(-1)?.[0];
    expect(cutoffMs).toBeDefined();
    expect(before - (cutoffMs as number)).toBeLessThanOrEqual(10 * 60 * 1000);
  });

  it('resumeAssignment refreshes lastWriteAt on every joined/in-progress response BEFORE flipping session status, so a concurrent cron tick still sees paused and skips', async () => {
    // Regression shield for PR #1736 review finding: the cron
    // (functions/src/finalizeIdleQuizAttempts.ts) skips parent-status
    // 'paused' / 'waiting', but if a teacher pauses on Friday and
    // resumes Monday, `session.status` flips to 'active' while every
    // response's `lastWriteAt` is still 48h+ stale. The refresh stamps
    // `lastWriteAt: serverTimestamp()` on each joined/in-progress
    // response so the cron's idle threshold restarts from now.
    //
    // Critically, the refresh MUST commit before the status flip so a
    // cron tick landing between the two operations still reads
    // status='paused' and skips. This test pins both the field value
    // (sentinel identity), the commit call (mock.commit invoked at
    // least once for the response batch), and the ORDER (response
    // batches before the session-flip batch).
    const session: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'teacher',
      status: 'paused',
      currentQuestionIndex: 2,
      totalQuestions: 5,
      startedAt: 1000,
    };
    mockGetDoc.mockResolvedValueOnce({ data: () => session });

    // Three live responses (2 joined, 1 in-progress) and one already-
    // completed response that should NOT be touched. Snapshot `ref` is
    // a DocumentReference in production; we mock it as an object with
    // a `path` getter so assertions can inspect the path while still
    // exercising the same shape the production code passes through to
    // `batch.update(respSnap.ref, ...)`.
    const respRefs = {
      r1: { path: 'quiz_sessions/asg-1/responses/r1' },
      r2: { path: 'quiz_sessions/asg-1/responses/r2' },
      r3: { path: 'quiz_sessions/asg-1/responses/r3' },
    };
    mockGetDocs.mockResolvedValueOnce({
      empty: false,
      docs: [{ ref: respRefs.r1 }, { ref: respRefs.r2 }, { ref: respRefs.r3 }],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.resumeAssignment(ASSIGNMENT_ID);
    });

    // Every live response got a lastWriteAt: serverTimestamp() update.
    // Asserting on the sentinel identity AND that serverTimestamp() was
    // actually called proves the production code didn't substitute a
    // client-side Date.now() or hard-code the sentinel literal — the
    // firestore.rules predicate `lastWriteAt == request.time` would
    // reject anything that's not the server-resolved timestamp.
    const responseUpdates = batchUpdate.mock.calls.filter(
      ([ref]) =>
        ref &&
        typeof ref === 'object' &&
        typeof (ref as { path?: string }).path === 'string' &&
        (ref as { path: string }).path.includes('/responses/')
    );
    expect(responseUpdates).toHaveLength(3);
    for (const [, patch] of responseUpdates) {
      expect(patch).toEqual({ lastWriteAt: SERVER_TIMESTAMP_SENTINEL });
    }
    expect(serverTimestamp).toHaveBeenCalled();

    // Order invariant: every response-doc batch.update must precede
    // the session-doc batch.update. If a refactor reverses the order,
    // a cron tick between the flip and the refresh would force-
    // finalize the very students the refresh is meant to protect.
    const callIndex = batchUpdate.mock.calls.findIndex(([ref]) => {
      const refObj = ref as { path?: string } | string;
      if (typeof refObj === 'object' && refObj?.path) return false; // response ref
      return (
        typeof refObj === 'string' &&
        refObj.startsWith('quiz_sessions/') &&
        !refObj.includes('/responses/')
      );
    });
    const lastResponseIndex = batchUpdate.mock.calls.reduce<number>(
      (max, [ref], i) => {
        if (
          ref &&
          typeof ref === 'object' &&
          typeof (ref as { path?: string }).path === 'string' &&
          (ref as { path: string }).path.includes('/responses/')
        ) {
          return i;
        }
        return max;
      },
      -1
    );
    expect(callIndex).toBeGreaterThan(-1);
    expect(lastResponseIndex).toBeGreaterThan(-1);
    expect(lastResponseIndex).toBeLessThan(callIndex);

    // The response batch must commit (not just stage) — a refactor
    // that forgets the trailing `if (opsInBatch > 0) await
    // batch.commit()` would leave staged writes uncommitted and the
    // next cron tick would force-finalize the unrefreshed responses.
    // With 3 responses < BATCH_LIMIT=450, the tail commit is the only
    // commit path that fires for the response batch.
    expect(batchCommit).toHaveBeenCalled();
  });

  it('ignores a stale Pause or Resume once the quiz has ended', async () => {
    const ended: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'teacher',
      status: 'ended',
      currentQuestionIndex: 2,
      totalQuestions: 5,
      startedAt: 1000,
      endedAt: 2000,
    };
    mockGetDoc.mockImplementation(() => Promise.resolve({ data: () => ended }));

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.pauseAssignment(ASSIGNMENT_ID);
      await result.current.resumeAssignment(ASSIGNMENT_ID);
    });

    expect(batchUpdate).not.toHaveBeenCalled();
    expect(mockGetDocs).not.toHaveBeenCalled();
  });

  it('still lets End close the assignment of a quiz that ended on its own', async () => {
    const ended: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'teacher',
      status: 'ended',
      currentQuestionIndex: 5,
      totalQuestions: 5,
      startedAt: 1000,
      endedAt: 2000,
    };
    mockGetDoc.mockImplementation(() => Promise.resolve({ data: () => ended }));

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.deactivateAssignment(ASSIGNMENT_ID);
    });

    expect(findAssignmentPatch()).toMatchObject({ status: 'inactive' });
    expect(findSessionPatch()).toMatchObject({
      status: 'ended',
      revealedAnswers: DELETE_FIELD_SENTINEL,
    });
  });

  it('turns in unfinished work after End, like the monitor End', async () => {
    const running: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'student',
      status: 'active',
      currentQuestionIndex: 0,
      totalQuestions: 5,
      startedAt: 1000,
    };
    mockGetDoc.mockImplementation(() =>
      Promise.resolve({ data: () => running })
    );
    finalizeOpenQuizResponsesMock.mockClear();
    finalizeOpenQuizResponsesMock.mockRejectedValueOnce(new Error('offline'));
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

      await act(async () => {
        await result.current.deactivateAssignment(ASSIGNMENT_ID);
      });

      expect(findSessionPatch()).toMatchObject({ status: 'ended' });
      // Waits out the students' write grace before the turn-in.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(124_000);
      });
      expect(finalizeOpenQuizResponsesMock).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(finalizeOpenQuizResponsesMock).toHaveBeenCalledWith(ASSIGNMENT_ID);
      // A failed turn-in is logged, never thrown at the already-ended End.
      expect(errSpy).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      errSpy.mockRestore();
    }
  });

  it('lets Resume repair an assignment left paused while its session runs', async () => {
    const running: Partial<QuizSession> = {
      id: ASSIGNMENT_ID,
      sessionMode: 'teacher',
      status: 'active',
      currentQuestionIndex: 2,
      totalQuestions: 5,
      startedAt: 1000,
    };
    mockGetDoc.mockImplementation(() =>
      Promise.resolve({ data: () => running })
    );

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.resumeAssignment(ASSIGNMENT_ID);
    });

    expect(findAssignmentPatch()).toMatchObject({ status: 'active' });
  });
});

describe('useQuizAssignments - importSharedAssignment', () => {
  const batchSet = vi.fn();
  const batchUpdate = vi.fn();
  const batchCommit = vi.fn();
  const mockGetDocs = getDocs as Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockReturnValue('coll-ref');
    mockOnSnapshot.mockReturnValue(() => undefined);
    // allocateJoinCode probes for code collisions; return empty so the
    // first generated code wins.
    mockGetDocs.mockResolvedValue({ docs: [], empty: true });
    batchSet.mockReset();
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      set: batchSet,
      update: batchUpdate,
      commit: batchCommit,
    });
  });

  function findAssignmentSet(): Record<string, unknown> {
    const call = batchSet.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/quiz_assignments/`)
    );
    if (!call) throw new Error('expected batch.set on assignment doc');
    return call[1] as Record<string, unknown>;
  }

  it('clears the originator-scoped PLC linkage (plc sub-object) so the importer is not bound to the originator’s PLC', async () => {
    // Pre-PlcLinkage docs were flat; the migration mapper folds them into
    // `plc` on read. Use the LEGACY shape here to exercise the mapper
    // path inside importSharedAssignment.
    const sharedDoc = {
      title: 'Quiz Title',
      questions: [],
      createdAt: 1000,
      updatedAt: 1000,
      assignmentSettings: {
        sessionMode: 'teacher',
        sessionOptions: {},
        plcMode: true,
        plcId: 'originator-plc',
        plcName: 'Originator PLC',
        plcSheetUrl:
          'https://docs.google.com/spreadsheets/d/originator-sheet-id',
        plcMemberEmails: ['origA@example.com', 'origB@example.com'],
        className: "Mrs. Smith's 3rd Period",
        teacherName: 'Originator Teacher',
        periodNames: ['Period 1'],
      },
      originalAuthor: 'originator-uid',
      sharedAt: 1000,
    } as unknown as SharedQuizAssignment;
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });

    const saveQuiz = vi.fn().mockResolvedValue({
      id: 'importer-quiz-id',
      driveFileId: 'importer-drive-id',
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.importSharedAssignment('share-id', saveQuiz);
    });

    const assignment = findAssignmentSet();
    // After refactor: a single `plc` sub-object replaces the flat fields.
    // For a non-member importer the linkage is stripped entirely, AND
    // the legacy fields must not leak through onto the imported doc.
    expect(assignment.plc).toBeUndefined();
    expect(assignment.plcMode).toBeUndefined();
    expect(assignment.plcSheetUrl).toBeUndefined();
    expect(assignment.plcMemberEmails).toBeUndefined();
    // className / teacherName / periodNames are also originator-scoped:
    expect(assignment.className).toBeUndefined();
    expect(assignment.teacherName).toBeUndefined();
    expect(assignment.periodNames).toBeUndefined();
    // The teacherUid on the assignment must be the importer, not the originator:
    expect(assignment.teacherUid).toBe(TEACHER_UID);
  });

  it('preserves the PLC linkage for an importer that is a current member of the share’s PLC', async () => {
    const sharedDoc = {
      title: 'Quiz Title',
      questions: [],
      createdAt: 1,
      updatedAt: 1,
      assignmentSettings: {
        sessionMode: 'teacher',
        sessionOptions: {},
        plc: {
          id: 'plc-shared',
          name: 'Shared PLC',
          sheetUrl: 'https://docs.google.com/spreadsheets/d/shared-sheet',
          memberEmails: ['a@example.com', 'b@example.com'],
        },
      },
      originalAuthor: 'originator-uid',
      sharedAt: 1,
    } as unknown as SharedQuizAssignment;
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });

    const saveQuiz = vi.fn().mockResolvedValue({ id: 'q', driveFileId: 'd' });
    const onNonMember = vi.fn();

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.importSharedAssignment(
        'share-id',
        saveQuiz,
        undefined,
        {
          isMember: (id) => id === 'plc-shared',
          onNonMember,
          liveLinkage: (id) => ({
            id,
            name: 'Live PLC',
            sheetUrl: 'https://docs.google.com/spreadsheets/d/live-sheet',
            memberEmails: ['me@example.com'],
          }),
        }
      );
    });

    // Security #16: the linkage comes from the importer's live PLC, never the share's sheet or roster.
    const assignment = findAssignmentSet();
    expect(assignment.plc).toEqual({
      id: 'plc-shared',
      name: 'Live PLC',
      sheetUrl: 'https://docs.google.com/spreadsheets/d/live-sheet',
      memberEmails: ['me@example.com'],
    });
    // Member path: the non-member nudge must NOT fire.
    expect(onNonMember).not.toHaveBeenCalled();
  });

  it.each([
    ['non-member', false],
    ['member', true],
  ])(
    'sync import keeps canonical bank pins only for a PLC member (%s)',
    async (_l, member) => {
      const { pullSyncedQuizContent, callJoinSyncedQuizGroup } =
        await import('@/hooks/useSyncedQuizGroups');
      (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
        title: 'Canon',
        questions: [],
        version: 1,
        bankSlots: [
          {
            id: 's1',
            bankId: 'b1',
            count: 1,
            syncGroupId: 'atk',
            syncOwnerUid: 'attacker',
          },
          {
            id: 's2',
            bankId: 'lib1',
            count: 1,
            syncGroupId: 'lib-group',
            syncOwnerUid: 'admin-uid',
            districtItemId: 'lib1',
          },
        ],
      });
      (callJoinSyncedQuizGroup as Mock).mockResolvedValueOnce({
        groupId: 'g',
        version: 1,
      });
      mockGetDoc.mockResolvedValueOnce({
        exists: () => true,
        data: () =>
          ({
            title: 'Q',
            questions: [],
            createdAt: 1,
            updatedAt: 1,
            syncGroupId: 'g',
            assignmentSettings: {
              sessionMode: 'teacher',
              sessionOptions: {},
              plc: { id: 'plc-shared', name: 'P' },
            },
            originalAuthor: 'attacker',
            sharedAt: 1,
          }) as unknown as SharedQuizAssignment,
      });
      const saveQuiz = vi.fn().mockResolvedValue({ id: 'q', driveFileId: 'd' });
      const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
      await act(async () => {
        await result.current.importSharedAssignment(
          'share-id',
          saveQuiz,
          undefined,
          { isMember: () => member, onNonMember: vi.fn() },
          { mode: 'sync' }
        );
      });
      const slots = (
        saveQuiz.mock.calls[0][0] as { bankSlots: Record<string, unknown>[] }
      ).bankSlots;
      const slot = slots[0];
      // District library slots stay linked for everyone; only a member keeps the sharer's pin.
      expect(slots[1]).toMatchObject({
        syncGroupId: 'lib-group',
        districtItemId: 'lib1',
      });
      expect(slots[1].syncOwnerUid).toBe(member ? 'admin-uid' : undefined);
      if (member) {
        expect(slot.syncGroupId).toBe('atk');
      } else {
        expect(slot.syncGroupId).toBeUndefined();
        expect(slot.syncOwnerUid).toBeUndefined();
      }
    }
  );

  it('copies a bank-draw quiz with its banks and freezes the pool onto the assignment', async () => {
    const bankQuestion = (id: string) => ({
      id,
      type: 'MC',
      text: id,
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      timeLimit: 0,
    });
    const sharedDoc = {
      title: 'Bank quiz',
      questions: [],
      bankSlots: [
        {
          id: 'slot-1',
          bankId: 'sharer-bank',
          bankTitle: 'Fractions',
          mode: 'random',
          count: 1,
        },
      ],
      banks: [
        {
          key: 'sharer-bank',
          id: 'sharer-bank',
          title: 'Fractions',
          questions: [bankQuestion('b1'), bankQuestion('b2')],
        },
      ],
      createdAt: 1,
      updatedAt: 1,
      assignmentSettings: { sessionMode: 'student', sessionOptions: {} },
      originalAuthor: 'originator-uid',
      sharedAt: 1,
    } as unknown as SharedQuizAssignment;
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });

    const saveQuiz = vi.fn().mockResolvedValue({ id: 'q', driveFileId: 'd' });
    const saveBank = vi.fn().mockResolvedValue(undefined);
    const saveDriveSnapshot = vi.fn().mockResolvedValue('snapshot-file');
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.importSharedAssignment(
        'share-id',
        saveQuiz,
        undefined,
        undefined,
        { saveBank, saveDriveSnapshot }
      );
    });

    expect(saveBank).toHaveBeenCalledTimes(1);
    const newBankId = (saveBank.mock.calls[0][0] as { id: string }).id;
    expect(newBankId).not.toBe('sharer-bank');
    const savedQuiz = saveQuiz.mock.calls[0][0] as QuizData;
    expect(savedQuiz.bankSlots).toEqual([
      expect.objectContaining({ id: 'slot-1', bankId: newBankId }),
    ]);
    expect(savedQuiz).not.toHaveProperty('banks');
    const snapshot = saveDriveSnapshot.mock.calls[0][0] as QuizData;
    expect(snapshot.questions.map((q) => q.id)).toEqual(['b1', 'b2']);

    const assignment = findAssignmentSet();
    expect(assignment.resolvedDriveFileId).toBe('snapshot-file');
    const sessionCall = batchSet.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.set on session doc');
    expect(sessionCall[1]).toMatchObject({
      bankSlots: [expect.objectContaining({ id: 'slot-1', count: 1 })],
    });
  });

  it('creates the imported assignment in paused state so students cannot join before the teacher targets it', async () => {
    const sharedDoc: Partial<SharedQuizAssignment> = {
      title: 'Quiz',
      questions: [],
      createdAt: 1,
      updatedAt: 1,
      assignmentSettings: { sessionMode: 'teacher', sessionOptions: {} },
      originalAuthor: 'originator-uid',
      sharedAt: 1,
    };
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });

    const saveQuiz = vi.fn().mockResolvedValue({
      id: 'q',
      driveFileId: 'd',
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.importSharedAssignment('share-id', saveQuiz);
    });

    const assignment = findAssignmentSet();
    expect(assignment.status).toBe('paused');

    // The session doc set in the same batch must also be non-active —
    // for a teacher-paced session with initialStatus='paused', the
    // session status maps to 'paused' (see createAssignment session
    // status branch).
    const sessionCall = batchSet.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.set on session doc');
    expect(sessionCall[1]).toMatchObject({ status: 'paused' });
  });

  it('does not carry classIds/rosterIds onto the importer session even when the shared doc carries them', async () => {
    // shareAssignment doesn't write these fields today, but a future
    // bug or migration could. Defend at the import layer so a
    // regression doesn't silently send the importer's students to the
    // ORIGINATOR's ClassLink classes.
    const sharedDoc: Record<string, unknown> = {
      title: 'Quiz',
      questions: [],
      createdAt: 1,
      updatedAt: 1,
      assignmentSettings: {
        sessionMode: 'teacher',
        sessionOptions: {},
        // simulate a defensively-tested polluted shared doc
        classIds: ['originator-cl-class-A'],
        rosterIds: ['originator-roster-1'],
      },
      originalAuthor: 'originator-uid',
      sharedAt: 1,
    };
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });

    const saveQuiz = vi.fn().mockResolvedValue({ id: 'q', driveFileId: 'd' });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.importSharedAssignment('share-id', saveQuiz);
    });

    const sessionCall = batchSet.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.set on session doc');
    const session = sessionCall[1] as Record<string, unknown>;
    // createAssignment only writes classIds/classId when targetClassIds
    // is non-empty. importSharedAssignment passes neither classIds nor
    // rosterIds, so these fields must not appear on the session.
    expect(session.classIds).toBeUndefined();
    expect(session.classId).toBeUndefined();
    expect(session.rosterIds).toBeUndefined();
  });

  it('rolls back the just-saved quiz when assignment creation fails', async () => {
    const sharedDoc: Partial<SharedQuizAssignment> = {
      title: 'Q',
      questions: [],
      createdAt: 1,
      updatedAt: 1,
      assignmentSettings: { sessionMode: 'teacher', sessionOptions: {} },
      originalAuthor: 'orig',
      sharedAt: 1,
    };
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });
    // Make the batch commit fail to simulate the assignment-create error.
    batchCommit.mockReset().mockRejectedValueOnce(new Error('Firestore down'));

    const saveQuiz = vi.fn().mockResolvedValue({
      id: 'orphan-quiz',
      driveFileId: 'orphan-drive',
    });
    const rollbackQuiz = vi.fn().mockResolvedValue(undefined);

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await expect(
        result.current.importSharedAssignment(
          'share-id',
          saveQuiz,
          rollbackQuiz
        )
      ).rejects.toThrow('Firestore down');
    });

    expect(rollbackQuiz).toHaveBeenCalledTimes(1);
    expect(rollbackQuiz).toHaveBeenCalledWith({
      id: 'orphan-quiz',
      driveFileId: 'orphan-drive',
    });
  });
});

describe('useQuizAssignments - setAssignmentRosters', () => {
  const batchUpdate = vi.fn();
  const batchCommit = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockReturnValue('coll-ref');
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      commit: batchCommit,
    });
    mockGetDoc.mockResolvedValue({ data: () => undefined });
  });

  it('keeps linked Schoology sections, which the class step never lists', async () => {
    mockGetDoc.mockResolvedValue({
      data: () => ({
        classIds: ['cl-A', 'cl-B', 'schoology:ctx-9'],
        periodNames: ['Period 1', 'Period 2', 'Bio 3'],
        classPeriodByClassId: {
          'cl-A': 'Period 1',
          'cl-B': 'Period 2',
          'schoology:ctx-9': 'Bio 3',
        },
      }),
    });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.setAssignmentRosters(
        ASSIGNMENT_ID,
        {
          rosterIds: ['r1'],
          classIds: ['cl-A'],
          periodNames: ['Period 1'],
          classPeriodByClassId: { 'cl-A': 'Period 1' },
        },
        undefined,
        ['Period 2'],
        ['cl-B']
      );
    });
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(sessionCall[1]).toMatchObject({
      classIds: ['cl-A', 'schoology:ctx-9'],
      periodNames: ['Period 1', 'Bio 3'],
      classPeriodByClassId: { 'cl-A': 'Period 1', 'schoology:ctx-9': 'Bio 3' },
      removedClasses: { classIds: ['cl-B'], periodNames: ['Period 2'] },
    });
  });

  it('does not record a class as removed when the teacher did not uncheck it', async () => {
    mockGetDoc.mockResolvedValue({
      data: () => ({
        classIds: ['cl-A', 'cl-stale'],
        periodNames: ['Period 1', 'Gone'],
        classPeriodByClassId: { 'cl-A': 'Period 1', 'cl-stale': 'Gone' },
      }),
    });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.setAssignmentRosters(ASSIGNMENT_ID, {
        rosterIds: ['r1'],
        classIds: ['cl-A'],
        periodNames: ['Period 1'],
        classPeriodByClassId: { 'cl-A': 'Period 1' },
      });
    });
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(sessionCall[1]).toMatchObject({
      removedClasses: { classIds: [], periodNames: [] },
    });
  });

  it('fails the save when the session cannot be read', async () => {
    mockGetDoc.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await expect(
      result.current.setAssignmentRosters(ASSIGNMENT_ID, {
        rosterIds: ['r1'],
        classIds: ['cl-A'],
        periodNames: ['Period 1'],
        classPeriodByClassId: {},
      })
    ).rejects.toThrow('offline');
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('mirrors targets to BOTH the assignment doc and the session doc so the student class-gate stays in sync', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.setAssignmentRosters(ASSIGNMENT_ID, {
        rosterIds: ['roster-1', 'roster-2'],
        classIds: ['cl-class-A'],
        periodNames: ['Period 1', 'Period 2'],
        classPeriodByClassId: { 'cl-class-A': 'Period 1' },
      });
    });

    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/quiz_assignments/`)
    );
    if (!assignmentCall)
      throw new Error('expected batch.update on assignment doc');
    expect(assignmentCall[1]).toMatchObject({
      rosterIds: ['roster-1', 'roster-2'],
      periodNames: ['Period 1', 'Period 2'],
      periodName: 'Period 1',
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(sessionCall[1]).toMatchObject({
      rosterIds: ['roster-1', 'roster-2'],
      classIds: ['cl-class-A'],
      classId: 'cl-class-A',
      periodNames: ['Period 1', 'Period 2'],
      classPeriodByClassId: { 'cl-class-A': 'Period 1' },
    });

    expect(batchCommit).toHaveBeenCalledTimes(1);
  });

  it('writes per-period rows to both docs by field path so keys with dots stay one field', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    const row = { rosterId: 'r1', open: false } as unknown as PeriodAccess;
    await act(async () => {
      await result.current.setAssignmentRosters(
        ASSIGNMENT_ID,
        {
          rosterIds: ['r1'],
          classIds: ['cl.1'],
          periodNames: ['Period 1'],
          classPeriodByClassId: { 'cl.1': 'Period 1' },
        },
        { 'cl.1': row, 'cl.2': null }
      );
    });

    expect(batchUpdate).toHaveBeenCalledTimes(2);
    for (const call of batchUpdate.mock.calls as unknown[][]) {
      const pairs = call.slice(1);
      const pathWrites = pairs.flatMap((field, i) =>
        i % 2 === 0 && typeof field === 'object' && field !== null
          ? [[(field as { segments: string[] }).segments, pairs[i + 1]]]
          : []
      );
      expect(pathWrites).toEqual([
        [['periodAccess', 'cl.1'], row],
        [['periodAccess', 'cl.2'], DELETE_FIELD_SENTINEL],
      ]);
      expect(pairs).toContain('rosterIds');
    }
  });

  it('drops empty-string entries from rosterIds/classIds/periodNames before writing', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.setAssignmentRosters(ASSIGNMENT_ID, {
        rosterIds: ['r1', '', 'r2'],
        classIds: ['', 'cl-A'],
        periodNames: ['', 'Period 2'],
        classPeriodByClassId: { 'cl-A': 'Period 2' },
      });
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(sessionCall[1]).toMatchObject({
      rosterIds: ['r1', 'r2'],
      classIds: ['cl-A'],
      classId: 'cl-A',
      periodNames: ['Period 2'],
    });
  });

  it('writes empty arrays + empty classId/periodName when all inputs are empty (untargeted)', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.setAssignmentRosters(ASSIGNMENT_ID, {
        rosterIds: [],
        classIds: [],
        periodNames: [],
        classPeriodByClassId: {},
      });
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(sessionCall[1]).toMatchObject({
      classId: '',
      rosterIds: [],
      classIds: [],
      classPeriodByClassId: {},
    });

    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/quiz_assignments/`)
    );
    if (!assignmentCall)
      throw new Error('expected batch.update on assignment doc');
    expect(assignmentCall[1]).toMatchObject({
      periodName: '',
      rosterIds: [],
    });
  });
});

describe('useQuizAssignments - updateAssignmentSettings', () => {
  const batchUpdate = vi.fn();
  const batchCommit = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockReturnValue('coll-ref');
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      commit: batchCommit,
    });
  });

  function findAssignmentPatch(): Record<string, unknown> {
    const call = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/quiz_assignments/`)
    );
    if (!call) throw new Error('expected batch.update on assignment doc');
    return call[1] as Record<string, unknown>;
  }

  it('mirrors a blockCopyPaste change onto the live session doc', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.updateAssignmentSettings(ASSIGNMENT_ID, {
        sessionOptionEdits: { blockCopyPaste: true },
      });
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(sessionCall[1]).toMatchObject({ blockCopyPaste: true });
  });

  it('never mirrors handRaiseEnabled onto a live session doc', async () => {
    // The gate is resolved at create time only; a later patch (e.g. a PLC
    // sync) must not switch raise hand on inside a force-off building.
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.updateAssignmentSettings(ASSIGNMENT_ID, {
        sessionOptionEdits: { handRaiseEnabled: true, blockCopyPaste: true },
      });
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(sessionCall[1]).not.toHaveProperty('handRaiseEnabled');
    expect(sessionCall[1]).toMatchObject({ blockCopyPaste: true });
  });

  it('translates explicit-undefined plc into deleteField() so toggle-OFF actually clears the linkage', async () => {
    // Firestore is initialized with `ignoreUndefinedProperties: true`, so a
    // raw `{ plc: undefined }` patch would be silently dropped on the wire
    // and the existing `plc` field would stay on the doc. The hook must
    // translate explicit-undefined into the deleteField() sentinel.
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.updateAssignmentSettings(ASSIGNMENT_ID, {
        plc: undefined,
      });
    });

    const patch = findAssignmentPatch();
    expect(patch.plc).toBe(DELETE_FIELD_SENTINEL);
    // 1 for assignment.plc + 3 for the mirrored session plcId/syncGroupId/plcLinkedAt clears.
    expect(mockDeleteField).toHaveBeenCalledTimes(4);
  });

  it('clearing plc also drops the session-level plcId/syncGroupId/plcLinkedAt markPlcAssessmentDirty reads', async () => {
    // stopSharingAssignmentWithPlc clears these 3 session fields; this path
    // must match it or a "cleared" assignment keeps pooling into the PLC.
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.updateAssignmentSettings(ASSIGNMENT_ID, {
        plc: undefined,
      });
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(sessionCall[1]).toMatchObject({
      plcId: DELETE_FIELD_SENTINEL,
      syncGroupId: DELETE_FIELD_SENTINEL,
      plcLinkedAt: DELETE_FIELD_SENTINEL,
    });
  });

  it('passes a real plc patch through unchanged (no deleteField translation)', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    const linkage = {
      id: 'plc-1',
      name: 'Test PLC',
      sheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-id',
      memberEmails: ['a@example.com'],
    };

    await act(async () => {
      await result.current.updateAssignmentSettings(ASSIGNMENT_ID, {
        plc: linkage,
      });
    });

    const patch = findAssignmentPatch();
    expect(patch.plc).toEqual(linkage);
    // No clear-intent, so the deleteField sentinel was never minted.
    expect(mockDeleteField).not.toHaveBeenCalled();
  });

  it('does not translate to deleteField() when the plc key is absent from the patch (only explicit-undefined triggers clear)', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));

    await act(async () => {
      await result.current.updateAssignmentSettings(ASSIGNMENT_ID, {
        className: 'Period 3',
      });
    });

    const patch = findAssignmentPatch();
    expect(patch).not.toHaveProperty('plc');
    expect(mockDeleteField).not.toHaveBeenCalled();
  });
});

describe('useQuizAssignments - syncAssignmentToLatest', () => {
  const batchUpdate = vi.fn();
  const batchDelete = vi.fn();
  const batchCommit = vi.fn();
  const mockGetDocs = getDocs as Mock;
  // The sync path reads the assignment doc then the session doc, in that order;
  // `clearAllMocks` does not drain a once-queue, so every test queues both.
  const NO_SESSION_SNAP = { exists: () => false, data: () => undefined };

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetDoc.mockReset();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchUpdate.mockReset();
    batchDelete.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      delete: batchDelete,
      commit: batchCommit,
    });
  });

  it('returns updated:false without writing when the assignment is not synced', async () => {
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        // no syncGroupId — copy-mode assignment
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    let outcome: Awaited<
      ReturnType<typeof result.current.syncAssignmentToLatest>
    > = { updated: false, version: 0, taggedResponseCount: 0 };
    await act(async () => {
      outcome = await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    expect(outcome).toEqual({
      updated: false,
      version: 0,
      taggedResponseCount: 0,
    });
    // No batch should have been opened — the early return precedes any
    // write activity.
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('re-projects the served locales instead of refusing (PLC re-sync)', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    const question = {
      id: 'q1',
      text: 'Q1',
      type: 'MC' as const,
      correctAnswer: 'a',
      incorrectAnswers: ['b', 'c', 'd'],
      timeLimit: 30,
    };
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'Updated Title',
      questions: [question],
      version: 5,
      translations: {
        es: {
          locale: 'es',
          title: 'Titulo',
          questions: {
            q1: { text: 'P1', choices: ['ea', 'eb', 'ec', 'ed'] },
          },
          sourceHashes: { q1: await hashQuestionForTranslation(question) },
          reviewedQuestionIds: ['q1'],
          model: 'm',
          generatedAt: 1,
          updatedAt: 2,
        },
      },
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 1 },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          publicQuestions: [
            {
              id: 'q1',
              type: 'MC',
              text: 'Q1',
              timeLimit: 30,
              // The order students are already answering against.
              choices: ['c', 'a', 'd', 'b'],
              localized: {
                es: { text: 'P1', choices: ['ec', 'ea', 'ed', 'eb'] },
              },
            },
          ],
        }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    const patch = sessionCall?.[1] as {
      publicQuestions: QuizPublicQuestion[];
      quizTitleLocalized?: Record<string, string>;
    };
    // Existing permutation reused, so answers already picked stay valid.
    expect(patch.publicQuestions[0].choices).toEqual(['c', 'a', 'd', 'b']);
    expect(patch.publicQuestions[0].localized?.es.choices).toEqual([
      'ec',
      'ea',
      'ed',
      'eb',
    ]);
    expect(patch.quizTitleLocalized).toEqual({ es: 'Titulo' });
    // Score-on-submit flag off: the key can't be refreshed, so it is dropped.
    expect(batchDelete).toHaveBeenCalledWith(
      `users/${TEACHER_UID}/quiz_assignments/${ASSIGNMENT_ID}/key/answers`
    );
  });

  it('re-derives localizedFibAnswers on the assignment doc', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    const question = {
      id: 'q1',
      text: 'The capital of France is ____.',
      type: 'FIB' as const,
      correctAnswer: 'Paris',
      incorrectAnswers: [],
      timeLimit: 30,
    };
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'Updated Title',
      questions: [question],
      version: 5,
      translations: {
        es: {
          locale: 'es',
          title: 'Titulo',
          questions: {
            q1: { text: 'La capital de Francia es ____.', answer: 'Paris' },
          },
          sourceHashes: { q1: await hashQuestionForTranslation(question) },
          reviewedQuestionIds: ['q1'],
          model: 'm',
          generatedAt: 1,
          updatedAt: 2,
        },
      },
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 1 },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          publicQuestions: [
            {
              id: 'q1',
              type: 'FIB',
              text: 'The capital of France is ____.',
              timeLimit: 30,
              localized: { es: { text: 'La capital de Francia es ____.' } },
            },
          ],
        }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && !ref.startsWith('quiz_sessions/')
    );
    const patch = assignmentCall?.[1] as {
      localizedFibAnswers?: Record<string, Record<string, string[]>>;
    };
    expect(patch.localizedFibAnswers).toEqual({ q1: { es: ['Paris'] } });
  });

  it('reshuffles only the question whose English choices changed', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [
        {
          id: 'q1',
          text: 'Q1',
          type: 'MC' as const,
          // 'd' replaced with 'z' — the old order cannot be reused.
          correctAnswer: 'a',
          incorrectAnswers: ['b', 'c', 'z'],
          timeLimit: 30,
        },
      ],
      version: 5,
      // The canonical still carries the locale the session serves.
      translations: {
        es: {
          locale: 'es',
          title: 'T es',
          questions: { q1: { text: 'P1' } },
          sourceHashes: {},
          reviewedQuestionIds: ['q1'],
          model: 'm',
          generatedAt: 1,
          updatedAt: 2,
        },
      },
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 1 },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          publicQuestions: [
            {
              id: 'q1',
              type: 'MC',
              text: 'Q1',
              timeLimit: 30,
              choices: ['c', 'a', 'd', 'b'],
              localized: { es: { text: 'P1' } },
            },
          ],
        }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    const patch = sessionCall?.[1] as { publicQuestions: QuizPublicQuestion[] };
    expect([...(patch.publicQuestions[0].choices ?? [])].sort()).toEqual([
      'a',
      'b',
      'c',
      'z',
    ]);
  });

  it('takes the canonical choice order verbatim on an untranslated session', async () => {
    // Pin the fresh shuffle so the assertion cannot flake on a 1-in-24 identity draw.
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0);
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [
        {
          id: 'q1',
          text: 'Q1',
          type: 'MC' as const,
          correctAnswer: 'a',
          incorrectAnswers: ['b', 'c', 'd'],
          timeLimit: 30,
        },
      ],
      version: 5,
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 1 },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          publicQuestions: [
            {
              id: 'q1',
              type: 'MC',
              text: 'Q1',
              timeLimit: 30,
              // No `localized`: the teacher's reorder must not be re-imposed.
              choices: ['d', 'c', 'b', 'a'],
            },
          ],
        }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    const patch = sessionCall?.[1] as { publicQuestions: QuizPublicQuestion[] };
    expect(patch.publicQuestions[0].choices).not.toEqual(['d', 'c', 'b', 'a']);
    expect([...(patch.publicQuestions[0].choices ?? [])].sort()).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    rnd.mockRestore();
  });

  it('keeps the served order on a translated session', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [
        {
          id: 'q1',
          text: 'Q1',
          type: 'MC' as const,
          correctAnswer: 'a',
          incorrectAnswers: ['b', 'c', 'd'],
          timeLimit: 30,
        },
      ],
      version: 5,
      // The canonical still carries the locale the session serves.
      translations: {
        es: {
          locale: 'es',
          title: 'T es',
          questions: { q1: { text: 'P1' } },
          sourceHashes: {},
          reviewedQuestionIds: ['q1'],
          model: 'm',
          generatedAt: 1,
          updatedAt: 2,
        },
      },
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 1 },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          publicQuestions: [
            {
              id: 'q1',
              type: 'MC',
              text: 'Q1',
              timeLimit: 30,
              choices: ['d', 'c', 'b', 'a'],
              localized: { es: { text: 'P1' } },
            },
          ],
        }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    const patch = sessionCall?.[1] as { publicQuestions: QuizPublicQuestion[] };
    expect(patch.publicQuestions[0].choices).toEqual(['d', 'c', 'b', 'a']);
  });

  it('refuses the sync when the canonical lost a locale the session serves', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [
        {
          id: 'q0',
          text: 'Q0',
          type: 'MC' as const,
          correctAnswer: 'a',
          incorrectAnswers: ['b'],
          timeLimit: 30,
        },
      ],
      version: 5,
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 1 },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          publicQuestions: [
            { id: 'q0', type: 'MC', text: 'Q0', timeLimit: 30 },
          ],
          quizTitleLocalized: { es: 'Titulo viejo' },
        }),
      });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await expect(
      result.current.syncAssignmentToLatest(ASSIGNMENT_ID)
    ).rejects.toThrow(/no longer has/);
    // The live session is left exactly as it was.
    expect(
      batchUpdate.mock.calls.filter(
        ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
      )
    ).toHaveLength(0);
  });

  it('drops the locale entry for an unreviewed or stale question, and never leaks the answer key', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    const reviewedFresh = {
      id: 'q1',
      text: 'Match these',
      type: 'Matching' as const,
      correctAnswer: 'uno:one|dos:two',
      incorrectAnswers: [],
      matchingDistractors: ['three'],
      timeLimit: 30,
    };
    const staleQuestion = {
      id: 'q2',
      text: 'Q2',
      type: 'MC' as const,
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      timeLimit: 30,
    };
    const unreviewed = {
      id: 'q3',
      text: 'Q3',
      type: 'MC' as const,
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      timeLimit: 30,
    };
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [reviewedFresh, staleQuestion, unreviewed],
      version: 5,
      translations: {
        es: {
          locale: 'es',
          title: 'Titulo',
          questions: {
            q1: {
              text: 'Empareja',
              matchingLeft: ['un', 'deux'],
              matchingRight: ['uno-es', 'dos-es'],
              matchingDistractors: ['tres-es'],
            },
            q2: { text: 'P2', choices: ['ea', 'eb'] },
            q3: { text: 'P3', choices: ['ea', 'eb'] },
          },
          sourceHashes: {
            q1: await hashQuestionForTranslation(reviewedFresh),
            q2: 'hash-from-an-older-body',
            q3: await hashQuestionForTranslation(unreviewed),
          },
          reviewedQuestionIds: ['q1', 'q2'],
          model: 'm',
          generatedAt: 1,
          updatedAt: 2,
        },
      },
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 1 },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          publicQuestions: [
            {
              id: 'q1',
              type: 'Matching',
              text: 'Match these',
              timeLimit: 30,
              localized: { es: { text: 'Empareja' } },
            },
          ],
        }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    const questions = (
      sessionCall?.[1] as { publicQuestions: QuizPublicQuestion[] }
    ).publicQuestions;
    expect(questions[0].localized?.es).toBeDefined();
    // q2 is stale, q3 was never reviewed.
    expect(questions[1].localized).toBeUndefined();
    expect(questions[2].localized).toBeUndefined();
    for (const q of questions) {
      expect(q).not.toHaveProperty('correctAnswer');
      expect(q).not.toHaveProperty('matchingDistractors');
      for (const strings of Object.values(q.localized ?? {})) {
        expect(strings).not.toHaveProperty('matchingDistractors');
        expect(strings).not.toHaveProperty('correctAnswer');
      }
    }
  });

  it('adds no quizTitleLocalized to a session that serves no locales', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [
        {
          id: 'q0',
          text: 'Q0',
          type: 'MC' as const,
          correctAnswer: 'a',
          incorrectAnswers: ['b'],
          timeLimit: 30,
        },
      ],
      version: 5,
      translations: {
        es: {
          locale: 'es',
          title: 'Titulo',
          questions: { q0: { text: 'P0' } },
          sourceHashes: { q0: 'whatever' },
          reviewedQuestionIds: ['q0'],
          model: 'm',
          generatedAt: 1,
          updatedAt: 2,
        },
      },
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 1 },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          publicQuestions: [
            { id: 'q0', type: 'MC', text: 'Q0', timeLimit: 30 },
          ],
        }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    const patch = sessionCall?.[1] as Record<string, unknown>;
    expect(patch).not.toHaveProperty('quizTitleLocalized');
    expect(
      (patch.publicQuestions as QuizPublicQuestion[])[0].localized
    ).toBeUndefined();
  });

  it('syncs normally when localized is present but empty on every question', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [],
      version: 5,
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 4 },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          publicQuestions: [
            { id: 'q0', type: 'MC', text: 'Q0', timeLimit: 30, localized: {} },
          ],
        }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    expect(batchCommit).toHaveBeenCalled();
  });

  it('refuses to sync an assignment built from question-bank draws', async () => {
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        sync: { groupId: 'group-1', syncedVersion: 1 },
        resolvedDriveFileId: 'drive-resolved',
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await expect(
      result.current.syncAssignmentToLatest(ASSIGNMENT_ID)
    ).rejects.toThrow(/question-bank draws/);
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('refuses to sync when the shared quiz now draws from a question bank', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [],
      bankSlots: [
        {
          id: 'slot-1',
          bankId: 'bank-1',
          bankTitle: 'Bank',
          mode: 'random',
          count: 5,
        },
      ],
      version: 5,
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        sync: { groupId: 'group-1', syncedVersion: 4 },
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await expect(
      result.current.syncAssignmentToLatest(ASSIGNMENT_ID)
    ).rejects.toThrow(/question bank/);
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('returns updated:false when the canonical version is not ahead of the assignment snapshot', async () => {
    // Pull the synced-quizzes module so we can override the per-call
    // mock without touching the global `vi.mock` factory.
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'Quiz Title',
      questions: [
        {
          id: 'q0',
          text: 'Q0',
          type: 'MC',
          correctAnswer: 'a',
          incorrectAnswers: ['b', 'c', 'd'],
          timeLimit: 30,
        },
      ],
      version: 3,
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        sync: { groupId: 'group-1', syncedVersion: 3 },
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    let outcome: Awaited<
      ReturnType<typeof result.current.syncAssignmentToLatest>
    > = { updated: false, version: 0, taggedResponseCount: 0 };
    await act(async () => {
      outcome = await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    expect(outcome).toEqual({
      updated: false,
      version: 3,
      taggedResponseCount: 0,
    });
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('rebuilds the session questions, bumps assignment.syncedVersion, and tags pre-existing responses', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    const newQuestions = [
      {
        id: 'q0',
        text: 'Q0',
        type: 'MC' as const,
        correctAnswer: 'a',
        incorrectAnswers: ['b', 'c', 'd'],
        timeLimit: 30,
      },
      {
        id: 'q1',
        text: 'Q1',
        type: 'MC' as const,
        correctAnswer: 'a',
        incorrectAnswers: ['b', 'c', 'd'],
        timeLimit: 30,
      },
    ];
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'Updated Title',
      questions: newQuestions,
      version: 4,
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        quizTitle: 'Old Title',
        sync: { groupId: 'group-1', syncedVersion: 3 },
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);
    // Two existing responses: one in-progress, one completed. Both should
    // be tagged with the OLD syncedVersion (3) since neither is at or
    // beyond the new version.
    const responseRef1 = { id: 'r1' };
    const responseRef2 = { id: 'r2' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        { ref: responseRef1, data: () => ({ status: 'in-progress' }) },
        { ref: responseRef2, data: () => ({ status: 'completed' }) },
      ],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    let outcome: Awaited<
      ReturnType<typeof result.current.syncAssignmentToLatest>
    > = { updated: false, version: 0, taggedResponseCount: 0 };
    await act(async () => {
      outcome = await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    expect(outcome).toEqual({
      updated: true,
      version: 4,
      taggedResponseCount: 2,
    });

    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/quiz_assignments/`)
    );
    if (!assignmentCall) {
      throw new Error('expected batch.update on assignment doc');
    }
    // Title is intentionally NOT overwritten — the teacher's local
    // quiz title is independent of the canonical synced title.
    expect(assignmentCall[1]).toMatchObject({
      sync: { groupId: 'group-1', syncedVersion: 4 },
    });
    expect(assignmentCall[1]).not.toHaveProperty('quizTitle');

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) {
      throw new Error('expected batch.update on session doc');
    }
    expect(sessionCall[1]).toMatchObject({ totalQuestions: 2 });
    expect(sessionCall[1]).not.toHaveProperty('quizTitle');
    // publicQuestions is rebuilt — verify the count and the no-correctAnswer
    // shape (toPublicQuestion strips the answer key + shuffles MC choices).
    const publicQuestions = (sessionCall[1] as { publicQuestions: unknown[] })
      .publicQuestions;
    expect(publicQuestions).toHaveLength(2);

    // Both response docs must be tagged with the OLD syncedVersion so the
    // results UI can render the "answered before v4" chip.
    expect(batchUpdate).toHaveBeenCalledWith(responseRef1, {
      preSyncVersion: 3,
    });
    expect(batchUpdate).toHaveBeenCalledWith(responseRef2, {
      preSyncVersion: 3,
    });
    expect(batchCommit).toHaveBeenCalledTimes(1);
  });

  it('does not duplicate a question shown to students when the canonical questions contain a duplicate id (dedup guard)', async () => {
    // Same dedup-fence bug class as createAssignment: a Drive-sync/arrayUnion
    // race can hand the canonical `questions` array a duplicate id, which
    // must not resurface as a duplicated question after a re-sync.
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    const dupQuestion = {
      id: 'q-dup',
      text: 'Same question',
      type: 'MC' as const,
      correctAnswer: 'a',
      incorrectAnswers: ['b', 'c', 'd'],
      timeLimit: 30,
    };
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'Updated Title',
      questions: [dupQuestion, { ...dupQuestion }],
      version: 4,
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        quizTitle: 'Old Title',
        sync: { groupId: 'group-1', syncedVersion: 3 },
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    const sessionPatch = sessionCall[1] as {
      totalQuestions: number;
      publicQuestions: { id: string }[];
    };
    expect(sessionPatch.totalQuestions).toBe(1);
    expect(sessionPatch.publicQuestions).toHaveLength(1);
  });

  it('applies the canonical behavior to a paused assignment and its session', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [],
      version: 5,
      behavior: {
        sessionMode: 'student',
        sessionOptions: { shuffleQuestions: true, showResultToStudent: true },
        attemptLimit: null,
      },
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        status: 'paused',
        sessionMode: 'teacher',
        sessionOptions: {},
        attemptLimit: 1,
        sync: { groupId: 'group-1', syncedVersion: 4 },
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('users/')
    );
    expect(assignmentCall?.[1]).toEqual(
      expect.objectContaining({
        sessionMode: 'student',
        sessionOptions: { shuffleQuestions: true, showResultToStudent: true },
        attemptLimit: null,
      })
    );
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    expect(sessionCall?.[1]).toEqual(
      expect.objectContaining({
        sessionMode: 'student',
        attemptLimit: null,
        shuffleQuestions: true,
        showResultToStudent: true,
        currentQuestionIndex: 0,
        questionPhase: 'answering',
      })
    );
  });

  it('does not mirror a time limit or score on submit to a teacher without those flags', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [],
      version: 5,
      behavior: {
        sessionMode: 'student',
        sessionOptions: {
          shuffleQuestions: true,
          timeLimitMinutes: 20,
          showScoreOnSubmit: true,
        },
        attemptLimit: null,
      },
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        status: 'paused',
        sessionMode: 'student',
        sessionOptions: {},
        attemptLimit: 1,
        sync: { groupId: 'group-1', syncedVersion: 4 },
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    expect(sessionCall?.[1]).toEqual(
      expect.objectContaining({ shuffleQuestions: true })
    );
    expect(sessionCall?.[1]).not.toHaveProperty('timeLimitMinutes');
    expect(sessionCall?.[1]).not.toHaveProperty('showScoreOnSubmit');
  });

  it('leaves run-settings alone on a non-paused assignment', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [],
      version: 5,
      behavior: {
        sessionMode: 'student',
        sessionOptions: { shuffleQuestions: true },
        attemptLimit: null,
      },
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        status: 'active',
        sessionMode: 'teacher',
        sync: { groupId: 'group-1', syncedVersion: 4 },
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    for (const [, patch] of batchUpdate.mock.calls) {
      expect(patch).not.toHaveProperty('sessionMode');
    }
  });

  it('queries only responses with preSyncVersion == 0 (server-side skip of already-tagged rows)', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [],
      version: 5,
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        sync: { groupId: 'group-1', syncedVersion: 4 },
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);
    const refFresh = { id: 'fresh' };
    // The server-side `where('preSyncVersion', '==', 0)` query returns
    // only responses that have never been tagged — already-tagged
    // docs are filtered out at the Firestore boundary, so they never
    // reach the client. We simulate that by only including the
    // untagged fresh response in the mock result.
    mockGetDocs.mockResolvedValueOnce({
      docs: [{ ref: refFresh, data: () => ({ status: 'completed' }) }],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    let outcome: Awaited<
      ReturnType<typeof result.current.syncAssignmentToLatest>
    > = { updated: false, version: 0, taggedResponseCount: 0 };
    await act(async () => {
      outcome = await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    expect(outcome.taggedResponseCount).toBe(1);
    // The query was called with the right where-clause: `== 0`.
    // Verifies the server-side filter shape, not just that the
    // function returned the right count.
    const { where } = await import('firebase/firestore');
    expect(where).toHaveBeenCalledWith('preSyncVersion', '==', 0);
    // The fresh untagged doc gets tagged.
    const updatedRefs = batchUpdate.mock.calls.map(
      (call: unknown[]) => call[0]
    );
    expect(updatedRefs).toContain(refFresh);
  });

  it('keeps mediaResponseEnabled when a revoked quiz still holds committed takes', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      // Recording block removed upstream — new capture must stop.
      questions: [],
      version: 6,
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        sync: { groupId: 'group-1', syncedVersion: 5 },
        // The assignment's own marker is what gates the artifact scan now.
        mediaResponseEnabled: true,
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);
    mockGetDocs.mockResolvedValueOnce({ docs: [] }).mockResolvedValueOnce({
      docs: [
        {
          data: () => ({
            answers: [{ questionId: 'q1', artifacts: [{ id: 'a1' }] }],
          }),
        },
      ],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    // Deleting the marker here hid the grader, withheld the score and denied
    // playback for takes the student already committed.
    expect(
      (sessionCall[1] as { mediaResponseEnabled: unknown }).mediaResponseEnabled
    ).toBe(true);
  });

  it('clears mediaResponseEnabled when no response carries an artifact', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [],
      version: 7,
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        id: ASSIGNMENT_ID,
        teacherUid: TEACHER_UID,
        sync: { groupId: 'group-1', syncedVersion: 6 },
        mediaResponseEnabled: true,
      }),
    });
    mockGetDoc.mockResolvedValueOnce(NO_SESSION_SNAP);
    mockGetDocs.mockResolvedValueOnce({ docs: [] }).mockResolvedValueOnce({
      docs: [{ data: () => ({ answers: [{ questionId: 'q1' }] }) }],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(
      (sessionCall[1] as { mediaResponseEnabled: unknown }).mediaResponseEnabled
    ).not.toBe(true);
  });

  it('scans no responses for artifacts when the assignment never recorded', async () => {
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [],
      version: 8,
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 7 },
          // No mirror field — falls back to the session, which also never recorded.
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ mediaResponseEnabled: undefined }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    // Only the preSyncVersion==0 tagging query — no all-responses artifact scan.
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
  });

  it('strands committed takes on a pre-existing assignment doc with no mirror field', async () => {
    // The assignment doc predates the mediaResponseEnabled mirror entirely
    // (undefined, not false) — the session doc is the only place recording
    // history survives, so it must be consulted before the marker is wiped.
    const { pullSyncedQuizContent } =
      await import('@/hooks/useSyncedQuizGroups');
    (pullSyncedQuizContent as Mock).mockResolvedValueOnce({
      title: 'T',
      questions: [],
      version: 9,
    });
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          id: ASSIGNMENT_ID,
          teacherUid: TEACHER_UID,
          sync: { groupId: 'group-1', syncedVersion: 8 },
          // No mediaResponseEnabled key at all — a doc written before the mirror existed.
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ mediaResponseEnabled: true }),
      });
    mockGetDocs.mockResolvedValueOnce({ docs: [] }).mockResolvedValueOnce({
      docs: [
        {
          data: () => ({
            answers: [{ questionId: 'q1', artifacts: [{ id: 'a1' }] }],
          }),
        },
      ],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.syncAssignmentToLatest(ASSIGNMENT_ID);
    });

    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/quiz_assignments/`)
    );
    if (!assignmentCall)
      throw new Error('expected batch.update on assignment doc');
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    // Both writes must keep the marker true — clearing it would strand the committed take.
    expect(
      (assignmentCall[1] as { mediaResponseEnabled: unknown })
        .mediaResponseEnabled
    ).toBe(true);
    expect(
      (sessionCall[1] as { mediaResponseEnabled: unknown }).mediaResponseEnabled
    ).toBe(true);
  });
});

describe('useQuizAssignments - publishAssignmentScores', () => {
  const batchUpdate = vi.fn();
  const batchCommit = vi.fn();
  const mockGetDocs = getDocs as Mock;

  // A small canonical quiz used across the publish tests. Two MC questions,
  // 1 point each, so the published-score arithmetic is easy to assert.
  const quizData = {
    id: 'quiz-1',
    title: 'Test Quiz',
    questions: [
      {
        id: 'q0',
        text: 'Q0',
        type: 'MC' as const,
        correctAnswer: 'a',
        incorrectAnswers: ['b', 'c', 'd'],
        timeLimit: 30,
        points: 1,
      },
      {
        id: 'q1',
        text: 'Q1',
        type: 'MC' as const,
        correctAnswer: 'b',
        incorrectAnswers: ['a', 'c', 'd'],
        timeLimit: 30,
        points: 1,
      },
    ],
    createdAt: 0,
    updatedAt: 0,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      commit: batchCommit,
    });
    // Assignment doc read by publishAssignmentScores for `overridesByStudentUid`.
    mockGetDoc.mockResolvedValue({ data: () => ({}) });
  });

  it('unpublishAssignmentScores clears flags via deleteField on both docs', async () => {
    const refKeyed = { id: 'r-keyed' };
    const refPlain = { id: 'r-plain' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        { ref: refKeyed, data: () => ({ revealedAnswers: { q0: 'a' } }) },
        { ref: refPlain, data: () => ({ score: 50 }) },
      ],
    });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.unpublishAssignmentScores(ASSIGNMENT_ID);
    });

    // One batch; only the response carrying an answer key is touched.
    expect(batchCommit).toHaveBeenCalledTimes(1);
    expect(
      batchUpdate.mock.calls.find(([ref]) => ref === refKeyed)?.[1]
    ).toEqual({
      revealedAnswers: DELETE_FIELD_SENTINEL,
      revealedRubricExamples: DELETE_FIELD_SENTINEL,
      revealedExplanations: DELETE_FIELD_SENTINEL,
      revealedRubrics: DELETE_FIELD_SENTINEL,
    });
    expect(
      batchUpdate.mock.calls.find(([ref]) => ref === refPlain)
    ).toBeUndefined();

    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/quiz_assignments/`)
    );
    if (!assignmentCall) {
      throw new Error('expected batch.update on assignment doc');
    }
    expect(assignmentCall[1]).toMatchObject({
      scoreVisibility: DELETE_FIELD_SENTINEL,
      scorePublishedAt: DELETE_FIELD_SENTINEL,
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) {
      throw new Error('expected batch.update on session doc');
    }
    expect(sessionCall[1]).toMatchObject({
      scoreVisibility: DELETE_FIELD_SENTINEL,
      scorePublishedAt: DELETE_FIELD_SENTINEL,
      revealedAnswers: DELETE_FIELD_SENTINEL,
    });
  });

  it('unpublishAssignmentScores is idempotent — second call still writes the same patch', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.unpublishAssignmentScores(ASSIGNMENT_ID);
      await result.current.unpublishAssignmentScores(ASSIGNMENT_ID);
    });
    expect(batchCommit).toHaveBeenCalledTimes(2);
  });

  it("publishAssignmentScores rejects visibility 'none' at runtime", async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await expect(
        // Bypass the `Exclude<…, 'none'>` type guard at runtime.
        (
          result.current.publishAssignmentScores as unknown as (
            id: string,
            data: unknown,
            v: string
          ) => Promise<unknown>
        )(ASSIGNMENT_ID, quizData, 'none')
      ).rejects.toThrow(/unpublishAssignmentScores/);
    });
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('grades responses at score-only without putting right/wrong on the student-readable doc', async () => {
    // Two responses: a perfect 2/2 and a partial 1/2. Score is the percentage.
    const refPerfect = { id: 'r-perfect' };
    const refPartial = { id: 'r-partial' };
    const refBlank = { id: 'r-blank' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refPerfect,
          data: () => ({
            studentUid: 's1',
            answers: [
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
              { questionId: 'q1', answer: 'b', answeredAt: 2 },
            ],
          }),
        },
        {
          ref: refPartial,
          data: () => ({
            studentUid: 's2',
            answers: [
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
              { questionId: 'q1', answer: 'wrong', answeredAt: 2 },
            ],
          }),
        },
        // Student who joined but never answered — both questions count
        // toward the denominator so the score is 0 / 2 = 0%.
        {
          ref: refBlank,
          data: () => ({
            studentUid: 's3',
            answers: [],
          }),
        },
      ],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      const outcome = await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        quizData,
        'score-only'
      );
      expect(outcome).toEqual({ responsesUpdated: 3, paperResponses: 0 });
    });

    expect(batchCommit).toHaveBeenCalledTimes(1);

    // Session should NOT carry revealedAnswers on score-only — the
    // implementation deleteField()s it for any visibility level below
    // the highest one.
    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected session update');
    expect(sessionCall[1]).toMatchObject({
      scoreVisibility: 'score-only',
      revealedAnswers: DELETE_FIELD_SENTINEL,
    });
    // `scorePublishedAt` must mirror onto the session doc — the
    // student's `parsePublicationFields` rule requires BOTH fields,
    // and the student listener only sees the session doc. Skipping
    // this mirror leaves every student stuck on "Not graded".
    expect(
      (sessionCall[1] as { scorePublishedAt?: unknown }).scorePublishedAt
    ).toBeTypeOf('number');

    // Per-response patches carry the computed score, but score-only keeps
    // right/wrong off the doc the student reads. Locate by ref so the
    // order in mock.calls doesn't matter.
    const perfectCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refPerfect
    );
    const partialCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refPartial
    );
    const blankCall = batchUpdate.mock.calls.find(([ref]) => ref === refBlank);
    if (!perfectCall || !partialCall || !blankCall) {
      throw new Error('expected updates on all three response refs');
    }
    expect(perfectCall[1]).toMatchObject({ score: 100 });
    expect(partialCall[1]).toMatchObject({ score: 50 });
    for (const call of [perfectCall, partialCall]) {
      const answers = (call[1] as { answers: Record<string, unknown>[] })
        .answers;
      expect(answers.map((a) => a.questionId)).toEqual(['q0', 'q1']);
      for (const a of answers) expect(a).not.toHaveProperty('isCorrect');
    }
    expect(blankCall[1]).toMatchObject({ score: 0, answers: [] });
  });

  it('keeps per-answer isCorrect at a level that shows responses', async () => {
    const ref = { id: 'r1' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref,
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
              { questionId: 'q1', answer: 'wrong', answeredAt: 2 },
            ],
          }),
        },
      ],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        quizData,
        'score-and-responses'
      );
    });

    const patch = batchUpdate.mock.calls.find(([r]) => r === ref)?.[1] as {
      answers: { questionId: string; isCorrect?: boolean }[];
    };
    expect(patch.answers).toEqual([
      expect.objectContaining({ questionId: 'q0', isCorrect: true }),
      expect.objectContaining({ questionId: 'q1', isCorrect: false }),
    ]);
  });

  it('keeps isCorrect at score-only for a student whose own publish shows responses', async () => {
    const shown = { id: 'r-shown' };
    const follows = { id: 'r-follows' };
    const answers = [{ questionId: 'q0', answer: 'a', answeredAt: 1 }];
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: shown,
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers,
            resultsOverride: {
              mode: 'shown',
              visibility: 'score-and-responses',
              publishedAt: 1,
              expiresAt: null,
            },
          }),
        },
        {
          ref: follows,
          data: () => ({ studentUid: 's2', status: 'completed', answers }),
        },
      ],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        quizData,
        'score-only'
      );
    });

    const answersOf = (ref: object) =>
      (
        batchUpdate.mock.calls.find(([r]) => r === ref)?.[1] as {
          answers: Record<string, unknown>[];
        }
      ).answers;
    expect(answersOf(shown)[0]).toMatchObject({ isCorrect: true });
    expect(answersOf(follows)[0]).not.toHaveProperty('isCorrect');
  });

  it('writes the answer key to each response, not the session, on score-responses-and-answers publish', async () => {
    const ref = { id: 'r1' };
    const openRef = { id: 'r-open' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref,
          data: () => ({ studentUid: 's1', status: 'completed', answers: [] }),
        },
        {
          ref: openRef,
          data: () => ({
            studentUid: 's2',
            status: 'in-progress',
            answers: [],
          }),
        },
      ],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        quizData,
        'score-responses-and-answers'
      );
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!sessionCall) throw new Error('expected session update');
    expect(sessionCall[1]).toMatchObject({
      scoreVisibility: 'score-responses-and-answers',
      revealedAnswers: DELETE_FIELD_SENTINEL,
    });
    expect(batchUpdate.mock.calls.find(([r]) => r === ref)?.[1]).toMatchObject({
      revealedAnswers: { q0: 'a', q1: 'b' },
    });
    expect(
      batchUpdate.mock.calls.find(([r]) => r === openRef)?.[1]
    ).toMatchObject({ revealedAnswers: DELETE_FIELD_SENTINEL });
  });

  it('chunks response writes across multiple batches when there are more than 398 responses', async () => {
    // 500 responses — exceeds the 400-write batch budget after the
    // assignment + session writes consume 2 slots, so the remaining
    // 102 spill into a second batch.
    const responseDocs = Array.from({ length: 500 }, (_, i) => ({
      ref: { id: `r${i}` },
      data: () => ({
        studentUid: `s${i}`,
        answers: [{ questionId: 'q0', answer: 'a', answeredAt: 1 }],
      }),
    }));
    // The publish read pages with limit(500): a first full 500-doc page is
    // followed by a second (empty) page that terminates the cursor loop.
    mockGetDocs
      .mockResolvedValueOnce({ docs: responseDocs })
      .mockResolvedValueOnce({ docs: [] });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      const outcome = await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        quizData,
        'score-only'
      );
      expect(outcome).toEqual({ responsesUpdated: 500, paperResponses: 0 });
    });

    // First batch + at least one continuation batch.
    expect(batchCommit.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('does not inflate pointsMax when quizData.questions contains a duplicate question id (dedup guard)', async () => {
    // Regression test for the unanswered-questions denominator-inflation bug.
    //
    // If `quizData.questions` contains a duplicate question id (possible when
    // a Drive export writes the same question twice via an arrayUnion-style
    // race), iterating the raw array for unanswered questions adds that
    // question's points to `pointsMax` twice. This inflates the denominator
    // and silently deflates the student's published score.
    //
    // Fix: iterate `questionsById` (the deduped Map) instead of the raw array,
    // mirroring the identical fix in useVideoActivityAssignments (#1728, #1787).
    //
    // Scenario: 2 distinct questions (q0 = 1pt, q1 = 2pt) but q1 appears
    // twice in the raw questions array. A student answers q0 correctly (1/1pt)
    // and skips q1. Correct denominator = 1 + 2 = 3 → score = 33%.
    // Buggy denominator = 1 + 2 + 2 = 5 → score = 20% (wrong — deflated).
    const dupQuizData = {
      id: 'quiz-dup',
      title: 'Dup Quiz',
      questions: [
        {
          id: 'q0',
          text: 'Q0',
          type: 'MC' as const,
          correctAnswer: 'a',
          incorrectAnswers: ['b'],
          timeLimit: 30,
          points: 1,
        },
        {
          id: 'q1',
          text: 'Q1',
          type: 'MC' as const,
          correctAnswer: 'b',
          incorrectAnswers: ['a'],
          timeLimit: 30,
          points: 2,
        },
        // Duplicate of q1 — same id, simulates a Drive arrayUnion race.
        {
          id: 'q1',
          text: 'Q1 (dup)',
          type: 'MC' as const,
          correctAnswer: 'b',
          incorrectAnswers: ['a'],
          timeLimit: 30,
          points: 2,
        },
      ],
      createdAt: 0,
      updatedAt: 0,
    };

    const refStudent = { id: 'r-student' };
    // Student answers q0 correctly and leaves q1 unanswered.
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            answers: [{ questionId: 'q0', answer: 'a', answeredAt: 1 }],
          }),
        },
      ],
    });

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        dupQuizData,
        'score-only'
      );
    });

    const studentCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!studentCall)
      throw new Error('expected update on student response ref');

    // Correct: 1pt earned / 3pt total (q0=1 + q1=2; q1 dup must not be
    // counted) = 33%. The bug would produce 1/5 = 20%.
    expect((studentCall[1] as { score: number }).score).toBe(33);
  });
});

// ---------------------------------------------------------------------------
// createAssignment — PLC dashboard index side effect
// ---------------------------------------------------------------------------
//
// When the new assignment opts into PLC mode (`settings.plc` is present),
// `createAssignment` writes a snapshot under `plcs/{plcId}/assignment_index`
// so every PLC member sees the assignment on the PLC Dashboard's
// Completed Assignments tab. These tests pin the contract:
//
//   - The write fires only when `settings.plc` is set (no PLC linkage =
//     no index churn for solo assignments).
//   - The payload carries the assignment id (matches the source doc),
//     the per-assignment Google Sheets URL (which the security rule
//     validates against the trusted docs.google.com/spreadsheets prefix),
//     and a snapshot of the owner's identity from `auth.currentUser`.
//
// We mock `writePlcAssignmentIndexEntry` rather than hitting Firestore
// so the assertions describe the integration boundary, not the helper's
// internals. The helper itself is tested separately in
// `tests/hooks/usePlcAssignmentIndex.test.ts`.
describe('useQuizAssignments - createAssignment (PLC index side effect)', () => {
  const batchSet = vi.fn();
  const batchCommit = vi.fn();
  const mockGetDocs = getDocs as Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockReturnValue('coll-ref');
    mockOnSnapshot.mockReturnValue(() => undefined);
    // allocateJoinCode probes for code collisions; return empty so the
    // first generated code wins.
    mockGetDocs.mockResolvedValue({ docs: [], empty: true });
    batchSet.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      set: batchSet,
      update: vi.fn(),
      commit: batchCommit,
    });
    writePlcAssignmentIndexEntryMock.mockReset().mockResolvedValue(undefined);
    authMock.currentUser = {
      displayName: 'Alice Owner',
      email: 'Alice@Example.com',
    };
  });

  const QUIZ = {
    id: 'quiz-1',
    title: 'Fractions Quick Check',
    driveFileId: 'drive-1',
    questions: [],
  };

  function plcSettings() {
    return {
      sessionMode: 'teacher' as const,
      sessionOptions: {},
      plc: {
        id: 'plc-42',
        name: 'Math PLC',
        sheetUrl: 'https://docs.google.com/spreadsheets/d/plc-42-sheet',
        memberEmails: ['a@x.com', 'b@x.com'],
      },
    };
  }

  function findSessionSet(): Record<string, unknown> {
    const call = batchSet.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.startsWith('quiz_sessions/')
    );
    if (!call) throw new Error('expected batch.set on session doc');
    return call[1] as Record<string, unknown>;
  }

  it('snapshots readAloudAll and the quiz language onto the session doc', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(
        { ...QUIZ, language: 'es-US' },
        {
          sessionMode: 'student',
          sessionOptions: { readAloudAll: true },
        }
      );
    });
    expect(findSessionSet()).toMatchObject({
      readAloudAll: true,
      language: 'es-US',
    });
  });

  it('leaves readAloudAll off a staff assignment', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(
        QUIZ,
        { sessionMode: 'student', sessionOptions: { readAloudAll: true } },
        { audience: 'staff' }
      );
    });
    expect(findSessionSet()).not.toHaveProperty('readAloudAll');
  });

  it('writes neither readAloudAll nor language when the quiz has no read-aloud settings', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: { readAloudAll: false },
      });
    });
    const session = findSessionSet();
    expect(session).not.toHaveProperty('readAloudAll');
    expect(session).not.toHaveProperty('language');
  });

  it('writes handRaiseEnabled only when the teacher opted in', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: { handRaiseEnabled: true },
      });
    });
    expect(findSessionSet()).toMatchObject({ handRaiseEnabled: true });
  });

  it('omits handRaiseEnabled when the teacher left it off', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: {},
      });
    });
    expect(findSessionSet()).not.toHaveProperty('handRaiseEnabled');
  });

  // The admin gate resolves against org membership buildings, so a teacher who
  // clears their Profile building filter still gets their building's mode.
  function gateWrapper(value: Partial<AuthContextType>) {
    const GateWrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        AuthContext.Provider,
        { value: value as AuthContextType },
        children
      );
    GateWrapper.displayName = 'GateWrapper';
    return GateWrapper;
  }

  const gateAuth = (
    mode: string,
    overrides: Partial<AuthContextType> = {}
  ): Partial<AuthContextType> => ({
    user: { uid: TEACHER_UID } as AuthContextType['user'],
    profileLoaded: true,
    roleResolved: true,
    featurePermissionsLoaded: true,
    buildingIds: ['b1'],
    selectedBuildings: [],
    featurePermissions: [
      {
        widgetType: 'quiz',
        accessLevel: 'public',
        betaUsers: [],
        enabled: true,
        config: { buildingDefaults: { b1: { handRaiseMode: mode } } },
      },
    ] as unknown as AuthContextType['featurePermissions'],
    ...overrides,
  });

  it.each([
    [false, false],
    [true, true],
  ])(
    'stamps allowAnonymousJoin=%s from the teacher anonymous-join gate',
    async (granted, expected) => {
      const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
        wrapper: gateWrapper(
          gateAuth('teacher-choice', {
            canAccessFeature: (id: string) =>
              id === 'anonymous-join' ? granted : false,
          })
        ),
      });
      await act(async () => {
        await result.current.createAssignment(QUIZ, {
          sessionMode: 'teacher',
          sessionOptions: {},
        });
      });
      expect(findSessionSet()).toMatchObject({ allowAnonymousJoin: expected });
    }
  );

  it('applies force-off from the membership building even with no selected buildings', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: gateWrapper(gateAuth('force-off')),
    });
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: { handRaiseEnabled: true },
      });
    });
    expect(findSessionSet()).not.toHaveProperty('handRaiseEnabled');
  });

  it('applies force-on from the membership building without a teacher opt-in', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: gateWrapper(gateAuth('force-on')),
    });
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: {},
      });
    });
    expect(findSessionSet()).toMatchObject({ handRaiseEnabled: true });
  });

  it('waits for the org-membership snapshot before resolving the gate', async () => {
    const pending = gateAuth('force-off', {
      roleResolved: false,
      buildingIds: [],
    });
    const { result, rerender } = renderHook(
      () => useQuizAssignments(TEACHER_UID),
      { wrapper: gateWrapper(pending) }
    );
    let created: Promise<unknown> | undefined;
    await act(async () => {
      created = result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: { handRaiseEnabled: true },
      });
      await Promise.resolve();
    });
    await act(async () => {
      rerender();
      Object.assign(pending, { roleResolved: true, buildingIds: ['b1'] });
      rerender();
      await created;
    });
    expect(findSessionSet()).not.toHaveProperty('handRaiseEnabled');
  });

  it('never enables raise hand on a view-only share, even under force-on', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: gateWrapper(gateAuth('force-on')),
    });
    await act(async () => {
      await result.current.createAssignment(
        QUIZ,
        {
          sessionMode: 'teacher',
          sessionOptions: { handRaiseEnabled: true },
        },
        { mode: 'view-only' }
      );
    });
    expect(findSessionSet()).not.toHaveProperty('handRaiseEnabled');
  });

  it('mints the session with blockCopyPaste:true when the option is set', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: { blockCopyPaste: true },
      });
    });
    expect(findSessionSet()).toMatchObject({ blockCopyPaste: true });
  });

  it('defaults blockCopyPaste to false when the option is omitted', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: {},
      });
    });
    expect(findSessionSet()).toMatchObject({ blockCopyPaste: false });
  });

  const quotesWrapper = (granted: boolean) =>
    gateWrapper(
      gateAuth('teacher-choice', {
        canAccessFeature: (id: string) =>
          id === 'quiz-stimulus-quotes' ? granted : false,
      })
    );

  it('stamps allowStimulusQuotes on a PLC session when the flag is on', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: quotesWrapper(true),
    });
    await act(async () => {
      await result.current.createAssignment(QUIZ, plcSettings());
    });
    expect(findSessionSet()).toMatchObject({ allowStimulusQuotes: true });
  });

  it('keeps a PLC config that turned passage quotes off', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: quotesWrapper(true),
    });
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        ...plcSettings(),
        sessionOptions: { allowStimulusQuotes: false },
      });
    });
    expect(findSessionSet()).toMatchObject({ allowStimulusQuotes: false });
  });

  it('leaves allowStimulusQuotes off a PLC session without the flag', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: quotesWrapper(false),
    });
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        ...plcSettings(),
        sessionOptions: { allowStimulusQuotes: true },
      });
    });
    expect(findSessionSet()).not.toHaveProperty('allowStimulusQuotes');
  });

  const mcaWrapper = (on: string[]) =>
    gateWrapper(
      gateAuth('teacher-choice', {
        canAccessFeature: (id: string) => on.includes(id),
      })
    );

  it('stamps stimulus tabs, one-list Ordering and the review step on every self-paced session', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: mcaWrapper([]),
    });
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'student',
        sessionOptions: {},
      });
    });
    expect(findSessionSet()).toMatchObject({
      stimulusTabs: true,
      orderingList: true,
      reviewStep: true,
    });
  });

  it('never stamps the review step on a teacher-paced session', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: mcaWrapper([]),
    });
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: {},
      });
    });
    expect(findSessionSet()).not.toHaveProperty('reviewStep');
    expect(findSessionSet()).toMatchObject({ orderingList: true });
  });

  it('mirrors showLearningTargets and only projects tags when it is enabled', async () => {
    const taggedQuiz = {
      ...QUIZ,
      questions: [
        {
          id: 'q-target',
          type: 'MC' as const,
          text: 'Targeted question',
          correctAnswer: 'a',
          incorrectAnswers: ['b'],
          timeLimit: 30,
          targets: [
            {
              id: 'lt-1',
              kind: 'personal' as const,
              label: 'Use evidence',
            },
          ],
        },
      ],
    };
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(taggedQuiz, {
        sessionMode: 'student',
        sessionOptions: { showLearningTargets: true },
      });
    });
    const session = findSessionSet();
    expect(session.showLearningTargets).toBe(true);
    expect(
      (session.publicQuestions as Array<{ targets?: unknown[] }>)[0].targets
    ).toHaveLength(1);
  });

  it('keeps learning-target tags out of the student payload by default', async () => {
    const taggedQuiz = {
      ...QUIZ,
      questions: [
        {
          id: 'q-target',
          type: 'MC' as const,
          text: 'Targeted question',
          correctAnswer: 'a',
          incorrectAnswers: ['b'],
          timeLimit: 30,
          targets: [
            {
              id: 'lt-1',
              kind: 'personal' as const,
              label: 'Use evidence',
            },
          ],
        },
      ],
    };
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(taggedQuiz, {
        sessionMode: 'student',
        sessionOptions: {},
      });
    });
    const session = findSessionSet();
    expect(session.showLearningTargets).toBe(false);
    expect(
      (session.publicQuestions as Array<{ targets?: unknown[] }>)[0].targets
    ).toBeUndefined();
  });

  it('opts every new session into the server-side completeness model (completenessModel: 1)', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: {},
      });
    });
    expect(findSessionSet().completenessModel).toBe(1);
  });

  it('does not duplicate a question shown to students when quiz.questions contains a duplicate id (dedup guard)', async () => {
    // Drive-sync duplication or arrayUnion races can write the same question
    // id twice into `quiz.questions` (see quizMaxPoints.test.ts). Without a
    // dedup guard here, the duplicate is shown to the student TWICE and
    // totalQuestions over-counts it, unlike every other question-consuming
    // path in this codebase (quizMaxPoints, buildQuizClassroomGradeEntries,
    // the publish-score path below) which already dedupes by id.
    const dupQuestion = {
      id: 'q-dup',
      type: 'MC' as const,
      text: 'Same question',
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      timeLimit: 30,
    };
    const dupQuiz = {
      id: 'quiz-dup',
      title: 'Dup Quiz',
      driveFileId: 'drive-dup',
      questions: [
        dupQuestion,
        { ...dupQuestion },
        {
          id: 'q-unique',
          type: 'MC' as const,
          text: 'Other question',
          correctAnswer: 'c',
          incorrectAnswers: ['d'],
          timeLimit: 30,
        },
      ],
    };
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(dupQuiz, {
        sessionMode: 'teacher',
        sessionOptions: {},
      });
    });
    const sessionSet = findSessionSet();
    expect(sessionSet.totalQuestions).toBe(2);
    expect(
      (sessionSet.publicQuestions as { id: string }[]).map((q) => q.id)
    ).toEqual(['q-dup', 'q-unique']);
  });

  const mc = (id: string) => ({
    id,
    type: 'MC' as const,
    text: id,
    correctAnswer: 'a',
    incorrectAnswers: ['b'],
    timeLimit: 30,
  });
  const BANK_QUIZ = {
    id: 'quiz-bank',
    title: 'Bank Quiz',
    driveFileId: 'drive-resolved',
    questions: [mc('f1'), mc('p1'), mc('p2'), mc('p3'), mc('f2')],
  };
  const BANK_SLOTS = [
    {
      id: 's1',
      count: 2,
      points: 1,
      poolQuestionIds: ['p1', 'p2', 'p3'],
      position: 1,
    },
  ];

  function findAssignmentSet(): Record<string, unknown> {
    const call = batchSet.mock.calls.find(
      ([ref]) => typeof ref === 'string' && ref.includes('quiz_assignments/')
    );
    if (!call) throw new Error('expected batch.set on assignment doc');
    return call[1] as Record<string, unknown>;
  }

  it('writes bankSlots, a per-attempt totalQuestions and resolvedDriveFileId for bank-draw assignments', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(
        BANK_QUIZ,
        {
          sessionMode: 'student',
          sessionOptions: {},
          resolvedDriveFileId: 'drive-resolved',
        },
        { bankSlots: BANK_SLOTS }
      );
    });
    const session = findSessionSet();
    expect(session.bankSlots).toEqual(BANK_SLOTS);
    // 2 fixed + 2 drawn, not the 5 questions in the pool.
    expect(session.totalQuestions).toBe(4);
    expect((session.publicQuestions as { id: string }[]).length).toBe(5);
    expect(findAssignmentSet()).toMatchObject({
      quizDriveFileId: 'drive-resolved',
      resolvedDriveFileId: 'drive-resolved',
    });
  });

  it('rejects bank-draw assignments that are not self-paced', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await expect(
      result.current.createAssignment(
        BANK_QUIZ,
        { sessionMode: 'teacher', sessionOptions: {} },
        { bankSlots: BANK_SLOTS }
      )
    ).rejects.toThrow('Random bank draws need Assessment Mode');
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('leaves bankSlots and resolvedDriveFileId off assignments without draws', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'student',
        sessionOptions: {},
      });
    });
    expect(findSessionSet()).not.toHaveProperty('bankSlots');
    expect(findAssignmentSet()).not.toHaveProperty('resolvedDriveFileId');
  });

  it('keeps the library file as the quiz and records the frozen copy beside it', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'student',
        sessionOptions: {},
        frozenDriveFileId: 'drive-frozen',
      });
    });
    expect(findAssignmentSet()).toMatchObject({
      quizDriveFileId: QUIZ.driveFileId,
      frozenDriveFileId: 'drive-frozen',
    });
    expect(findAssignmentSet()).not.toHaveProperty('resolvedDriveFileId');
  });

  // The `/quiz` route mounts no AuthProvider, so the media gate is decided
  // here and travels on the session doc as `mediaResponseEnabled`.
  function mediaWrapper(granted: boolean) {
    const value = {
      canAccessQuizMediaResponse: () => granted,
    } as unknown as AuthContextType;
    const MediaWrapper = ({ children }: { children: ReactNode }) =>
      createElement(AuthContext.Provider, { value }, children);
    MediaWrapper.displayName = 'MediaWrapper';
    return MediaWrapper;
  }

  const RECORDING_QUIZ = {
    id: 'quiz-rec',
    title: 'Spoken Quiz',
    driveFileId: 'drive-rec',
    questions: [
      {
        id: 'q-rec',
        type: 'free-response' as const,
        text: 'Say it out loud',
        correctAnswer: '',
        incorrectAnswers: [],
        timeLimit: 30,
        recording: {
          prepSeconds: 30,
          limitSeconds: 60,
          prepExpiry: 'armed' as const,
          takeLimit: null,
        },
      },
    ],
  };

  it('strips the recording block and writes no marker when the gate is closed', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: mediaWrapper(false),
    });
    await act(async () => {
      await result.current.createAssignment(RECORDING_QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: {},
      });
    });
    const sessionSet = findSessionSet();
    const questions = sessionSet.publicQuestions as { recording?: unknown }[];
    expect(questions[0].recording).toBeUndefined();
    expect(sessionSet.mediaResponseEnabled).toBeUndefined();
  });

  it('keeps the recording block and stamps the marker when the gate is open and the session is self-paced', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: mediaWrapper(true),
    });
    await act(async () => {
      await result.current.createAssignment(RECORDING_QUIZ, {
        sessionMode: 'student',
        sessionOptions: {},
      });
    });
    const sessionSet = findSessionSet();
    const questions = sessionSet.publicQuestions as {
      recording?: { limitSeconds: number };
    }[];
    expect(questions[0].recording?.limitSeconds).toBe(60);
    expect(sessionSet.mediaResponseEnabled).toBe(true);
  });

  // Recorded answers are a self-paced feature: a teacher-paced session has
  // no per-student submit, so the Tennessen notice's "cannot be submitted"
  // promise would be false there. Strip the block regardless of the gate.
  it('strips the recording block and writes no marker for a granted teacher whose session is teacher-paced', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: mediaWrapper(true),
    });
    await act(async () => {
      await result.current.createAssignment(RECORDING_QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: {},
      });
    });
    const sessionSet = findSessionSet();
    const questions = sessionSet.publicQuestions as { recording?: unknown }[];
    expect(questions[0].recording).toBeUndefined();
    expect(sessionSet.mediaResponseEnabled).toBeUndefined();
  });

  it('strips the recording block and writes no marker for a granted teacher whose session is auto-paced', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: mediaWrapper(true),
    });
    await act(async () => {
      await result.current.createAssignment(RECORDING_QUIZ, {
        sessionMode: 'auto',
        sessionOptions: {},
      });
    });
    const sessionSet = findSessionSet();
    const questions = sessionSet.publicQuestions as { recording?: unknown }[];
    expect(questions[0].recording).toBeUndefined();
    expect(sessionSet.mediaResponseEnabled).toBeUndefined();
  });

  it('writes no marker for a granted teacher whose quiz has no recording block', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID), {
      wrapper: mediaWrapper(true),
    });
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: {},
      });
    });
    expect(findSessionSet().mediaResponseEnabled).toBeUndefined();
  });

  it('never writes a quiz assignment_index entry, even when settings.plc is set', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, plcSettings());
    });
    // Quiz pooling now rides `plcId` on the session doc (plan D1/D9); the
    // per-assignment index is video-activity only.
    expect(writePlcAssignmentIndexEntryMock).not.toHaveBeenCalled();
  });

  it('does NOT write an index entry when settings.plc is absent (solo assignment)', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, {
        sessionMode: 'teacher',
        sessionOptions: {},
        // No `plc` field — solo assignment, no PLC dashboard surfacing.
      });
    });

    // No PLC linkage = no churn on any PLC's assignment_index.
    // Without this guard, every solo assignment would either crash (no
    // plcId) or write to a phantom PLC.
    expect(writePlcAssignmentIndexEntryMock).not.toHaveBeenCalled();
    // Same posture for the Phase 3 template write — solo assignments
    // never become PLC-authored templates.
    expect(writePlcAssignmentTemplateMock).not.toHaveBeenCalled();
  });

  it('Phase 3: writes a PLC assignment template when settings.plc + plcTemplateSyncGroupId are set', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, plcSettings(), {
        plcTemplateSyncGroupId: 'sync-group-abc',
      });
    });

    // Single template write per PLC-mode assignment authored from
    // scratch. Teammates pick the template up from the Library sub-tab.
    expect(writePlcAssignmentTemplateMock).toHaveBeenCalledTimes(1);
    const [plcId, uid, input] = writePlcAssignmentTemplateMock.mock.calls[0];
    expect(plcId).toBe('plc-42');
    expect(uid).toBe(TEACHER_UID);
    expect(input).toMatchObject({
      quizId: 'quiz-1',
      quizTitle: 'Fractions Quick Check',
      syncGroupId: 'sync-group-abc',
      sessionMode: 'teacher',
      sharedByName: 'Alice Owner',
      sharedByEmail: 'alice@example.com',
    });
    // Template id must be a fresh uuid, not the source assignment id —
    // sharing the same quiz to multiple PLCs (or re-sharing after an
    // unshare) needs a unique id per template doc.
    expect(typeof input.plcAssignmentId).toBe('string');
    expect((input.plcAssignmentId as string).length).toBeGreaterThan(0);
  });

  it('Phase 3: skips the template write when skipPlcTemplateWrite is true (Library import re-entry)', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, plcSettings(), {
        plcTemplateSyncGroupId: 'sync-group-abc',
        skipPlcTemplateWrite: true,
      });
    });

    // Picking up an existing template from the PLC Library sub-tab must
    // NOT recursively author another template. The skip flag is the
    // contract that prevents the Library list from doubling on every
    // teammate import.
    expect(writePlcAssignmentTemplateMock).not.toHaveBeenCalled();
    expect(writePlcAssignmentIndexEntryMock).not.toHaveBeenCalled();
  });

  it('Phase 3: skips the template write when no syncGroupId is resolvable', async () => {
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.createAssignment(QUIZ, plcSettings(), {
        // No `plcTemplateSyncGroupId`, no `syncedFrom` — the source quiz
        // isn't yet synced. The hook can't promote a Drive-only quiz to
        // a synced group from here (no Drive content in scope), so it
        // skips the template write rather than minting an unusable stub.
      });
    });

    expect(writePlcAssignmentTemplateMock).not.toHaveBeenCalled();
    expect(writePlcAssignmentIndexEntryMock).not.toHaveBeenCalled();
  });
});
