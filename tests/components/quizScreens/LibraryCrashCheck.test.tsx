import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LibraryCrashCheck } from '@/components/widgets/QuizWidget/screens/LibraryCrashCheck';
import { readPreviousQuizLibrary } from '@/utils/previousQuizLibraryMemory';

class Outer extends React.Component<
  { children: React.ReactNode },
  { message: string | null }
> {
  override state = { message: null };
  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }
  override render() {
    return this.state.message ?? this.props.children;
  }
}

const Broken = (): React.ReactElement => {
  throw new Error('library broke');
};

describe('LibraryCrashCheck', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('passes a crash on and makes the next open wait for the switch', () => {
    render(
      <Outer>
        <LibraryCrashCheck>
          <Broken />
        </LibraryCrashCheck>
      </Outer>
    );
    expect(screen.getByText('library broke')).toBeInTheDocument();
    expect(readPreviousQuizLibrary()).toBe('check');
  });

  it('leaves a working library alone', () => {
    render(
      <LibraryCrashCheck>
        <p>Quizzes</p>
      </LibraryCrashCheck>
    );
    expect(screen.getByText('Quizzes')).toBeInTheDocument();
    expect(readPreviousQuizLibrary()).toBe('off');
  });
});
