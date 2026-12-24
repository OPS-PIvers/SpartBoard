import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type Mock,
  type MockInstance,
} from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  writeBatch,
} from 'firebase/firestore';
import {
  useGuidedLearningAssignments,
  formatCanonicalAnswer,
} from '@/hooks/useGuidedLearningAssignments';
import type {
  GuidedLearningSet,
  GuidedLearningStep,
  GuidedLearningQuestion,
  TurnInStamp,
} from '@/types';
import { glGradeDoc } from '@/utils/guidedLearningGradeDocs';

const DELETE_FIELD_SENTINEL = Symbol('test:deleteField()');

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  deleteField: vi.fn(() => DELETE_FIELD_SENTINEL),
  doc: vi.fn(),
  documentId: vi.fn(() => '__documentId'),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(() => vi.fn()),
  where: vi.fn(),
  query: vi.fn(),
  startAfter: vi.fn(),
  orderBy: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
}));

vi.mock('./useSessionViewCount', () => ({
  invalidateSessionViewCount: vi.fn(),
}));

vi.mock('./useGuidedLearningSession', async () => {
  const actual = await vi.importActual<
    typeof import('@/hooks/useGuidedLearningSession')
  >('@/hooks/useGuidedLearningSession');
  return {
    isAnswerCorrect: actual.isAnswerCorrect,
    dedupeStepsById: actual.dedupeStepsById,
  };
});

const TEACHER_UID = 'teacher-1';
const ASSIGNMENT_ID = 'assignment-xyz';

const mockDoc = doc as Mock;
const mockCollection = collection as Mock;
const mockOnSnapshot = onSnapshot as Mock;
const mockWriteBatch = writeBatch as Mock;
const mockGetDocs = getDocs as Mock;
const mockGetDoc = getDoc as Mock;

function mcStep(
  id: string,
  correct: string,
  choices: string[]
): GuidedLearningStep {
  return {
    id,
    xPct: 0,
    yPct: 0,
    imageIndex: 0,
    interactionType: 'question',
    question: {
      type: 'multiple-choice',
      text: `Question ${id}`,
      choices,
      correctAnswer: correct,
    },
  };
}

function mcSet(steps: GuidedLearningStep[]): GuidedLearningSet {
  return {
    id: 'set-1',
    title: 'Test Set',
    imageUrls: [],
    steps,
    mode: 'guided',
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('useGuidedLearningAssignments — publish / unpublish', () => {
  const batchUpdate = vi.fn();
  const batchSet = vi.fn();
  const batchDelete = vi.fn();
  const batchCommit = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockOnSnapshot.mockImplementation(
      (_q: unknown, onNext: (snap: { docs: [] }) => void) => {
        onNext({ docs: [] });
        return () => undefined;
      }
    );
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      set: batchSet,
      delete: batchDelete,
      commit: batchCommit,
    });
  });

  it('unpublishAssignmentScores clears flags via deleteField on both docs', async () => {
    const refKeyed = { id: 'r-keyed' };
    const refPlain = { id: 'r-plain' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        { ref: refKeyed, data: () => ({ revealedAnswers: { s0: 'a' } }) },
        { ref: refPlain, data: () => ({}) },
      ],
    });
    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.unpublishAssignmentScores(ASSIGNMENT_ID);
    });

    expect(batchCommit).toHaveBeenCalledTimes(2);
    expect(batchUpdate).toHaveBeenCalledWith(refKeyed, {
      revealedAnswers: DELETE_FIELD_SENTINEL,
    });
    expect(batchUpdate.mock.calls.some(([ref]) => ref === refPlain)).toBe(
      false
    );

    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/guided_learning_assignments/`)
    );
    if (!assignmentCall)
      throw new Error('expected batch.update on assignment doc');
    expect(assignmentCall[1]).toMatchObject({
      scoreVisibility: DELETE_FIELD_SENTINEL,
      scorePublishedAt: DELETE_FIELD_SENTINEL,
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' && ref.startsWith('guided_learning_sessions/')
    );
    if (!sessionCall) throw new Error('expected batch.update on session doc');
    expect(sessionCall[1]).toMatchObject({
      scoreVisibility: DELETE_FIELD_SENTINEL,
      revealedAnswers: DELETE_FIELD_SENTINEL,
    });
  });

  it('unpublishAssignmentScores is idempotent', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.unpublishAssignmentScores(ASSIGNMENT_ID);
      await result.current.unpublishAssignmentScores(ASSIGNMENT_ID);
    });
    expect(batchCommit).toHaveBeenCalledTimes(2);
  });

  it('publishAssignmentScores writes the same score to each response and its grade doc', async () => {
    const set = mcSet([
      mcStep('s0', 'a', ['a', 'b']),
      mcStep('s1', 'b', ['a', 'b']),
    ]);
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          id: 'u1',
          ref: 'response-u1',
          data: () => ({
            studentAnonymousId: 'u1',
            startedAt: 1,
            completedAt: 2,
            score: null,
            answers: [{ stepId: 's0', answer: 'a', isCorrect: null }],
          }),
        },
      ],
    });
    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        set,
        'score-only'
      );
    });
    expect(batchUpdate).toHaveBeenCalledWith(
      'response-u1',
      expect.objectContaining({ score: 50 })
    );
    expect(batchSet).toHaveBeenCalledWith(
      `guided_learning_sessions/${ASSIGNMENT_ID}/grades/u1`,
      { score: 50, attempt: 0, updatedAt: expect.any(Number) as number }
    );
  });

  it('stamps the grade doc no earlier than the server turn-in time', () => {
    const at = Date.now() + 3_600_000;
    expect(
      glGradeDoc({ completedAt: 1, turnIn: { at } as TurnInStamp }, 50, 10)
        .updatedAt
    ).toBe(at);
  });

  it('stamps a resubmitted response no earlier than its new completedAt', () => {
    const completedAt = Date.now() + 3_600_000;
    expect(
      glGradeDoc({ completedAt, turnIn: { at: 1 } as TurnInStamp }, 50, 10)
        .updatedAt
    ).toBe(completedAt);
  });

  it('deleteAssignment deletes each response and its grade doc together', async () => {
    mockGetDocs.mockResolvedValueOnce({
      docs: [{ id: 'u1', ref: 'response-u1', data: () => ({}) }],
    });
    vi.mocked(getDoc).mockResolvedValueOnce({
      data: () => undefined,
    } as Awaited<ReturnType<typeof getDoc>>);
    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.deleteAssignment(ASSIGNMENT_ID);
    });
    expect(batchDelete).toHaveBeenCalledWith('response-u1');
    expect(batchDelete).toHaveBeenCalledWith(
      `guided_learning_sessions/${ASSIGNMENT_ID}/grades/u1`
    );
  });

  it("publishAssignmentScores rejects visibility 'none' at runtime", async () => {
    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await expect(
        (
          result.current.publishAssignmentScores as unknown as (
            id: string,
            data: unknown,
            v: string
          ) => Promise<unknown>
        )(ASSIGNMENT_ID, mcSet([]), 'none')
      ).rejects.toThrow(/unpublishAssignmentScores/);
    });
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('grades responses and writes per-step isCorrect on score-only publish', async () => {
    const set = mcSet([
      mcStep('s0', 'a', ['a', 'b']),
      mcStep('s1', 'b', ['a', 'b']),
    ]);
    const refPerfect = { id: 'r-perfect' };
    const refPartial = { id: 'r-partial' };
    const refBlank = { id: 'r-blank' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refPerfect,
          data: () => ({
            studentAnonymousId: 'u1',
            startedAt: 1,
            completedAt: 2,
            score: null,
            answers: [
              { stepId: 's0', answer: 'a', isCorrect: null },
              { stepId: 's1', answer: 'b', isCorrect: null },
            ],
          }),
        },
        {
          ref: refPartial,
          data: () => ({
            studentAnonymousId: 'u2',
            startedAt: 1,
            completedAt: 2,
            score: null,
            answers: [
              { stepId: 's0', answer: 'a', isCorrect: null },
              { stepId: 's1', answer: 'wrong', isCorrect: null },
            ],
          }),
        },
        {
          ref: refBlank,
          data: () => ({
            studentAnonymousId: 'u3',
            startedAt: 1,
            completedAt: 2,
            score: null,
            answers: [],
          }),
        },
      ],
    });

    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      const outcome = await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        set,
        'score-only'
      );
      expect(outcome).toEqual({ responsesUpdated: 3 });
    });

    expect(batchCommit).toHaveBeenCalledTimes(1);

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' && ref.startsWith('guided_learning_sessions/')
    );
    if (!sessionCall) throw new Error('expected session update');
    expect(sessionCall[1]).toMatchObject({
      scoreVisibility: 'score-only',
      revealedAnswers: DELETE_FIELD_SENTINEL,
    });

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
    expect(
      (perfectCall[1] as { answers: { isCorrect: boolean }[] }).answers
    ).toEqual([
      expect.objectContaining({ stepId: 's0', isCorrect: true }),
      expect.objectContaining({ stepId: 's1', isCorrect: true }),
    ]);
    expect(partialCall[1]).toMatchObject({ score: 50 });
    expect(
      (partialCall[1] as { answers: { isCorrect: boolean }[] }).answers
    ).toEqual([
      expect.objectContaining({ stepId: 's0', isCorrect: true }),
      expect.objectContaining({ stepId: 's1', isCorrect: false }),
    ]);
    expect(blankCall[1]).toMatchObject({ score: 0, answers: [] });
  });

  it('leaves answers saved without a submit ungraded', async () => {
    const set = mcSet([mcStep('s0', 'a', ['a', 'b'])]);
    const refDone = { id: 'r-done' };
    const refWorking = { id: 'r-working' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refDone,
          data: () => ({
            studentAnonymousId: 'u1',
            startedAt: 1,
            completedAt: 2,
            score: null,
            answers: [{ stepId: 's0', answer: 'a', isCorrect: null }],
          }),
        },
        {
          ref: refWorking,
          data: () => ({
            studentAnonymousId: 'u2',
            startedAt: 1,
            completedAt: null,
            score: null,
            answers: [{ stepId: 's0', answer: 'a', isCorrect: null }],
          }),
        },
      ],
    });
    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      const outcome = await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        set,
        'score-only'
      );
      expect(outcome).toEqual({ responsesUpdated: 1 });
    });
    expect(batchUpdate.mock.calls.some(([ref]) => ref === refDone)).toBe(true);
    expect(batchUpdate.mock.calls.some(([ref]) => ref === refWorking)).toBe(
      false
    );
  });

  it('puts revealedAnswers on submitted responses, never the session, formatting matching/sorting too', async () => {
    const matching: GuidedLearningQuestion = {
      type: 'matching',
      text: 'Match',
      matchingPairs: [
        { left: 'A', right: '1' },
        { left: 'B', right: '2' },
      ],
    };
    const sorting: GuidedLearningQuestion = {
      type: 'sorting',
      text: 'Sort',
      sortingItems: ['x', 'y', 'z'],
    };
    const set = mcSet([
      mcStep('s0', 'a', ['a', 'b']),
      {
        id: 's1',
        xPct: 0,
        yPct: 0,
        imageIndex: 0,
        interactionType: 'question',
        question: matching,
      },
      {
        id: 's2',
        xPct: 0,
        yPct: 0,
        imageIndex: 0,
        interactionType: 'question',
        question: sorting,
      },
      {
        id: 's3-info',
        xPct: 0,
        yPct: 0,
        imageIndex: 0,
        interactionType: 'text-popover',
      },
    ]);
    const base = {
      studentAnonymousId: 'u',
      startedAt: 1,
      score: null,
      answers: [{ stepId: 's0', answer: 'a', isCorrect: null }],
    };
    const refDone = { id: 'r-done' };
    const refWorking = { id: 'r-working' };
    const refHidden = { id: 'r-hidden' };
    const refLower = { id: 'r-lower' };
    const refExpired = { id: 'r-expired' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        { ref: refDone, data: () => ({ ...base, completedAt: 2 }) },
        { ref: refWorking, data: () => ({ ...base, completedAt: null }) },
        {
          ref: { id: 'r-empty' },
          data: () => ({ ...base, answers: [], completedAt: null }),
        },
        {
          ref: refHidden,
          data: () => ({
            ...base,
            completedAt: 2,
            resultsOverride: { mode: 'hidden' },
          }),
        },
        {
          ref: refLower,
          data: () => ({
            ...base,
            completedAt: 2,
            resultsOverride: {
              mode: 'shown',
              visibility: 'score-only',
              publishedAt: 1,
            },
          }),
        },
        {
          ref: refExpired,
          data: () => ({
            ...base,
            completedAt: 2,
            resultsOverride: { mode: 'hidden', expiresAt: 1 },
          }),
        },
      ],
    });

    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        set,
        'score-responses-and-answers'
      );
    });

    const sessionCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' && ref.startsWith('guided_learning_sessions/')
    );
    if (!sessionCall) throw new Error('expected session update');
    expect(sessionCall[1]).toMatchObject({
      scoreVisibility: 'score-responses-and-answers',
      revealedAnswers: DELETE_FIELD_SENTINEL,
    });
    const patchFor = (ref: unknown) =>
      batchUpdate.mock.calls.find(([r]) => r === ref)?.[1] as
        { revealedAnswers: unknown } | undefined;
    const key = { s0: 'a', s1: 'A → 1\nB → 2', s2: 'x → y → z' };
    for (const ref of [refDone, refExpired, refHidden, refLower])
      expect(patchFor(ref)?.revealedAnswers).toEqual(key);
    expect(patchFor(refWorking)).toBeUndefined();
    const assignmentCall = batchUpdate.mock.calls.find(
      ([ref]) =>
        typeof ref === 'string' &&
        ref.startsWith(`users/${TEACHER_UID}/guided_learning_assignments/`)
    );
    expect(assignmentCall?.[1]).toMatchObject({
      revealedAnswers: key,
      lateRevealIds: ['r-working'],
    });
  });

  it('drops the teacher-only key copy below the answers level and on unpublish', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        mcSet([mcStep('s0', 'a', ['a', 'b'])]),
        'score-and-responses'
      );
      await result.current.unpublishAssignmentScores(ASSIGNMENT_ID);
    });
    const assignmentPatches = batchUpdate.mock.calls
      .filter(
        ([ref]) =>
          typeof ref === 'string' &&
          ref.startsWith(`users/${TEACHER_UID}/guided_learning_assignments/`)
      )
      .map(([, patch]) => patch as { revealedAnswers: unknown });
    expect(assignmentPatches).toHaveLength(2);
    for (const p of assignmentPatches)
      expect(p.revealedAnswers).toBe(DELETE_FIELD_SENTINEL);
  });

  it('clears stale isCorrect when a step no longer exists', async () => {
    const set = mcSet([mcStep('s-keep', 'a', ['a', 'b'])]);
    const refStale = { id: 'r-stale' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStale,
          data: () => ({
            studentAnonymousId: 'u',
            startedAt: 1,
            completedAt: 2,
            score: 100,
            answers: [
              { stepId: 's-keep', answer: 'a', isCorrect: true },
              { stepId: 's-deleted', answer: 'whatever', isCorrect: true },
            ],
          }),
        },
      ],
    });

    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        set,
        'score-and-responses'
      );
    });

    const staleCall = batchUpdate.mock.calls.find(([ref]) => ref === refStale);
    if (!staleCall) throw new Error('expected update on stale response');
    expect(
      (staleCall[1] as { answers: { stepId: string; isCorrect: unknown }[] })
        .answers
    ).toEqual([
      expect.objectContaining({ stepId: 's-keep', isCorrect: true }),
      expect.objectContaining({ stepId: 's-deleted', isCorrect: null }),
    ]);
  });

  it('surfaces a structured "partial publish" error if a chunk batch fails', async () => {
    const set = mcSet([mcStep('s0', 'a', ['a', 'b'])]);
    const responseDocs = Array.from({ length: 500 }, (_, i) => ({
      ref: { id: `r${i}` },
      data: () => ({
        studentAnonymousId: `u${i}`,
        startedAt: 1,
        completedAt: 2,
        score: null,
        answers: [{ stepId: 's0', answer: 'a', isCorrect: null }],
      }),
    }));
    mockGetDocs
      .mockResolvedValueOnce({ docs: responseDocs })
      .mockResolvedValueOnce({ docs: [] });
    batchCommit.mockReset();
    batchCommit
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('quota exceeded'));

    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await expect(
        result.current.publishAssignmentScores(ASSIGNMENT_ID, set, 'score-only')
      ).rejects.toThrow(/Partial publish: \d+ of 500/);
    });
  });
});

describe('formatCanonicalAnswer', () => {
  it('returns the correctAnswer for multiple-choice', () => {
    expect(
      formatCanonicalAnswer(mcStep('s', 'banana', ['apple', 'banana']))
    ).toBe('banana');
  });

  it('joins matching pairs with " → " and newline separators', () => {
    expect(
      formatCanonicalAnswer({
        id: 's',
        xPct: 0,
        yPct: 0,
        imageIndex: 0,
        interactionType: 'question',
        question: {
          type: 'matching',
          text: 'Match',
          matchingPairs: [
            { left: 'cat', right: 'meow' },
            { left: 'dog', right: 'bark' },
          ],
        },
      })
    ).toBe('cat → meow\ndog → bark');
  });

  it('joins sorting items with " → "', () => {
    expect(
      formatCanonicalAnswer({
        id: 's',
        xPct: 0,
        yPct: 0,
        imageIndex: 0,
        interactionType: 'question',
        question: {
          type: 'sorting',
          text: 'Sort',
          sortingItems: ['first', 'second', 'third'],
        },
      })
    ).toBe('first → second → third');
  });

  it('returns null for steps without a question (info hotspots)', () => {
    expect(
      formatCanonicalAnswer({
        id: 's',
        xPct: 0,
        yPct: 0,
        imageIndex: 0,
        interactionType: 'question',
      })
    ).toBeNull();
  });

  it('returns null for matching with no pairs and sorting with no items', () => {
    expect(
      formatCanonicalAnswer({
        id: 's',
        xPct: 0,
        yPct: 0,
        imageIndex: 0,
        interactionType: 'question',
        question: { type: 'matching', text: '', matchingPairs: [] },
      })
    ).toBeNull();
    expect(
      formatCanonicalAnswer({
        id: 's',
        xPct: 0,
        yPct: 0,
        imageIndex: 0,
        interactionType: 'question',
        question: { type: 'sorting', text: '', sortingItems: [] },
      })
    ).toBeNull();
  });
});

describe('useGuidedLearningAssignments — archive', () => {
  const batchUpdate = vi.fn();
  const batchCommit = vi.fn();
  const NOW = 1_800_000_000_000;
  const SESSION_PATH = `guided_learning_sessions/${ASSIGNMENT_ID}`;
  const ROW_PATH = `users/${TEACHER_UID}/guided_learning_assignments/${ASSIGNMENT_ID}`;
  let nowSpy: MockInstance;

  afterEach(() => nowSpy.mockRestore());

  const sessionWith = (data: Record<string, unknown> | null) =>
    mockGetDoc.mockResolvedValue({
      exists: () => data !== null,
      data: () => data ?? undefined,
    });

  const archive = async () => {
    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.archiveAssignment(ASSIGNMENT_ID);
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    nowSpy = vi.spyOn(Date, 'now').mockReturnValue(NOW);
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockOnSnapshot.mockImplementation(
      (_q: unknown, onNext: (snap: { docs: [] }) => void) => {
        onNext({ docs: [] });
        return () => undefined;
      }
    );
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      set: vi.fn(),
      commit: batchCommit,
    });
  });

  it('closes an open session in the same batch as the row', async () => {
    sessionWith({ teacherUid: TEACHER_UID });
    await archive();
    expect(batchUpdate).toHaveBeenCalledWith(ROW_PATH, {
      status: 'archived',
      updatedAt: NOW,
      archivedAt: NOW,
      closeAt: NOW,
    });
    expect(batchUpdate).toHaveBeenCalledWith(SESSION_PATH, { closeAt: NOW });
    expect(batchCommit).toHaveBeenCalledTimes(1);
  });

  it('pulls a later close time forward to now', async () => {
    sessionWith({ teacherUid: TEACHER_UID, closeAt: NOW + 60_000 });
    await archive();
    expect(batchUpdate).toHaveBeenCalledWith(SESSION_PATH, { closeAt: NOW });
  });

  it('keeps an earlier close time', async () => {
    sessionWith({ teacherUid: TEACHER_UID, closeAt: NOW - 60_000 });
    await archive();
    expect(batchUpdate).toHaveBeenCalledTimes(1);
    expect(batchUpdate).toHaveBeenCalledWith(ROW_PATH, {
      status: 'archived',
      updatedAt: NOW,
      archivedAt: NOW,
    });
  });

  it('files the row alone when the session is gone', async () => {
    sessionWith(null);
    await archive();
    expect(batchUpdate).toHaveBeenCalledTimes(1);
    expect(batchUpdate.mock.calls[0][0]).toBe(ROW_PATH);
  });
});
