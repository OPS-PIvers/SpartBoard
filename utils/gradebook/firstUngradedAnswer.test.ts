import { describe, expect, it } from 'vitest';
import {
  NOT_CHOSEN,
  SECTION_SCORING,
  type QuizQuestion,
  type QuizResponse,
  type WrittenAnswerGrade,
} from '@/types';
import { firstUngradedAnswer } from './firstUngradedAnswer';

const quiz = {
  questions: [
    { id: 'q1', type: 'MC', correctAnswer: 'a' },
    { id: 'q2', type: 'free-response' },
    { id: 'q3', type: 'free-response' },
    { id: 'q4', type: 'free-response' },
  ] as QuizQuestion[],
};
const graded = { pointsAwarded: 1 } as WrittenAnswerGrade;

const response = (over: Partial<QuizResponse>): QuizResponse =>
  ({
    studentUid: 'u1',
    _responseKey: 'k1',
    status: 'completed',
    answers: ['q2', 'q3', 'q4'].map((questionId) => ({
      questionId,
      answer: 'Because.',
      answeredAt: 1,
    })),
    ...over,
  }) as QuizResponse;

const opensAt = (over: Partial<QuizResponse>) =>
  firstUngradedAnswer(quiz, [response(over)], 'u1')?.questionId;

describe('firstUngradedAnswer', () => {
  it("finds the student's first written answer without a grade", () => {
    expect(firstUngradedAnswer(quiz, [response({})], 'u1')).toEqual({
      questionId: 'q2',
      responseKey: 'k1',
    });
    expect(opensAt({ grading: { q2: graded } })).toBe('q3');
    expect(firstUngradedAnswer(quiz, [response({})], 'u9')).toBeUndefined();
  });

  it('skips a question the student was not given', () => {
    expect(opensAt({ servedQuestionIds: ['q1', 'q3'] })).toBe('q3');
  });

  it('skips a question the student did not choose', () => {
    expect(opensAt({ [NOT_CHOSEN]: ['q2', 'q3'] })).toBe('q4');
  });

  it('skips a question in a section that is not scored', () => {
    expect(
      opensAt({
        [SECTION_SCORING]: { notScored: ['q2'], award: 0 },
      })
    ).toBe('q3');
  });

  it('opens at a written answer before a blank one', () => {
    expect(
      opensAt({
        answers: [{ questionId: 'q3', answer: 'Because.', answeredAt: 1 }],
      })
    ).toBe('q3');
  });
});
