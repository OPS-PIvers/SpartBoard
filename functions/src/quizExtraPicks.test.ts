import { describe, it, expect } from 'vitest';
import { scoreMultiAnswerServer } from './plcAssessmentMath';
import { scoreResponseTotal } from './quizResponseTotal';

describe('extra-pick choose-all scoring on the server', () => {
  const cases: [string, string, string[], number][] = [
    ['A|B|D', 'A|B|C', ['D', 'E', 'F'], 2 / 3],
    ['A|B|D|E', 'A|B|C', ['D', 'E', 'F'], 1 / 3],
    ['A|B|C|D|E|F', 'A|B|C', ['D', 'E', 'F'], 0],
    ['A|B|C|D', 'A|B|C', ['D'], 0],
    ['A|B|C', 'A|B|C', [], 1],
    ['A', 'A|B|C', ['D'], 1 / 3],
  ];
  it.each(cases)('%s against %s scores right', (answer, key, wrong, want) => {
    const server = scoreMultiAnswerServer(key, wrong, answer, true).fraction;
    expect(server).toBeCloseTo(want);
  });

  it('is used by the shared total only when the session carries the marker', () => {
    const question = {
      id: 'q',
      text: 'q',
      type: 'MA',
      points: 3,
      choices: ['A', 'B', 'C', 'D', 'E', 'F'],
      correctAnswer: 'A|B|C',
      allowPartialCredit: true,
      rubricCriterionIds: [],
      targets: [],
    };
    const input = {
      questions: [question],
      answers: [{ questionId: 'q', answer: 'A|B|D' }],
    };
    expect(
      scoreResponseTotal({ ...input, extraPickScoring: true }).earned
    ).toBeCloseTo(2);
    expect(scoreResponseTotal(input).earned).toBeCloseTo(1);
  });
});
