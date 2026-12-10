import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { QuizBehaviorSettings } from '@/types';
import { DEFAULT_QUIZ_BEHAVIOR } from '@/utils/quizBehavior';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { QuizIntegrityStep } from '@/components/common/library/assignStepper/QuizIntegrityStep';

const withFlags = (flags: string[], ui: React.ReactElement) => (
  <AuthContext.Provider
    value={
      {
        canAccessFeature: (id: string) => flags.includes(id),
      } as unknown as AuthContextType
    }
  >
    {ui}
  </AuthContext.Provider>
);

const LABEL = 'Let students quote from passages';

describe('QuizIntegrityStep passage quotes', () => {
  it('hides the quote toggle without the flag', () => {
    render(
      <QuizIntegrityStep value={DEFAULT_QUIZ_BEHAVIOR} onChange={vi.fn()} />
    );
    expect(screen.queryByRole('switch', { name: LABEL })).toBeNull();
  });

  it('defaults quoting on with the flag and saves turning it off', () => {
    const onChange = vi.fn<(next: QuizBehaviorSettings) => void>();
    render(
      withFlags(
        ['quiz-stimulus-quotes'],
        <QuizIntegrityStep value={DEFAULT_QUIZ_BEHAVIOR} onChange={onChange} />
      )
    );
    const toggle = screen.getByRole('switch', { name: LABEL });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(onChange.mock.lastCall?.[0].sessionOptions.allowStimulusQuotes).toBe(
      false
    );
  });
});

const HIGHLIGHTS = 'Let students highlight stimuli and add notes';
const LINE_READER = 'Let students use a reading guide bar to keep their place';

describe('QuizIntegrityStep passage tools', () => {
  it('hides both switches without the flag', () => {
    render(
      withFlags(
        ['quiz-stimulus-quotes'],
        <QuizIntegrityStep value={DEFAULT_QUIZ_BEHAVIOR} onChange={vi.fn()} />
      )
    );
    expect(screen.queryByRole('switch', { name: HIGHLIGHTS })).toBeNull();
    expect(screen.queryByRole('switch', { name: LINE_READER })).toBeNull();
  });

  it('starts both off and turns each on by itself', () => {
    const onChange = vi.fn<(next: QuizBehaviorSettings) => void>();
    render(
      withFlags(
        ['quiz-passage-tools'],
        <QuizIntegrityStep value={DEFAULT_QUIZ_BEHAVIOR} onChange={onChange} />
      )
    );
    const highlights = screen.getByRole('switch', { name: HIGHLIGHTS });
    const reader = screen.getByRole('switch', { name: LINE_READER });
    expect(highlights.getAttribute('aria-checked')).toBe('false');
    expect(reader.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(reader);
    const opts = onChange.mock.lastCall?.[0].sessionOptions;
    expect(opts?.allowLineReader).toBe(true);
    expect(opts?.allowStimulusHighlights).toBeUndefined();
  });
});
