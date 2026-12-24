import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  writeBatch,
} from 'firebase/firestore';
import { useGuidedLearningAssignments } from '@/hooks/useGuidedLearningAssignments';
import type { GuidedLearningSet, GuidedLearningStep } from '@/types';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  deleteField: vi.fn(() => ({ __deleteFieldSentinel: true })),
  doc: vi.fn(),
  documentId: vi.fn(() => '__documentId'),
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

vi.mock('@/hooks/useSessionViewCount', () => ({
  invalidateSessionViewCount: vi.fn(),
}));

vi.mock('@/hooks/useGuidedLearningSession', async () => {
  const actual = await vi.importActual<
    typeof import('@/hooks/useGuidedLearningSession')
  >('@/hooks/useGuidedLearningSession');
  return {
    isAnswerCorrect: actual.isAnswerCorrect,
    dedupeStepsById: actual.dedupeStepsById,
  };
});

const TEACHER_UID = 'teacher-dedup';
const ASSIGNMENT_ID = 'assign-dedup-gl';

const mockDoc = doc as Mock;
const mockCollection = collection as Mock;
const mockOnSnapshot = onSnapshot as Mock;
const mockWriteBatch = writeBatch as Mock;
const mockGetDocs = getDocs as Mock;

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
    id: 'set-dedup',
    title: 'Dedup Test Set',
    imageUrls: [],
    steps,
    mode: 'guided',
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('useGuidedLearningAssignments — publishAssignmentScores duplicate-answer dedup', () => {
  const batchUpdate = vi.fn();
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
      set: vi.fn(),
      commit: batchCommit,
    });
  });

  it('scores correctly when answers has no duplicates (baseline)', async () => {
    const set = mcSet([
      mcStep('s0', 'a', ['a', 'b']),
      mcStep('s1', 'b', ['a', 'b']),
    ]);
    const refStudent = { id: 'r-baseline' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentAnonymousId: 'u1',
            startedAt: 1,
            completedAt: 2,
            score: null,
            answers: [
              { stepId: 's0', answer: 'a', isCorrect: null },
              { stepId: 's1', answer: 'wrong', isCorrect: null },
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
        'score-only'
      );
    });

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(50);
  });

  it('does NOT inflate score when answers array has a duplicate stepId (arrayUnion race)', async () => {
    const set = mcSet([
      mcStep('s0', 'a', ['a', 'b']),
      mcStep('s1', 'b', ['a', 'b']),
    ]);
    const refStudent = { id: 'r-dup-answer' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentAnonymousId: 'u1',
            startedAt: 1,
            completedAt: 2,
            score: null,
            answers: [
              { stepId: 's0', answer: 'a', isCorrect: null },
              { stepId: 's0', answer: 'a', isCorrect: null },
              { stepId: 's1', answer: 'wrong', isCorrect: null },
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
        'score-only'
      );
    });

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(50);
  });

  it('preserves isCorrect on all duplicate answer entries even though only the first contributes to the score', async () => {
    const set = mcSet([
      mcStep('s0', 'a', ['a', 'b']),
      mcStep('s1', 'b', ['a', 'b']),
    ]);
    const refStudent = { id: 'r-dup-isCorrect' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentAnonymousId: 'u1',
            startedAt: 1,
            completedAt: 2,
            score: null,
            answers: [
              { stepId: 's0', answer: 'a', isCorrect: null },
              { stepId: 's0', answer: 'a', isCorrect: null }, // duplicate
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
        'score-only'
      );
    });

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    const patch = responseCall[1] as {
      score: number;
      answers: Array<{ stepId: string; isCorrect: boolean }>;
    };

    expect(patch.answers).toHaveLength(2);
    expect(patch.answers[0].isCorrect).toBe(true);
    expect(patch.answers[1].isCorrect).toBe(true);

    expect(patch.score).toBe(50);
  });

  it('handles multiple distinct duplicate stepIds in the same response', async () => {
    const set = mcSet([
      mcStep('s0', 'a', ['a', 'b']),
      mcStep('s1', 'b', ['a', 'b']),
    ]);
    const refStudent = { id: 'r-both-dup' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentAnonymousId: 'u1',
            startedAt: 1,
            completedAt: 2,
            score: null,
            answers: [
              { stepId: 's0', answer: 'a', isCorrect: null },
              { stepId: 's0', answer: 'a', isCorrect: null }, // dup
              { stepId: 's1', answer: 'b', isCorrect: null },
              { stepId: 's1', answer: 'b', isCorrect: null }, // dup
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
        'score-only'
      );
    });

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(100);
  });
});

describe('useGuidedLearningAssignments — publishAssignmentScores duplicate STEP definition', () => {
  const batchUpdate = vi.fn();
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
      set: vi.fn(),
      commit: batchCommit,
    });
  });

  it('grades against the FIRST occurrence of a duplicated step id, matching what the student was served', async () => {
    const set = mcSet([
      mcStep('s0', 'a', ['a', 'b']),
      mcStep('s0', 'b', ['a', 'b']), // divergent duplicate — last in the array
    ]);
    const refStudent = { id: 'r-dup-step-def' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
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

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    const patch = responseCall[1] as {
      score: number;
      answers: Array<{ stepId: string; isCorrect: boolean }>;
    };
    expect(patch.answers[0].isCorrect).toBe(true);
    expect(patch.score).toBe(100);
  });
});

describe('useGuidedLearningAssignments — publishAssignmentScores bounded paging', () => {
  const batchUpdate = vi.fn();
  const batchCommit = vi.fn();

  const RESPONSES_PAGE_SIZE = 500;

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
      set: vi.fn(),
      commit: batchCommit,
    });
  });

  it('scores every response across more than one page (limit + cursor paging)', async () => {
    const set = mcSet([mcStep('s0', 'a', ['a', 'b'])]);

    const makeDoc = (i: number) => {
      const ref = { id: `r-${i}` };
      return {
        ref,
        data: () => ({
          studentAnonymousId: `u${i}`,
          startedAt: 1,
          completedAt: 2,
          score: null,
          answers: [{ stepId: 's0', answer: 'a', isCorrect: null }],
        }),
      };
    };

    const page1 = Array.from({ length: RESPONSES_PAGE_SIZE }, (_, i) =>
      makeDoc(i)
    );
    const page2 = [
      makeDoc(RESPONSES_PAGE_SIZE),
      makeDoc(RESPONSES_PAGE_SIZE + 1),
    ];
    const totalResponses = page1.length + page2.length;

    mockGetDocs
      .mockResolvedValueOnce({ docs: page1 })
      .mockResolvedValueOnce({ docs: page2 });

    const { result } = renderHook(() =>
      useGuidedLearningAssignments(TEACHER_UID)
    );
    let publishResult: { responsesUpdated: number } | undefined;
    await act(async () => {
      publishResult = await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        set,
        'score-only'
      );
    });

    expect(mockGetDocs).toHaveBeenCalledTimes(2);

    expect(publishResult?.responsesUpdated).toBe(totalResponses);
    const scoredRefIds = new Set(
      batchUpdate.mock.calls
        .filter(([ref]) => (ref as { id?: string }).id?.startsWith('r-'))
        .map(([ref]) => (ref as { id: string }).id)
    );
    expect(scoredRefIds.size).toBe(totalResponses);
    for (let i = 0; i < totalResponses; i++) {
      expect(scoredRefIds.has(`r-${i}`)).toBe(true);
    }

    const firstPageCall = batchUpdate.mock.calls.find(
      ([ref]) => (ref as { id: string }).id === 'r-0'
    );
    const secondPageCall = batchUpdate.mock.calls.find(
      ([ref]) => (ref as { id: string }).id === `r-${RESPONSES_PAGE_SIZE}`
    );
    expect((firstPageCall?.[1] as { score: number }).score).toBe(100);
    expect((secondPageCall?.[1] as { score: number }).score).toBe(100);
  });
});
