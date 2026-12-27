import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  useMyGradedQuizResponse,
  useQuizGradedResponses,
} from '@/hooks/useQuizGradedResponses';
import { useQuizScoreOnSubmit } from '@/hooks/useQuizScoreOnSubmit';
import { getResponseScoreBreakdown } from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import {
  publishedScorePoints,
  resolveResultsVisibility,
} from '@/utils/quizResultsVisibility';
import type { QuizQuestion, QuizResponse } from '@/types';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  doc: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  onSnapshot: vi.fn(),
  deleteField: vi.fn(),
  FieldPath: class {},
  getDoc: vi.fn(),
  runTransaction: vi.fn(),
  writeBatch: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/utils/viewAsTab', () => ({
  studentPreviewBlocksWrite: () => false,
}));

const grades = new Map<string, Record<string, unknown>>();
const listened: string[] = [];

beforeEach(() => {
  grades.clear();
  listened.length = 0;
  vi.mocked(onSnapshot).mockImplementation(((
    path: string,
    next: (snap: unknown) => void
  ) => {
    listened.push(path);
    const parts = path.split('/');
    next(
      parts.length === 4
        ? { data: () => grades.get(parts[3]) }
        : {
            docs: [...grades].map(([id, data]) => ({
              id,
              data: () => data,
            })),
          }
    );
    return () => undefined;
  }) as unknown as typeof onSnapshot);
});

const questions: QuizQuestion[] = [
  {
    id: 'q1',
    text: 'Pick one',
    timeLimit: 0,
    type: 'MC',
    correctAnswer: 'A',
    incorrectAnswers: ['B'],
    points: 1,
  },
  {
    id: 'e1',
    text: 'Explain',
    timeLimit: 0,
    type: 'free-response',
    correctAnswer: '',
    incorrectAnswers: [],
    points: 3,
  },
];

const grading = {
  e1: { pointsAwarded: 2, gradedBy: 't', gradedAt: 2000 },
};
const scorePoints = { earned: 3, possible: 4, attempt: 1 };

const newShape = {
  _responseKey: 'r1',
  studentUid: 'u1',
  status: 'completed',
  completedAttempts: 1,
  submittedAt: 1000,
  answers: [
    { questionId: 'q1', answer: 'A' },
    { questionId: 'e1', answer: 'because' },
  ],
} as unknown as QuizResponse;

const oldShape = {
  ...newShape,
  score: 75,
  scorePoints,
  grading,
} as unknown as QuizResponse;

const gradeDoc = {
  score: 75,
  scorePoints,
  grading,
  attempt: 1,
  updatedAt: 2000,
};

const session = { id: 's1', scoreVisibility: 'score-only' as const };

const scoresOf = (r: QuizResponse) => ({
  monitorAndResults: getResponseScoreBreakdown(r, questions),
  student: r.score,
  studentPoints: publishedScorePoints(r),
  studentVisibility: resolveResultsVisibility(session, r).visibility,
});

const teacherRead = (r: QuizResponse) => {
  const list = [r];
  return renderHook(() => useQuizGradedResponses('s1', list)).result.current;
};

const studentRead = (r: QuizResponse) =>
  renderHook(() => useMyGradedQuizResponse(session, r)).result
    .current as QuizResponse;

describe('quiz grade doc readers', () => {
  it('give the same score for old-shape and new-shape responses', () => {
    const expected = scoresOf(oldShape);
    expect(expected.monitorAndResults.percent).toBe(75);
    grades.set('r1', gradeDoc);
    for (const r of [oldShape, newShape]) {
      expect(scoresOf(teacherRead(r)[0])).toEqual(expected);
      expect(scoresOf(studentRead(r))).toEqual(expected);
    }
  });

  it('leave an old-shape response untouched with no grade doc', () => {
    const list = [oldShape];
    const teacher = renderHook(() => useQuizGradedResponses('s1', list));
    expect(teacher.result.current).toBe(list);
    expect(studentRead(oldShape)).toBe(oldShape);
  });

  it('fall back to the response field by field on a partial grade doc', () => {
    grades.set('r1', { grading, attempt: 1, updatedAt: 2000 });
    const partial = { ...oldShape, grading: undefined } as QuizResponse;
    delete (partial as { grading?: unknown }).grading;
    expect(scoresOf(teacherRead(partial)[0])).toEqual(scoresOf(oldShape));
    expect(scoresOf(studentRead(partial))).toEqual(scoresOf(oldShape));
  });

  it('ignore a grade doc older than the turn-in', () => {
    grades.set('r1', gradeDoc);
    const resubmitted = {
      ...newShape,
      turnIn: { at: 60_000, claimed: 60_000 },
    } as unknown as QuizResponse;
    expect(teacherRead(resubmitted)[0]).toBe(resubmitted);
    expect(studentRead(resubmitted)).toBe(resubmitted);
  });

  it('read no grade doc for a student before publish', () => {
    grades.set('r1', gradeDoc);
    const unpublished = { id: 's1', scoreVisibility: 'none' as const };
    const hidden = {
      ...newShape,
      resultsOverride: { mode: 'hidden' },
    } as unknown as QuizResponse;
    renderHook(() => useMyGradedQuizResponse(unpublished, newShape));
    renderHook(() => useMyGradedQuizResponse(session, hidden));
    renderHook(() =>
      useMyGradedQuizResponse(session, {
        ...newShape,
        status: 'in-progress',
      })
    );
    expect(listened).toEqual([]);
  });

  it('read the grade doc for a student shown results ahead of the class', () => {
    grades.set('r1', gradeDoc);
    const shown = {
      ...newShape,
      resultsOverride: { mode: 'shown', visibility: 'score-only' },
    } as unknown as QuizResponse;
    renderHook(() =>
      useMyGradedQuizResponse({ id: 's1', scoreVisibility: 'none' }, shown)
    );
    expect(listened).toEqual(['quiz_sessions/s1/grades/r1']);
  });

  it('show the score from the response on a score-on-submit session', () => {
    const call = vi.fn(() => Promise.resolve({ data: { score: 75 } }));
    vi.mocked(httpsCallable).mockReturnValue(
      call as unknown as ReturnType<typeof httpsCallable>
    );
    const onSubmit = {
      id: 's1',
      scoreVisibility: 'none' as const,
      showScoreOnSubmit: true,
    };
    const scored = { ...newShape, score: 75 };
    const read = renderHook(() => useMyGradedQuizResponse(onSubmit, scored));
    renderHook(() => useQuizScoreOnSubmit(onSubmit, scored));
    expect(read.result.current).toBe(scored);
    expect(
      resolveResultsVisibility(onSubmit, read.result.current).visibility
    ).toBe('score-only');
    expect(call).not.toHaveBeenCalled();
    expect(listened).toEqual([]);
  });

  it('keep the raw response when a student grade listener is refused', () => {
    grades.set('r1', gradeDoc);
    const refused = vi.fn();
    vi.mocked(onSnapshot).mockImplementation(((
      _path: string,
      _next: unknown,
      fail: (err: Error) => void
    ) => {
      refused();
      fail(new Error('permission-denied'));
      return () => undefined;
    }) as unknown as typeof onSnapshot);
    expect(studentRead(newShape)).toBe(newShape);
    expect(refused).toHaveBeenCalled();
  });
});
