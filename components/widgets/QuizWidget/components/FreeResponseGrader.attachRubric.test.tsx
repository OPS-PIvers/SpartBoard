import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@/i18n';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: () => undefined }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: () => Promise.resolve(true) }),
}));
// The rubric modal itself is covered elsewhere; this suite checks what the grader hands it.
vi.mock('./RubricBuilderPanel', () => ({
  RubricBuilderPanel: (props: {
    fitTotal?: number;
    onAttach: (r: Rubric) => Promise<void> | void;
  }) => (
    <div role="dialog" aria-label="Rubric">
      <span>{`fit ${props.fitTotal}`}</span>
      <button
        type="button"
        onClick={() =>
          void Promise.resolve(props.onAttach(RUBRIC)).catch(() => undefined)
        }
      >
        Attach to question
      </button>
    </div>
  ),
}));

import { FreeResponseGrader } from './FreeResponseGrader';
import type { QuizData, QuizResponse, Rubric } from '@/types';

const RUBRIC: Rubric = {
  id: 'r1',
  title: 'Essay',
  createdAt: 0,
  updatedAt: 0,
  criteria: [
    {
      id: 'c1',
      name: 'Claim',
      levels: [
        { id: 'l1', label: 'Low', points: 1 },
        { id: 'l2', label: 'High', points: 3 },
      ],
    },
  ],
};

const quizWith = (rubric?: Rubric) =>
  ({
    id: 'quiz-1',
    title: 'Essays',
    questions: [
      {
        id: 'q1',
        text: 'Explain.',
        type: 'free-response',
        correctAnswer: '',
        incorrectAnswers: [],
        timeLimit: 0,
        points: 4,
        ...(rubric ? { rubricId: rubric.id, rubricSnapshot: rubric } : {}),
      },
    ],
  }) as unknown as QuizData;

const typed: QuizResponse = {
  _responseKey: 'ada',
  studentUid: 'u-ada',
  status: 'completed',
  answers: [{ questionId: 'q1', answer: '<p>Because</p>', answeredAt: 1 }],
} as unknown as QuizResponse;

const renderGrader = (
  quiz: QuizData,
  onAttachRubric?: (questionId: string, rubric: Rubric) => Promise<void>
) =>
  render(
    <FreeResponseGrader
      quiz={quiz}
      responses={[typed]}
      displayNameByResponseKey={new Map([['ada', 'Lovelace, Ada']])}
      teacherUid="teacher-1"
      onSaveGrade={() => Promise.resolve()}
      onClose={() => undefined}
      onAttachRubric={onAttachRubric}
    />
  );

describe('FreeResponseGrader Attach rubric', () => {
  it('opens the rubric modal scored out of the question points and attaches to that question', async () => {
    const onAttach = vi.fn(() => Promise.resolve());
    renderGrader(quizWith(), onAttach);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Attach rubric' })
    );
    expect(screen.getByText('fit 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Attach to question' }));
    await waitFor(() => expect(onAttach).toHaveBeenCalledWith('q1', RUBRIC));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Rubric' })).toBeNull()
    );
  });

  it('keeps the modal open when attaching fails', async () => {
    renderGrader(quizWith(), () => Promise.reject(new Error('offline')));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Attach rubric' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Attach to question' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByRole('dialog', { name: 'Rubric' })).toBeTruthy();
  });

  it('is hidden on a question that already has a rubric', async () => {
    renderGrader(quizWith(RUBRIC), () => Promise.resolve());
    await screen.findByText('Explain.');
    expect(screen.queryByRole('button', { name: 'Attach rubric' })).toBeNull();
  });

  it('is hidden when attaching is not offered', async () => {
    renderGrader(quizWith());
    await screen.findByText('Explain.');
    expect(screen.queryByRole('button', { name: 'Attach rubric' })).toBeNull();
  });
});
