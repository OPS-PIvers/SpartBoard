import { describe, it, expect } from 'vitest';
import { scoreMultiAnswer } from '@/utils/quizMultiAnswer';
import { gradeAnswer, normalizeAnswer } from '@/hooks/useQuizSession';
import { scoreMultiAnswerServer } from '@/functions/src/plcAssessmentMath';
import { questionForResponse } from '@/utils/quizCalcResponse';
import type { QuizQuestion, QuizResponse } from '@/types';

const norm = (s: string) => s.trim().toLowerCase();
// 3 right (A, B, C) of 6 options.
const score = (answer: string, key = 'A|B|C', wrong = ['D', 'E', 'F']) =>
  scoreMultiAnswer(key, wrong, answer, norm, true).fraction;

describe('extra-pick choose-all scoring', () => {
  it('gives each right pick its share when no extra options are picked', () => {
    expect(score('A|B|D')).toBeCloseTo(2 / 3);
    expect(score('A|B')).toBeCloseTo(2 / 3);
    expect(score('A|D')).toBeCloseTo(1 / 3);
  });

  it('takes a share away for each pick beyond the number of right options', () => {
    expect(score('A|B|D|E')).toBeCloseTo(1 / 3);
    expect(score('A|D|E|F')).toBe(0);
  });

  it('scores every option picked as 0', () => {
    expect(score('A|B|C|D|E|F')).toBe(0);
    expect(score('A|B|C|D', 'A|B|C', ['D'])).toBe(0);
  });

  it('gives full credit for the exact key, even when every option is right', () => {
    expect(score('A|B|C')).toBe(1);
    expect(score('A|B|C', 'A|B|C', [])).toBe(1);
  });

  it('keeps the old rule when the flag marker is off', () => {
    expect(
      scoreMultiAnswer('A|B|C', ['D', 'E', 'F'], 'A|B|D', norm).fraction
    ).toBeCloseTo(1 / 3);
  });
});

describe('extra-pick rule through gradeAnswer', () => {
  const q = {
    id: 'q',
    type: 'MA',
    text: 'q',
    timeLimit: 0,
    points: 3,
    correctAnswer: 'A|B|C',
    incorrectAnswers: ['D', 'E', 'F'],
    allowPartialCredit: true,
  } as QuizQuestion;
  const response = { studentUid: 's', answers: [] } as unknown as QuizResponse;

  it('applies only when the assignment carries the marker', () => {
    const on = questionForResponse(q, response, { extraPickScoring: true });
    expect(gradeAnswer(on, 'A|B|D').pointsEarned).toBeCloseTo(2);
    const off = questionForResponse(q, response, {});
    expect(gradeAnswer(off, 'A|B|D').pointsEarned).toBeCloseTo(1);
  });
});

describe('client and server agree', () => {
  it.each([
    ['A|B|D', ['D', 'E', 'F']],
    ['A|B|D|E', ['D', 'E', 'F']],
    ['A|B|C|D|E|F', ['D', 'E', 'F']],
    ['A|B|C|D', ['D']],
    ['A|B|C', []],
    ['A|x', ['D']],
  ] as [string, string[]][])('%s', (answer, wrong) => {
    expect(
      scoreMultiAnswer('A|B|C', wrong, answer, normalizeAnswer, true).fraction
    ).toBeCloseTo(
      scoreMultiAnswerServer('A|B|C', wrong, answer, true).fraction
    );
  });
});
