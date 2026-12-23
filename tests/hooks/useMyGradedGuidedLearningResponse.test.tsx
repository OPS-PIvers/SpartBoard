import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { GuidedLearningResponse, GuidedLearningSession } from '@/types';

const listen = vi.fn<(path: string) => void>();
const logError = vi.fn<(...args: unknown[]) => void>();
let grade: Record<string, unknown> | undefined;
let failure: string | null = null;

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({
  logError: (...args: unknown[]) => logError(...args),
}));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  onSnapshot: (
    path: string,
    next: (snap: { data: () => typeof grade }) => void,
    error: (err: Error) => void
  ) => {
    listen(path);
    if (failure) error(Object.assign(new Error(failure), { code: failure }));
    else next({ data: () => grade });
    return () => undefined;
  },
}));

import { useMyGradedGuidedLearningResponse } from '@/hooks/useMyGradedGuidedLearningResponse';
import { PublishedGLReview } from '@/components/guidedLearning/GuidedLearningStudentApp';

const session = (
  scoreVisibility: GuidedLearningSession['scoreVisibility']
): GuidedLearningSession => ({
  id: 's1',
  title: 'Cells',
  mode: 'guided',
  imageUrls: [],
  publicSteps: [],
  teacherUid: 't1',
  createdAt: 0,
  scoreVisibility,
});

const response = (
  extra: Partial<GuidedLearningResponse> = {}
): GuidedLearningResponse => ({
  sessionId: 's1',
  studentAnonymousId: 'u1',
  startedAt: 1,
  completedAt: 100,
  score: null,
  answers: [],
  ...extra,
});

const Review: React.FC<{
  own: GuidedLearningResponse;
  visibility?: GuidedLearningSession['scoreVisibility'];
}> = ({ own, visibility = 'score-only' }) => {
  const graded = useMyGradedGuidedLearningResponse(session(visibility), own);
  return graded ? (
    <PublishedGLReview
      session={session(visibility)}
      myResponse={graded}
      visibility="score-only"
    />
  ) : null;
};

beforeEach(() => {
  listen.mockClear();
  logError.mockClear();
  failure = null;
  grade = { score: 80, attempt: 0, updatedAt: 200 };
});

describe('useMyGradedGuidedLearningResponse', () => {
  it('shows an old-shape score without reading a grade doc', () => {
    render(<Review own={response({ score: 80 })} />);
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(listen).not.toHaveBeenCalled();
  });

  it('shows the same score from the grade doc', () => {
    render(<Review own={response()} />);
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(listen).toHaveBeenCalledWith(
      'guided_learning_sessions/s1/grades/u1'
    );
  });

  it('keeps the response when the grade doc predates the submission', () => {
    grade = { score: 80, attempt: 0, updatedAt: 100 };
    render(<Review own={response({ completedAt: 100_000 })} />);
    expect(screen.getByText('0%')).toBeInTheDocument();
  });

  it('falls back to the response without logging a refused read', () => {
    failure = 'permission-denied';
    render(<Review own={response()} />);
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(logError).not.toHaveBeenCalled();
  });

  it('logs any other read failure', () => {
    failure = 'unavailable';
    render(<Review own={response()} />);
    expect(logError).toHaveBeenCalled();
  });

  it('does not read a grade doc before results are published', () => {
    render(<Review own={response()} visibility="none" />);
    expect(listen).not.toHaveBeenCalled();
  });

  it('follows a per-student override', () => {
    const { rerender } = render(
      <Review
        own={response({ resultsOverride: { mode: 'hidden' } as never })}
      />
    );
    expect(listen).not.toHaveBeenCalled();
    rerender(
      <Review
        visibility="none"
        own={response({
          resultsOverride: {
            mode: 'shown',
            visibility: 'score-only',
          } as never,
        })}
      />
    );
    expect(listen).toHaveBeenCalledTimes(1);
  });
});
