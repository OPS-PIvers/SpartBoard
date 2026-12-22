import React from 'react';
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
});
