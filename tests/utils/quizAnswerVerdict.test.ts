import { describe, it, expect } from 'vitest';
import { answerVerdict, withoutAnswerVerdict } from '@/utils/quizAnswerVerdict';
import { recapChoiceMarks } from '@/utils/quizRecapChoiceMarks';
import { answersWithoutVerdicts } from '@/utils/quizResultsVisibility';

describe('answerVerdict', () => {
  it('adds points and right picks for a partly right choose-all answer', () => {
    expect(
      answerVerdict({ type: 'MA', correctAnswer: 'A|B|C' }, 'A|D', {
        isCorrect: false,
        pointsEarned: 1 / 3,
        pointsMax: 2,
        state: 'scored',
      })
    ).toEqual({
      isCorrect: false,
      earnedPoints: 0.33,
      possiblePoints: 2,
      rightPicks: ['A'],
    });
  });

  it('never lists right options the student left unpicked', () => {
    const v = answerVerdict({ type: 'MA', correctAnswer: 'A|B' }, 'C', {
      isCorrect: false,
      pointsEarned: 0,
      pointsMax: 1,
    });
    expect(v.rightPicks).toEqual([]);
  });

  it('adds no points while an answer awaits a teacher grade', () => {
    expect(
      answerVerdict({ type: 'short' }, 'x', {
        isCorrect: false,
        pointsEarned: 0,
        pointsMax: 4,
        state: 'awaiting-grade',
      })
    ).toEqual({ isCorrect: false });
  });
});

describe('hiding verdicts', () => {
  it('strips points and picks with isCorrect', () => {
    const a = {
      questionId: 'q',
      answer: 'A',
      answeredAt: 1,
      isCorrect: true,
      earnedPoints: 1,
      possiblePoints: 1,
      rightPicks: ['A'],
    };
    expect(withoutAnswerVerdict(a)).toEqual({
      questionId: 'q',
      answer: 'A',
      answeredAt: 1,
    });
    expect(answersWithoutVerdicts([a])).toEqual([
      { questionId: 'q', answer: 'A', answeredAt: 1 },
    ]);
  });
});

describe('recapChoiceMarks with right picks', () => {
  it('marks each choose-all pick without showing missed options', () => {
    expect(
      recapChoiceMarks('MA', ['A', 'B', 'C', 'D'], 'A|D', false, undefined, [
        'A',
      ])
    ).toEqual(['right', 'none', 'none', 'wrong']);
  });
});
