import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { StudentAnswerLine } from '@/components/widgets/QuizWidget/components/results/StudentAnswerLine';
import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import type { QuizQuestion, QuizResponse } from '@/types';
import { formatCategorizeAnswer } from '@/utils/quizAnswerDisplay';
import { computeStudentDrilldown } from '@/utils/quizStudentDrilldown';

const question: QuizQuestion = {
  id: 'q1',
  type: 'Categorize',
  text: 'Sort each sentence.',
  timeLimit: 0,
  points: 2,
  allowPartialCredit: true,
  categories: ['Literal', 'Figurative'],
  correctAnswer: 'The dog ran.:Literal|A zoo.:Figurative|under the tree:',
  incorrectAnswers: [],
};

describe('Categorize results', () => {
  it('marks each card right or wrong under the student category', () => {
    const response = {
      studentUid: 's1',
      status: 'completed',
      submittedAt: 1,
      tabSwitchWarnings: 0,
      answers: [
        {
          questionId: 'q1',
          answer: 'The dog ran.:Literal|A zoo.:Literal',
          answeredAt: 1,
        },
      ],
    } as unknown as QuizResponse;
    const line = computeStudentDrilldown([question], response).lines[0];
    render(
      <ul>
        <StudentAnswerLine line={line} />
      </ul>
    );
    expect(screen.getAllByRole('img', { name: 'Right' }).length).toBe(1);
    expect(
      screen.getAllByRole('img', { name: 'Wrong' }).length
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(/A zoo\./).length).toBeGreaterThan(0);
  });

  it('groups placed cards by category in teacher order', () => {
    expect(
      formatCategorizeAnswer('A zoo.:Figurative|The dog ran.:Literal', [
        'Literal',
        'Figurative',
      ])
    ).toBe('Literal: The dog ran.; Figurative: A zoo.');
  });
});

describe('Categorize translations', () => {
  it('keeps translated cards beside their English cards after the shuffle', () => {
    const pub = toPublicQuestion(question, {
      es: {
        text: 'Ordena',
        categories: ['Literal ES', 'Figurado'],
        categoryCards: ['El perro corrió.', 'Un zoológico.', 'bajo el árbol'],
      },
    });
    const spanish: Record<string, string> = {
      'The dog ran.': 'El perro corrió.',
      'A zoo.': 'Un zoológico.',
      'under the tree': 'bajo el árbol',
    };
    expect(pub.localized?.es.categoryCards).toEqual(
      pub.categoryCards?.map((c) => spanish[c])
    );
    expect(pub.localized?.es.categories).toEqual(['Literal ES', 'Figurado']);
    expect(pub).not.toHaveProperty('correctAnswer');
  });
});
