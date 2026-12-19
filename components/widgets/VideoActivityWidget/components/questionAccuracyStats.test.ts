import { describe, it, expect } from 'vitest';
import { VideoActivityQuestion, VideoActivityResponse } from '@/types';
import {
  computeQuestionAccuracy,
  countCorrectAnswers,
} from './questionAccuracyStats';

function makeQuestion(
  overrides: Partial<VideoActivityQuestion> = {}
): VideoActivityQuestion {
  return {
    id: 'q1',
    timeLimit: 0,
    timestamp: 0,
    text: 'What is 2 + 2?',
    type: 'MC',
    correctAnswer: '4',
    incorrectAnswers: ['3', '5'],
    points: 1,
    ...overrides,
  };
}

function makeResponse(
  answers: VideoActivityResponse['answers']
): VideoActivityResponse {
  return {
    studentUid: 'student-1',
    joinedAt: 0,
    answers,
    completedAt: Date.now(),
    score: null,
  };
}

describe('computeQuestionAccuracy', () => {
  it('scores a single correct answer as 100%', () => {
    const q = makeQuestion();
    const responses = [
      makeResponse([{ questionId: 'q1', answer: '4', answeredAt: 1 }]),
    ];
    expect(computeQuestionAccuracy(q, responses)).toBe(100);
  });

  it('scores a single wrong answer as 0%', () => {
    const q = makeQuestion();
    const responses = [
      makeResponse([{ questionId: 'q1', answer: '3', answeredAt: 1 }]),
    ];
    expect(computeQuestionAccuracy(q, responses)).toBe(0);
  });

  it('credits only the FIRST answer when a response has a duplicate entry for the same question', () => {
    const q = makeQuestion();
    const responses = [
      makeResponse([
        { questionId: 'q1', answer: '3', answeredAt: 1 },
        { questionId: 'q1', answer: '4', answeredAt: 2 },
      ]),
    ];
    expect(computeQuestionAccuracy(q, responses)).toBe(0);
  });

  it('does not let a later duplicate answer inflate accuracy above what the first answer earned', () => {
    const q = makeQuestion();
    const responses = [
      makeResponse([{ questionId: 'q1', answer: '4', answeredAt: 1 }]),
      makeResponse([
        { questionId: 'q1', answer: '3', answeredAt: 1 },
        { questionId: 'q1', answer: '4', answeredAt: 2 },
      ]),
    ];
    expect(computeQuestionAccuracy(q, responses)).toBe(50);
  });

  it('returns 0 for a question nobody answered', () => {
    const q = makeQuestion();
    expect(computeQuestionAccuracy(q, [])).toBe(0);
  });

  it('grades the first entry by list position, ignoring a later duplicate with an earlier answeredAt', () => {
    const q = makeQuestion();
    const responses = [
      makeResponse([
        { questionId: 'q1', answer: '3', answeredAt: 200 },
        { questionId: 'q1', answer: '4', answeredAt: 100 },
      ]),
    ];
    expect(computeQuestionAccuracy(q, responses)).toBe(0);
  });
});

describe('countCorrectAnswers', () => {
  it('counts each question at most once even with duplicate correct answers', () => {
    const questions = [makeQuestion({ id: 'q1' })];
    const response = makeResponse([
      { questionId: 'q1', answer: '4', answeredAt: 1 },
      { questionId: 'q1', answer: '4', answeredAt: 2 },
    ]);
    expect(countCorrectAnswers(response, questions)).toBe(1);
  });

  it('matches the per-question total across a multi-question set', () => {
    const questions = [
      makeQuestion({ id: 'q1', correctAnswer: '4' }),
      makeQuestion({ id: 'q2', correctAnswer: '9' }),
    ];
    const response = makeResponse([
      { questionId: 'q1', answer: '4', answeredAt: 1 },
      { questionId: 'q2', answer: '8', answeredAt: 2 },
    ]);
    expect(countCorrectAnswers(response, questions)).toBe(1);
  });

  it('counts the first entry by list position, not a duplicate with an earlier answeredAt', () => {
    const questions = [makeQuestion({ id: 'q1', correctAnswer: '4' })];
    const response = makeResponse([
      { questionId: 'q1', answer: '3', answeredAt: 200 },
      { questionId: 'q1', answer: '4', answeredAt: 100 },
    ]);
    expect(countCorrectAnswers(response, questions)).toBe(0);
  });
});
