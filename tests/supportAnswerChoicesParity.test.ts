import { describe, expect, it } from 'vitest';
import type { QuizQuestion } from '@/types';
import { withQuizAnswerChoices } from '@/components/common/library/assignStepper/modificationGroups';
import { hiddenAnswerTexts } from '@/functions/src/supportStaff/answerChoices';

const mc = (id: string, right: string, wrong: string[]) =>
  ({
    id,
    type: 'MC',
    text: id,
    timeLimit: 0,
    correctAnswer: right,
    incorrectAnswers: wrong,
  }) as QuizQuestion;

const questions = [
  mc('8b1f', 'A', ['B', 'C', 'D']),
  mc('c-22', '4', ['3', '5']),
  mc('one-wrong', 'True', ['False']),
  mc('same-text', 'x', ['x', 'y', 'z']),
  ...Array.from({ length: 12 }, (_, i) =>
    mc(`q-${i * 7919}`, `r${i}`, [`a${i}`, `b${i}`, `c${i}`, `d${i}`])
  ),
];
const served = questions.map((q) => ({
  id: q.id,
  choices: [...q.incorrectAnswers, q.correctAnswer].sort(),
}));

describe('answers hidden after assigning match the ones hidden at assign time', () => {
  it.each([2, 3] as const)('with %i answer choices', (answerChoices) => {
    const client = withQuizAnswerChoices({ s1: { answerChoices } }, questions)
      .s1.hiddenOptionIdsByQuestion;
    expect(client).toBeDefined();
    expect(hiddenAnswerTexts(questions, served, answerChoices)).toEqual(client);
  });

  it('hides nothing when the correct answer is not one of the served choices', () => {
    expect(
      hiddenAnswerTexts(
        [mc('q', 'New answer', ['B', 'C', 'D'])],
        [{ id: 'q', choices: ['A', 'B', 'C', 'D'] }],
        2
      )
    ).toBeUndefined();
  });

  it('always leaves a wrong answer the student was served', () => {
    for (let i = 0; i < 30; i += 1) {
      const hidden = hiddenAnswerTexts(
        [mc(`q${i}`, 'R', ['A', 'B', 'added later', ''])],
        [{ id: `q${i}`, choices: ['R', 'A', 'B'] }],
        2
      );
      expect(hidden?.[`q${i}`]).toHaveLength(1);
    }
  });

  it('works from the answer key and the served choices when the quiz file is unreadable', () => {
    const hidden = hiddenAnswerTexts(
      [{ id: 'q', type: 'MC', correctAnswer: 'A' }],
      [{ id: 'q', choices: ['D', 'A', 'C', 'B'] }],
      2
    );
    expect(hidden?.q).toHaveLength(2);
    expect(hidden?.q).not.toContain('A');
  });
});
