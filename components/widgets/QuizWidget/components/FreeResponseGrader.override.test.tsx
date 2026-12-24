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
    expect(screen.getByLabelText<HTMLInputElement>(/^Score$/).placeholder).toBe(
      '0'
    );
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

  it('clears an override from the undo icon', async () => {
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
    expect((await screen.findAllByText('Overridden')).length).toBeGreaterThan(
      0
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear override' }));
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
        questions: undefined,
      },
    });
    expect(
      (await screen.findByLabelText<HTMLInputElement>(/^Score$/)).placeholder
    ).toBe('2');
  });

  it('gives Part B its points once Part A is overridden to correct', async () => {
    const parts = {
      id: 'quiz-3',
      title: 'Parts',
      questions: ['a', 'b'].map((id) => ({
        id,
        text: `Part ${id}`,
        type: 'MC',
        correctAnswer: 'Yes',
        incorrectAnswers: ['No'],
        timeLimit: 0,
        points: 2,
        partGroup: 'g1',
        ...(id === 'b' ? { needsPartA: true } : {}),
      })),
    } as unknown as QuizData;
    const student = {
      _responseKey: 'ada',
      studentUid: 'u-ada',
      status: 'completed',
      answers: [
        { questionId: 'a', answer: 'No', answeredAt: 1 },
        { questionId: 'b', answer: 'Yes', answeredAt: 2 },
      ],
      grading: {
        a: { pointsAwarded: 2, override: true, gradedBy: 't', gradedAt: 1 },
      },
    } as unknown as QuizResponse;
    renderGrader({
      quiz: parts,
      responses: [student],
      overrideAutoScores: true,
      initialTarget: { questionId: 'b', responseKey: 'ada' },
      fibGrading: { questions: parts.questions },
    });
    expect(
      (await screen.findByLabelText<HTMLInputElement>(/^Score$/)).placeholder
    ).toBe('2');
  });

  it('shows 0 for the same answer without the translated keys', async () => {
    renderGrader({
      quiz: fibQuiz,
      responses: [fibResponse],
      overrideAutoScores: true,
      initialTarget: { questionId: 'q3', responseKey: 'ada' },
    });
    expect(
      (await screen.findByLabelText<HTMLInputElement>(/^Score$/)).placeholder
    ).toBe('0');
  });
});

describe('FreeResponseGrader answers to auto-scored questions', () => {
  it.each([
    ['Categorize', 'oak:Plants|dog:Animals', 'Plants: oak; Animals: dog'],
    ['MA', 'smiled|laughed', 'smiled; laughed'],
    ['MC', 'x < 5', 'x < 5'],
  ])('shows a %s answer the way Results does', async (type, answer, shown) => {
    const one = {
      id: 'quiz-4',
      title: 'One',
      questions: [
        {
          id: 'q9',
          text: 'Sort.',
          type,
          correctAnswer: answer,
          incorrectAnswers: [],
          timeLimit: 0,
          points: 2,
        },
      ],
    } as unknown as QuizData;
    renderGrader({
      quiz: one,
      responses: [
        {
          _responseKey: 'ada',
          studentUid: 'u-ada',
          status: 'completed',
          answers: [{ questionId: 'q9', answer, answeredAt: 1 }],
        } as unknown as QuizResponse,
      ],
      overrideAutoScores: true,
    });
    expect(await screen.findByText(shown)).toBeInTheDocument();
  });
});

describe('FreeResponseGrader score out of range', () => {
  it('names the highest score allowed', async () => {
    renderGrader({ responses: [response()] });
    const box = await screen.findByLabelText<HTMLInputElement>(/^Score$/);
    fireEvent.change(box, { target: { value: '9' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(
      screen.getAllByText('Score must be between 0 and 4.').length
    ).toBeGreaterThan(1);
    expect(screen.queryByText(/\{\{max\}\}/)).toBeNull();
  });
});

describe('FreeResponseGrader blanked score', () => {
  const marked = (overallComment?: string) =>
    response({
      q2: {
        pointsAwarded: 2,
        gradedBy: 't',
        gradedAt: 1,
        ...(overallComment ? { overallComment } : {}),
      },
    });
  const blankTheScore = async () => {
    const box = await screen.findByLabelText<HTMLInputElement>(/^Score$/);
    expect(box.value).toBe('2');
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.blur(box);
  };
  const open = (
    r: QuizResponse,
    props: Partial<FreeResponseGraderProps> = {}
  ) =>
    renderGrader({
      responses: [r],
      initialTarget: { questionId: 'q2', responseKey: 'ada' },
      ...props,
    });

  it('clears the mark when the score box is left blank', async () => {
    const { onClearGrade, onSaveGrade } = open(marked(), {
      clearOnBlankPoints: true,
    });
    await blankTheScore();
    await waitFor(() => expect(onClearGrade).toHaveBeenCalledWith('ada', 'q2'));
    expect(onSaveGrade).not.toHaveBeenCalled();
  });

  it('keeps a mark that still has a comment', async () => {
    const { onClearGrade } = open(marked('Good start'), {
      clearOnBlankPoints: true,
    });
    await blankTheScore();
    expect(onClearGrade).not.toHaveBeenCalled();
  });

  it('keeps the mark without the option', async () => {
    const { onClearGrade } = open(marked());
    await blankTheScore();
    expect(onClearGrade).not.toHaveBeenCalled();
  });
});
