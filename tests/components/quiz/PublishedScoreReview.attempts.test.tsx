import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { QuizResponse, QuizSession } from '@/types';

vi.mock('@/config/firebase', () => ({
  isConfigured: false,
  isAuthBypass: false,
  app: {},
  db: {},
  auth: { currentUser: null },
  storage: {},
  functions: {},
  GOOGLE_OAUTH_SCOPES: [] as string[],
  googleProvider: {},
}));

import { PublishedScoreReview } from '@/components/quiz/QuizStudentApp';
import {
  MyQuizAttemptsLoaderContext,
  type MyQuizAttemptsLoader,
} from '@/hooks/useQuizResponseAttempts';

const session = {
  id: 'session-1',
  quizTitle: 'Fractions',
  teacherUid: 't1',
  status: 'ended',
  sessionMode: 'student',
  publicQuestions: [
    { id: 'q1', type: 'MC', text: 'Pick A', choices: ['A', 'B'], timeLimit: 0 },
  ],
} as unknown as QuizSession;

const live = (completedAttempts: number) =>
  ({
    _responseKey: 'student-1',
    studentUid: 'student-1',
    status: 'completed',
    completedAttempts,
    score: 100,
    answers: [
      { questionId: 'q1', answer: 'A', answeredAt: 0, isCorrect: true },
    ],
  }) as unknown as QuizResponse & { _responseKey: string };

const renderReview = (loader: MyQuizAttemptsLoader, attempts: number) =>
  render(
    <MyQuizAttemptsLoaderContext.Provider value={loader}>
      <PublishedScoreReview
        session={session}
        myResponse={live(attempts)}
        visibility="score-and-responses"
        pin=""
      />
    </MyQuizAttemptsLoaderContext.Provider>
  );

describe('PublishedScoreReview attempt picker', () => {
  it('switches to an earlier attempt', async () => {
    const loader = vi.fn<MyQuizAttemptsLoader>(() =>
      Promise.resolve({
        attempts: [
          {
            n: 1,
            submittedAt: 1,
            score: 0,
            answers: [{ questionId: 'q1', answer: 'B', isCorrect: false }],
          },
        ],
      })
    );
    renderReview(loader, 2);
    const first = await screen.findByRole('button', { name: '1 · 0%' });
    expect(screen.getByRole('button', { name: '2 · 100%' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByText('100%')).toBeInTheDocument();
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(loader).toHaveBeenCalledWith({
      sessionId: 'session-1',
      responseKey: 'student-1',
    });
  });

  it('loads earlier attempts again once the held key is released', async () => {
    const loader = vi.fn<MyQuizAttemptsLoader>(() =>
      Promise.resolve({ attempts: [] })
    );
    const review = (revealedAnswers: Record<string, string>) => (
      <MyQuizAttemptsLoaderContext.Provider value={loader}>
        <PublishedScoreReview
          session={session}
          myResponse={live(2)}
          visibility="score-responses-and-answers"
          revealedAnswers={revealedAnswers}
          pin=""
        />
      </MyQuizAttemptsLoaderContext.Provider>
    );
    const { rerender } = render(review({}));
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
    rerender(review({ q1: 'A' }));
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
  });

  it('hides the correct tally on an attempt shown as a score only', async () => {
    renderReview(
      () => Promise.resolve({ attempts: [{ n: 1, submittedAt: 1, score: 0 }] }),
      2
    );
    expect(screen.getByText('1 of 1 fully correct')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '1 · 0%' }));
    expect(screen.queryByText(/fully correct/)).toBeNull();
  });

  it('shows a score the teacher typed after a single attempt, with no picker', async () => {
    const loader = vi.fn<MyQuizAttemptsLoader>(() =>
      Promise.resolve({
        attempts: [],
        finalScore: { policy: 'override', score: 50 },
      })
    );
    renderReview(loader, 1);
    expect(await screen.findByText('Final score: 50%')).toBeVisible();
    expect(screen.queryByText(/attempts? counts/)).toBeNull();
    expect(screen.queryByRole('group', { name: 'Attempt' })).toBeNull();
  });

  it('hides the tally on a score-on-submit result that carries no right/wrong', () => {
    const loader = vi.fn<MyQuizAttemptsLoader>(() =>
      Promise.resolve({ attempts: [] })
    );
    render(
      <MyQuizAttemptsLoaderContext.Provider value={loader}>
        <PublishedScoreReview
          session={session}
          myResponse={{
            ...live(1),
            answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0 }],
          }}
          visibility="score-only"
          pin=""
        />
      </MyQuizAttemptsLoaderContext.Provider>
    );
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.queryByText(/fully correct/)).toBeNull();
  });

  it('labels attempts by points and shows an earlier attempt in points', async () => {
    const loader = vi.fn<MyQuizAttemptsLoader>(() =>
      Promise.resolve({
        attempts: [
          {
            n: 1,
            submittedAt: 1,
            score: 0,
            points: { earned: 0, possible: 1 },
            answers: [{ questionId: 'q1', answer: 'B', isCorrect: false }],
          },
        ],
      })
    );
    render(
      <MyQuizAttemptsLoaderContext.Provider value={loader}>
        <PublishedScoreReview
          session={session}
          myResponse={{
            ...live(2),
            scorePoints: { earned: 1, possible: 1, attempt: 2 },
          }}
          visibility="score-and-responses"
          pin=""
        />
      </MyQuizAttemptsLoaderContext.Provider>
    );
    const first = await screen.findByRole('button', { name: '1 · 0/1' });
    expect(screen.getByRole('button', { name: '2 · 1/1' })).toBeInTheDocument();
    fireEvent.click(first);
    expect(screen.getByText('0 out of 1 points')).toBeInTheDocument();
  });
});
