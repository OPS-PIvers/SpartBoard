import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  writeBatch,
} from 'firebase/firestore';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import type { QuizData } from '@/types';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  deleteField: vi.fn(() => ({ __deleteFieldSentinel: true })),
  doc: vi.fn(),
  documentId: vi.fn(() => '__documentId'),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  addDoc: vi.fn(),
  query: vi.fn(),
  startAfter: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
  Timestamp: { fromMillis: vi.fn((ms: number) => ({ __ts: ms })) },
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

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

vi.mock('@/config/firebase', () => ({
  db: {},
  auth: { currentUser: null },
}));

vi.mock('@/hooks/usePlcAssignmentIndex', () => ({
  writePlcAssignmentIndexEntry: vi.fn().mockResolvedValue(undefined),
  mirrorPlcAssignmentStatus: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/hooks/usePlcAssignments', () => ({
  writePlcAssignmentTemplate: vi.fn().mockResolvedValue(undefined),
}));

const mockCollection = collection as Mock;
const mockDoc = doc as Mock;
const mockOnSnapshot = onSnapshot as Mock;
const mockWriteBatch = writeBatch as Mock;
const mockGetDocs = getDocs as Mock;

const TEACHER_UID = 'teacher-1';
const ASSIGNMENT_ID = 'assign-dedup-1';

const quizData = {
  id: 'quiz-dedup-1',
  title: 'Dedup Test Quiz',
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
} satisfies QuizData;

describe('useQuizAssignments — publishAssignmentScores duplicate-answer dedup', () => {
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
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      set: vi.fn(),
      delete: vi.fn(),
      commit: batchCommit,
    });
    (getDoc as Mock).mockResolvedValue({ data: () => ({}) });
  });

  it('scores correctly when answers has no duplicates (baseline)', async () => {
    const refStudent = { id: 'r-baseline' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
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

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(50);
  });

  it('does NOT inflate score when answers array has a duplicate questionId (arrayUnion race)', async () => {
    const refStudent = { id: 'r-dup-answer' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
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

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(50);
  });

  it('stamps isCorrect only on the representative entry, so duplicates cannot probe the key', async () => {
    const refStudent = { id: 'r-dup-isCorrect' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
              { questionId: 'q0', answer: 'a', answeredAt: 1 }, // duplicate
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

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    const patch = responseCall[1] as {
      score: number;
      answers: Array<{ questionId: string; isCorrect: boolean }>;
    };

    expect(patch.answers).toHaveLength(2);
    expect(patch.answers[0].isCorrect).toBe(true);
    expect(patch.answers[1].isCorrect).toBeUndefined();

    expect(patch.score).toBe(50);
  });

  it('scores the higher-takeIndex answer over take 0, regardless of array order', async () => {
    const refStudent = { id: 'r-takeindex' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [
              {
                questionId: 'q0',
                answer: 'b',
                answeredAt: 1,
                takeIndex: 1,
              },
              {
                questionId: 'q0',
                answer: 'a',
                answeredAt: 2,
                takeIndex: 0,
              },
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

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    const patch = responseCall[1] as {
      score: number;
      answers: Array<{ isCorrect: boolean; takeIndex?: number }>;
    };
    expect(patch.score).toBe(0);
    expect(patch.answers).toHaveLength(2);
    expect(patch.answers[0].isCorrect).toBe(false);
    expect(patch.answers[1].isCorrect).toBeUndefined();
  });

  it('breaks an equal-takeIndex tie by earliest answeredAt, matching pre-takeIndex behavior', async () => {
    const refStudent = { id: 'r-takeindex-tie' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [
              {
                questionId: 'q0',
                answer: 'a',
                answeredAt: 1,
                takeIndex: 0,
              },
              {
                questionId: 'q0',
                answer: 'wrong',
                answeredAt: 2,
                takeIndex: 0,
              },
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

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(50);
  });

  it('credits the earliest-answeredAt duplicate even when it is stored last in the array', async () => {
    const refStudent = { id: 'r-reverse-order' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [
              { questionId: 'q0', answer: 'b', answeredAt: 2 },
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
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

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected batch.update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(50);
  });
});

describe('useQuizAssignments — publishAssignmentScores bounded paging', () => {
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
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      set: vi.fn(),
      delete: vi.fn(),
      commit: batchCommit,
    });
    (getDoc as Mock).mockResolvedValue({ data: () => ({}) });
  });

  it('scores every response across more than one page (limit + cursor paging)', async () => {
    const makeDoc = (i: number) => {
      const ref = { id: `r-${i}` };
      return {
        ref,
        data: () => ({
          studentUid: `s${i}`,
          status: 'completed',
          answers: [{ questionId: 'q0', answer: 'a', answeredAt: 1 }],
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

    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    let publishResult: { responsesUpdated: number } | undefined;
    await act(async () => {
      publishResult = await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        quizData,
        'score-and-responses'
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
    expect((firstPageCall?.[1] as { score: number }).score).toBe(50);
    expect((secondPageCall?.[1] as { score: number }).score).toBe(50);
  });
});
