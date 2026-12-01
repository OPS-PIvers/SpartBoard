import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@/i18n';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: () => undefined }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: () => Promise.resolve(true) }),
}));

import {
  FreeResponseGrader,
  type FreeResponseGraderProps,
} from './FreeResponseGrader';
import type { QuizData, QuizResponse, WrittenAnswerGrade } from '@/types';

const quiz = {
  id: 'quiz-1',
  title: 'Mixed',
  questions: [
    {
      id: 'q1',
      text: 'Pick the right answer.',
      type: 'MC',
      correctAnswer: 'A',
      incorrectAnswers: ['B'],
      timeLimit: 0,
      points: 2,
    },
    {
      id: 'q2',
      text: 'Explain your answer.',
      type: 'free-response',
      correctAnswer: '',
      incorrectAnswers: [],
      timeLimit: 0,
      points: 4,
    },
  ],
} as unknown as QuizData;

const response = (grading?: Record<string, WrittenAnswerGrade>) =>
  ({
    _responseKey: 'ada',
    studentUid: 'u-ada',
    status: 'completed',
    answers: [
      { questionId: 'q1', answer: 'B', answeredAt: 1 },
      { questionId: 'q2', answer: '<p>Because</p>', answeredAt: 2 },
    ],
    ...(grading ? { grading } : {}),
  }) as unknown as QuizResponse;

const renderGrader = (
  props: Partial<FreeResponseGraderProps> & { responses: QuizResponse[] }
) => {
  const onSaveGrade = vi.fn<FreeResponseGraderProps['onSaveGrade']>(() =>
    Promise.resolve()
  );
  const onClearGrade = vi.fn<
    NonNullable<FreeResponseGraderProps['onClearGrade']>
  >(() => Promise.resolve());
  render(
    <FreeResponseGrader
      quiz={quiz}
      displayNameByResponseKey={new Map([['ada', 'Ada Lovelace']])}
      teacherUid="teacher-1"
      onSaveGrade={onSaveGrade}
      onClearGrade={onClearGrade}
      onClose={() => undefined}
      {...props}
    />
  );
  return { onSaveGrade, onClearGrade };
};

describe('FreeResponseGrader score override (D6)', () => {
  it('leaves auto-scored questions out without the option', async () => {
    renderGrader({ responses: [response()] });
    expect(await screen.findByText('Question 1 of 1')).toBeTruthy();
  });

  it('lists auto-scored questions and opens on the one still owed a grade', async () => {
    renderGrader({ responses: [response()], overrideAutoScores: true });
    expect(await screen.findByText('Question 2 of 2')).toBeTruthy();
    expect(screen.getByText(/Explain your answer/)).toBeTruthy();
  });

  it('saves a changed auto score as an override', async () => {
    const { onSaveGrade } = renderGrader({
      responses: [response()],
      overrideAutoScores: true,
      initialTarget: { questionId: 'q1', responseKey: 'ada' },
    });
    expect(await screen.findByText('Question 1 of 2')).toBeTruthy();
    expect(screen.getByText('Auto score: 0 / 2')).toBeTruthy();
    expect(screen.getAllByText('Auto-scored').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText(/^Score$/), {
      target: { value: '1' },
    });
    await waitFor(() => expect(onSaveGrade).toHaveBeenCalled(), {
      timeout: 4000,
    });
    const [key, slot, grade] = onSaveGrade.mock.calls[0];
    expect([key, slot]).toEqual(['ada', 'q1']);
    expect(grade).toMatchObject({ pointsAwarded: 1, override: true });
  });

  it('fills full credit from the shortcut', async () => {
    const { onSaveGrade } = renderGrader({
      responses: [response()],
      overrideAutoScores: true,
      initialTarget: { questionId: 'q1', responseKey: 'ada' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Full credit' }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Score$/).value).toBe('2');
    await waitFor(() => expect(onSaveGrade).toHaveBeenCalled(), {
      timeout: 4000,
    });
    expect(onSaveGrade.mock.calls[0][2]).toMatchObject({
      pointsAwarded: 2,
      override: true,
    });
  });

  it('strikes the auto score and resets an override', async () => {
    const { onClearGrade } = renderGrader({
      responses: [
        response({
          q1: {
            pointsAwarded: 2,
            override: true,
            gradedBy: 't',
            gradedAt: 1,
          },
        }),
      ],
      overrideAutoScores: true,
      initialTarget: { questionId: 'q1', responseKey: 'ada' },
    });
    const auto = await screen.findByText('Auto score: 0 / 2');
    expect(auto.className).toContain('line-through');
    expect(screen.getAllByText('Overridden').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Reset to auto' }));
    await waitFor(() => expect(onClearGrade).toHaveBeenCalledWith('ada', 'q1'));
  });
});

describe('FreeResponseGrader auto score', () => {
  const fibQuiz = {
    id: 'quiz-2',
    title: 'Translated',
    questions: [
      {
        id: 'q3',
        text: 'The ___ sat on the mat.',
        type: 'FIB',
        correctAnswer: 'cat',
        incorrectAnswers: [],
        timeLimit: 0,
        points: 2,
      },
    ],
  } as unknown as QuizData;
  const fibResponse = {
    _responseKey: 'ada',
    studentUid: 'u-ada',
    status: 'completed',
    answers: [{ questionId: 'q3', answer: 'gato', answeredAt: 1 }],
  } as unknown as QuizResponse;

  it('grades a translated blank the way Results does', async () => {
    renderGrader({
      quiz: fibQuiz,
      responses: [fibResponse],
      overrideAutoScores: true,
      initialTarget: { questionId: 'q3', responseKey: 'ada' },
      fibGrading: {
        answers: { q3: { es: ['gato'] } },
        overridesByStudentUid: { 'u-ada': { language: 'es' } },
      },
    });
    expect(await screen.findByText('Auto score: 2 / 2')).toBeTruthy();
  });

  it('shows 0 for the same answer without the translated keys', async () => {
    renderGrader({
      quiz: fibQuiz,
      responses: [fibResponse],
      overrideAutoScores: true,
      initialTarget: { questionId: 'q3', responseKey: 'ada' },
    });
    expect(await screen.findByText('Auto score: 0 / 2')).toBeTruthy();
  });
});
