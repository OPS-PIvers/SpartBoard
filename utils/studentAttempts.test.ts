import { describe, expect, it } from 'vitest';
import {
  attemptsLeft,
  attemptsLeftLabel,
  quizAttemptsLeft,
  remainingAttempts,
} from './studentAttempts';

describe('studentAttempts', () => {
  it('counts attempts left under a cap', () => {
    expect(remainingAttempts(3, 1)).toBe(2);
    expect(remainingAttempts(3, 3)).toBeNull();
    expect(remainingAttempts(null, 9)).toBe('unlimited');
  });

  it('needs a submission and a cap that applies', () => {
    const check = {
      turnIn: 'turned-in' as const,
      attemptsUsed: 1,
    };
    expect(attemptsLeft({ attemptLimit: 2 }, check)).toBe(1);
    expect(attemptsLeft({}, check)).toBeNull();
    expect(
      attemptsLeft({ attemptLimit: 2 }, { ...check, turnIn: 'in-progress' })
    ).toBeNull();
    expect(
      attemptsLeft({ attemptLimit: 2 }, { ...check, retakeBlocked: true })
    ).toBeNull();
  });

  it('reads a self-paced quiz the way its join counts attempts', () => {
    const session = { sessionMode: 'student', attemptLimit: 3 };
    expect(
      quizAttemptsLeft(
        session,
        { status: 'completed', completedAttempts: 1 },
        0
      )
    ).toBe(2);
    expect(
      quizAttemptsLeft(
        session,
        { status: 'completed', completedAttempts: 1, discardedAttempts: 1 },
        0
      )
    ).toBe(1);
    expect(quizAttemptsLeft(session, { status: 'completed' }, 0)).toBe(2);
    expect(
      quizAttemptsLeft({ ...session, sessionMode: 'teacher' }, {}, 0)
    ).toBeNull();
    expect(
      quizAttemptsLeft({ ...session, closeAt: 10 }, { status: 'completed' }, 20)
    ).toBeNull();
  });

  it('labels the count', () => {
    expect(attemptsLeftLabel(1)).toBe('1 attempt left');
    expect(attemptsLeftLabel(2)).toBe('2 attempts left');
    expect(attemptsLeftLabel('unlimited')).toBe('Unlimited attempts');
  });
});
