import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuizLiveQuiz } from '@/components/widgets/QuizWidget/controller/useQuizLiveQuiz';
import { useQuizAutoReveal } from '@/components/widgets/QuizWidget/controller/useQuizAutoReveal';
import type {
  QuizAssignment,
  QuizData,
  QuizMetadata,
  QuizSession,
} from '@/types';

vi.mock('@/components/widgets/QuizWidget/useLiveSessionQuiz', () => ({
  useLiveSessionQuiz: () => null,
}));
vi.mock('@/hooks/quizAssignments/refreshScoreKey', () => ({
  useReopenWithCurrentKey: () => vi.fn(),
}));

type LiveArgs = Parameters<typeof useQuizLiveQuiz>[0];

const meta = { id: 'q1', driveFileId: 'f1' } as QuizMetadata;
const assignment = { id: 's1', quizId: 'q1' } as QuizAssignment;
const session = (over: Partial<QuizSession> = {}) =>
  ({
    id: 's1',
    assignmentId: 's1',
    quizId: 'q1',
    status: 'active',
    ...over,
  }) as QuizSession;

describe('useQuizLiveQuiz (a board reopened on a running session)', () => {
  const loadAnswerKeyQuiz = vi.fn();
  const endQuizSession = vi.fn();
  const setView = vi.fn();
  const base = {
    user: null,
    quizzes: [meta],
    quizzesLoading: false,
    assignments: [assignment],
    assignmentsLoading: false,
    bankSourcesLoading: false,
    liveSession: session(),
    endQuizSession,
    reopenStudentAttempt: vi.fn(),
    loadedQuizData: null,
    loadedQuizFileId: null,
    loadingQuizData: false,
    loadAnswerKeyQuiz,
    loadAnswerKeyQuizQuietly: vi.fn(),
    setView,
  } satisfies LiveArgs;
  const render = (over: Partial<LiveArgs> = {}) =>
    renderHook(() => useQuizLiveQuiz({ ...base, ...over }));

  beforeEach(() => vi.clearAllMocks());

  it('loads the quiz for the running session', () => {
    render();
    expect(loadAnswerKeyQuiz).toHaveBeenCalledWith(meta, assignment);
    expect(endQuizSession).not.toHaveBeenCalled();
  });

  it('waits for assignments, and for banks when the run drew from them', () => {
    render({ assignmentsLoading: true });
    render({
      bankSourcesLoading: true,
      assignments: [{ ...assignment, resolvedDriveFileId: 'drawn' }],
    });
    expect(loadAnswerKeyQuiz).not.toHaveBeenCalled();
  });

  it('ends a session whose quiz was deleted, but not while the library loads', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const orphan = session({ quizId: 'gone' });
    render({ liveSession: orphan, quizzesLoading: true });
    expect(endQuizSession).not.toHaveBeenCalled();
    render({ liveSession: orphan });
    expect(endQuizSession).toHaveBeenCalledTimes(1);
    expect(setView).toHaveBeenCalledWith('manager');
    warn.mockRestore();
  });

  it('does nothing once the quiz is loaded or the session ended', () => {
    render({ loadedQuizData: { id: 'q1' } as QuizData });
    render({ liveSession: session({ status: 'ended' }) });
    expect(loadAnswerKeyQuiz).not.toHaveBeenCalled();
    expect(endQuizSession).not.toHaveBeenCalled();
  });
});

describe('useQuizAutoReveal', () => {
  const revealAnswer = vi.fn();
  const quiz = {
    id: 'q1',
    questions: ['a', 'b', 'c'].map((id) => ({
      id,
      type: 'MC',
      text: id,
      correctAnswer: `${id}-key`,
      incorrectAnswers: [],
    })),
  } as unknown as QuizData;
  const render = (over: Partial<QuizSession>) =>
    renderHook(() =>
      useQuizAutoReveal({
        liveSession: session({
          currentQuestionIndex: 1,
          totalQuestions: 3,
          sessionMode: 'teacher',
          ...over,
        }),
        liveQuizData: quiz,
        revealAnswer,
      })
    );

  beforeEach(() => vi.clearAllMocks());

  it('reveals what is shown so far and skips answers already out', () => {
    render({ questionPhase: 'reviewing', revealedAnswers: { a: 'a-key' } });
    expect(revealAnswer.mock.calls).toEqual([['b', 'b-key']]);
  });

  it('stays quiet while students are answering or the run is paused', () => {
    render({ questionPhase: 'answering' });
    render({ questionPhase: 'reviewing', status: 'paused' });
    expect(revealAnswer).not.toHaveBeenCalled();
  });
});
