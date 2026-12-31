import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TeacherScoreGrid } from '@/components/widgets/QuizWidget/components/results/TeacherScoreGrid';
import type { QuizQuestion, QuizResponse } from '@/types';

const question: QuizQuestion = {
  id: 'q1',
  type: 'free-response',
  teacherScored: true,
  text: 'Reads the passage aloud',
  timeLimit: 0,
  correctAnswer: '',
  incorrectAnswers: [],
  points: 6,
};

const response = (
  studentUid: string,
  over: Partial<QuizResponse> = {}
): QuizResponse => ({
  studentUid,
  _responseKey: studentUid,
  answers: [],
  status: 'completed',
  joinedAt: 0,
  submittedAt: 0,
  score: 0,
  tabSwitchWarnings: 0,
  completedAttempts: 1,
  ...over,
});

const names: Record<string, string> = {
  a: 'Zimmer, Ana',
  b: 'Abbot, Ben',
  c: 'Moss, Cal',
};

const renderGrid = (responses: QuizResponse[], q = question) => {
  const actions = {
    teacherUid: 't1',
    keyOf: (r: QuizResponse) => r.studentUid,
    nameOf: (r: QuizResponse) => names[r.studentUid],
    onSaveGrade: vi.fn().mockResolvedValue(undefined),
    onClearGrade: vi.fn().mockResolvedValue(undefined),
    onOpenGrader: vi.fn(),
  };
  render(
    <TeacherScoreGrid
      question={q}
      number={1}
      responses={responses}
      actions={actions}
    />
  );
  return actions;
};

const flush = () => act(async () => Promise.resolve());

describe('TeacherScoreGrid', () => {
  it('lists submitted students by last name and leaves out the rest', () => {
    renderGrid([
      response('a'),
      response('b'),
      response('c', { status: 'in-progress' }),
    ]);
    expect(
      screen.getAllByRole('textbox').map((el) => el.getAttribute('aria-label'))
    ).toEqual([
      'Score for Abbot, Ben, question 1',
      'Score for Zimmer, Ana, question 1',
    ]);
  });

  it('saves on Enter and moves to the next student', async () => {
    const { onSaveGrade } = renderGrid([response('a'), response('b')]);
    const [first, second] = screen.getAllByRole('textbox');
    act(() => first.focus());
    fireEvent.change(first, { target: { value: '5' } });
    fireEvent.keyDown(first, { key: 'Enter' });
    await flush();
    expect(document.activeElement).toBe(second);
    expect(onSaveGrade).toHaveBeenCalledWith(
      'b',
      'q1',
      expect.objectContaining({ pointsAwarded: 5, gradedBy: 't1' })
    );
  });

  it('does not save a score over the maximum', async () => {
    const { onSaveGrade } = renderGrid([response('a')]);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.blur(input);
    await flush();
    expect(onSaveGrade).not.toHaveBeenCalled();
    expect(screen.getByText('Enter 0 to 6')).toBeTruthy();
  });

  it('forgets what an old score was scaled from', async () => {
    const { onSaveGrade } = renderGrid([
      response('a', {
        grading: {
          q1: {
            pointsAwarded: 4,
            pointsMax: 6,
            scaledFrom: { points: 2, max: 3 },
            gradedBy: 't1',
            gradedAt: 1,
          },
        },
      }),
    ]);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.blur(input);
    await flush();
    const saved = onSaveGrade.mock.calls[0][2] as object;
    expect(saved).toMatchObject({ pointsAwarded: 5, pointsMax: 6 });
    expect(saved).not.toHaveProperty('scaledFrom');
  });

  it('clears a saved score when the box is emptied', async () => {
    const { onSaveGrade, onClearGrade } = renderGrid([
      response('a', {
        grading: { q1: { pointsAwarded: 4, gradedBy: 't1', gradedAt: 1 } },
      }),
    ]);
    const input = screen.getByRole<HTMLInputElement>('textbox');
    expect(input.value).toBe('4');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    await flush();
    await flush();
    expect(onClearGrade).toHaveBeenCalledWith('a', 'q1');
    expect(onSaveGrade).not.toHaveBeenCalled();
  });

  describe('a score typed over a rubric', () => {
    const rubricQuestion = {
      ...question,
      rubricSnapshot: {
        id: 'r',
        title: 'R',
        criteria: ['c1', 'c2'].map((id) => ({ id, name: id, levels: [] })),
      },
    } as unknown as QuizQuestion;
    const graded = (criteria: string[]) =>
      response('a', {
        grading: {
          q1: {
            pointsAwarded: 4,
            rubricScores: criteria.map((criterionId) => ({
              criterionId,
              levelId: 'l',
              points: 2,
            })),
            overallComment: 'Nice',
            gradedBy: 't1',
            gradedAt: 1,
          },
        },
      });
    const type = async (criteria: string[], values: string[]) => {
      const actions = renderGrid([graded(criteria)], rubricQuestion);
      const input = screen.getByRole('textbox');
      for (const value of values)
        fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
      await flush();
      return actions.onSaveGrade;
    };

    it('drops the rubric scores when the total changes', async () => {
      const save = await type(['c1', 'c2'], ['5']);
      const saved = save.mock.calls[0][2] as object;
      expect(saved).toMatchObject({
        pointsAwarded: 5,
        pointsMax: 6,
        overallComment: 'Nice',
      });
      expect(saved).not.toHaveProperty('rubricScores');
    });

    it('drops a half-finished rubric when the same total is typed', async () => {
      const save = await type(['c1'], ['', '4']);
      const saved = save.mock.calls[0][2] as object;
      expect(saved).toMatchObject({ pointsAwarded: 4 });
      expect(saved).not.toHaveProperty('rubricScores');
    });

    it('counts a half-finished rubric as not scored yet', () => {
      renderGrid([graded(['c1'])], rubricQuestion);
      expect(screen.getByText('0 of 1 scored')).toBeInTheDocument();
    });

    it('saves nothing when a finished rubric already gives that total', async () => {
      expect(await type(['c1', 'c2'], ['', '4'])).not.toHaveBeenCalled();
    });
  });
});
