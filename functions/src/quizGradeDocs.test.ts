import { describe, it, expect } from 'vitest';
import {
  movedQuizGrade,
  quizGradeDoc,
  quizGradeShowsResponses,
} from './quizGradeDocs';

const NOW = 1_000;

const response = (over: Record<string, unknown> = {}) => ({
  status: 'completed',
  score: 75,
  scorePoints: { earned: 3, possible: 4 },
  completedAttempts: 2,
  answers: [
    { questionId: 'q1', answer: 'A', isCorrect: true },
    { questionId: 'q2', answer: 'B', isCorrect: false },
    { questionId: 'q3', answer: 'C' },
    { questionId: 'q4', isCorrect: true },
  ],
  grading: { q3: { pointsAwarded: 1 } },
  ...over,
});

describe('quizGradeDoc', () => {
  it('holds the score, verdicts and grading where responses are shown', () => {
    expect(quizGradeDoc(response(), 'score-and-responses', NOW)).toEqual({
      score: 75,
      scorePoints: { earned: 3, possible: 4 },
      isCorrect: { q1: true, q2: false },
      grading: { q3: { pointsAwarded: 1 } },
      attempt: 2,
      updatedAt: NOW,
    });
  });

  it.each([undefined, 'none', 'score-only'])(
    'holds only the score at %s',
    (level) => {
      expect(quizGradeDoc(response(), level, NOW)).toEqual({
        score: 75,
        scorePoints: { earned: 3, possible: 4 },
        attempt: 2,
        updatedAt: NOW,
      });
    }
  );

  it('leaves out a missing score, empty grading and a missing attempt', () => {
    expect(
      quizGradeDoc(
        {
          status: 'completed',
          score: null,
          grading: {},
          answers: [],
        },
        'score-responses-and-answers',
        NOW
      )
    ).toEqual({ attempt: 0, updatedAt: NOW });
  });
});

describe('quizGradeShowsResponses', () => {
  it('needs a completed response', () => {
    expect(
      quizGradeShowsResponses(
        response({ status: 'joined' }),
        'score-and-responses',
        NOW
      )
    ).toBe(false);
  });

  it('lets a Hidden override win and a Shown one add responses', () => {
    expect(
      quizGradeShowsResponses(
        response({ resultsOverride: { mode: 'hidden' } }),
        'score-and-responses',
        NOW
      )
    ).toBe(false);
    expect(
      quizGradeShowsResponses(
        response({
          resultsOverride: {
            mode: 'shown',
            visibility: 'score-responses-and-answers',
          },
        }),
        'score-only',
        NOW
      )
    ).toBe(true);
  });

  it('ignores an expired override', () => {
    expect(
      quizGradeShowsResponses(
        response({ resultsOverride: { mode: 'hidden', expiresAt: NOW } }),
        'score-and-responses',
        NOW
      )
    ).toBe(true);
  });
});

describe('grade stamp', () => {
  it('is never earlier than the submission it grades', () => {
    const late = response({ submittedAt: NOW + 40 });
    expect(quizGradeDoc(late, 'score-only', NOW).updatedAt).toBe(NOW + 40);
    expect(quizGradeDoc(late, 'score-only', NOW + 90).updatedAt).toBe(NOW + 90);
    expect(
      movedQuizGrade({ score: 1, attempt: 2 }, late, 'score-only', NOW)
        .updatedAt
    ).toBe(NOW + 40);
  });
});

describe('movedQuizGrade', () => {
  const grade = {
    score: 75,
    isCorrect: { q1: true },
    grading: { q3: { pointsAwarded: 1 } },
    attempt: 2,
    updatedAt: 1,
  };

  it('keeps verdicts and grading where the target class shows responses', () => {
    expect(
      movedQuizGrade(grade, response(), 'score-and-responses', NOW)
    ).toEqual({ ...grade, updatedAt: NOW });
  });

  it('drops verdicts and grading where the target class hides responses', () => {
    expect(movedQuizGrade(grade, response(), 'score-only', NOW)).toEqual({
      score: 75,
      attempt: 2,
      updatedAt: NOW,
    });
  });
});
