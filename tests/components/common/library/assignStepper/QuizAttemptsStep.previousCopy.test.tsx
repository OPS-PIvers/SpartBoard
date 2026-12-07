import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { QuizBehaviorSettings } from '@/types';
import { DEFAULT_QUIZ_BEHAVIOR } from '@/utils/quizBehavior';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { QuizAttemptsStep } from '@/components/common/library/assignStepper/QuizAttemptsStep';
import { previousAnswersSessionFields } from '@/hooks/quizAssignments/sessionPatch';

const COPY = 'Let students copy their previous responses';
const SHOW = 'Show responses from previous attempts';

const renderStep = (
  value: QuizBehaviorSettings,
  onChange = vi.fn<(next: QuizBehaviorSettings) => void>()
) => {
  render(
    <AuthContext.Provider
      value={
        {
          canAccessFeature: (id: string) => id === 'previous-attempt-answers',
        } as unknown as AuthContextType
      }
    >
      <QuizAttemptsStep value={value} onChange={onChange} />
    </AuthContext.Provider>
  );
  return onChange;
};

const twoAttempts = (
  sessionOptions: QuizBehaviorSettings['sessionOptions'] = {}
): QuizBehaviorSettings => ({
  ...DEFAULT_QUIZ_BEHAVIOR,
  attemptLimit: 2,
  sessionOptions: {
    ...DEFAULT_QUIZ_BEHAVIOR.sessionOptions,
    ...sessionOptions,
  },
});

describe('QuizAttemptsStep copy previous responses', () => {
  it('hides the copy toggle until previous responses are shown', () => {
    renderStep(twoAttempts());
    expect(screen.getByRole('switch', { name: SHOW })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: COPY })).toBeNull();
  });

  it('saves the copy toggle under previous responses', () => {
    const onChange = renderStep(twoAttempts({ showPreviousAnswers: true }));
    fireEvent.click(screen.getByRole('switch', { name: COPY }));
    expect(
      onChange.mock.calls[0][0].sessionOptions.allowPreviousAnswerCopy
    ).toBe(true);
  });

  it('turns copying off with previous responses', () => {
    const onChange = renderStep(
      twoAttempts({ showPreviousAnswers: true, allowPreviousAnswerCopy: true })
    );
    fireEvent.click(screen.getByRole('switch', { name: SHOW }));
    const next = onChange.mock.calls[0][0].sessionOptions;
    expect(next.showPreviousAnswers).toBe(false);
    expect(next.allowPreviousAnswerCopy).toBe(false);
  });
});

describe('previousAnswersSessionFields copy', () => {
  it('stamps copy only with previous responses on', () => {
    expect(
      previousAnswersSessionFields(
        true,
        { showPreviousAnswers: true, allowPreviousAnswerCopy: true },
        2
      )
    ).toEqual({ showPreviousAnswers: true, allowPreviousAnswerCopy: true });
    expect(
      previousAnswersSessionFields(
        true,
        { showPreviousAnswers: false, allowPreviousAnswerCopy: true },
        2
      )
    ).toEqual({});
    expect(
      previousAnswersSessionFields(
        false,
        { showPreviousAnswers: true, allowPreviousAnswerCopy: true },
        2
      )
    ).toEqual({});
  });
});
