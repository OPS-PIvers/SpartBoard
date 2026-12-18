import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { QuizResponse, QuizSession } from '@/types';

const profile = vi.hoisted(() => ({
  check: vi.fn(() => Promise.resolve('wrong-profile' as const)),
}));
vi.mock('@/utils/schoolProfile', async (original) => ({
  ...(await original<typeof import('@/utils/schoolProfile')>()),
  checkSchoolProfile: profile.check,
}));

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
import { NO_COPY_CLASS } from '@/hooks/usePageProtections';

const session = {
  id: 'session-1',
  quizTitle: 'Fractions',
  teacherUid: 't1',
  status: 'ended',
  sessionMode: 'student',
  widgetKind: 'quiz',
  publicQuestions: [
    { id: 'q1', type: 'MC', text: 'Pick A', choices: ['A', 'B'], timeLimit: 0 },
  ],
} as unknown as QuizSession;

const response = {
  _responseKey: 'student-1',
  studentUid: 'student-1',
  status: 'completed',
  completedAttempts: 1,
  score: 100,
  answers: [{ questionId: 'q1', answer: 'A', answeredAt: 0, isCorrect: true }],
} as unknown as QuizResponse & { _responseKey: string };

const fire = (type: string, target: EventTarget = document.body) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e.defaultPrevented;
};

describe('PublishedScoreReview copy protection', () => {
  it('blocks copy, cut, right-click, selecting, dragging and printing while shown', () => {
    const { unmount, getByText } = render(
      <PublishedScoreReview
        session={session}
        myResponse={response}
        visibility="score-responses-and-answers"
        pin=""
      />
    );
    const heading = getByText('Your Results');
    for (const type of [
      'copy',
      'cut',
      'contextmenu',
      'dragstart',
      'selectstart',
    ])
      expect(fire(type, heading)).toBe(true);
    expect(document.documentElement).toHaveClass(NO_COPY_CLASS);
    expect(
      document.head.querySelector('style[data-print-block]')
    ).not.toBeNull();
    const print = new KeyboardEvent('keydown', {
      key: 'p',
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(print);
    expect(print.defaultPrevented).toBe(true);

    unmount();
    expect(fire('copy')).toBe(false);
    expect(fire('contextmenu')).toBe(false);
    expect(document.documentElement).not.toHaveClass(NO_COPY_CLASS);
    expect(document.head.querySelector('style[data-print-block]')).toBeNull();
  });
});

describe('PublishedScoreReview fullscreen and school profile', () => {
  it('asks for fullscreen when the teacher published with Require fullscreen', () => {
    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => true,
    });
    document.documentElement.requestFullscreen = vi.fn(() => Promise.resolve());
    render(
      <PublishedScoreReview
        session={session}
        myResponse={response}
        visibility="score-only"
        protection={{
          watermarkEnabled: false,
          tabWarningEnabled: false,
          tabWarningThreshold: 3,
          fullscreenRequired: true,
        }}
        pin=""
      />
    );
    expect(
      screen.getByRole('heading', { name: 'Viewing results uses fullscreen' })
    ).toBeInTheDocument();
  });

  it('checks the Chrome profile only when the quiz required a school profile', async () => {
    profile.check.mockClear();
    const { unmount } = render(
      <PublishedScoreReview
        session={session}
        myResponse={response}
        visibility="score-only"
        pin=""
      />
    );
    await act(() => Promise.resolve());
    expect(profile.check).not.toHaveBeenCalled();
    unmount();

    render(
      <PublishedScoreReview
        session={{
          ...session,
          requireSchoolProfile: true,
          tabWarningsEnabled: true,
        }}
        myResponse={response}
        visibility="score-only"
        pin=""
      />
    );
    await act(() => Promise.resolve());
    expect(profile.check).toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: /./ })).toBeInTheDocument();
  });
});
