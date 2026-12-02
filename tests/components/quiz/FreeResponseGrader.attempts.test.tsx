import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));

import { FreeResponseGrader } from '@/components/widgets/QuizWidget/components/FreeResponseGrader';
import type { QuizData, QuizResponse } from '@/types';

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Quiz',
  createdAt: 0,
  updatedAt: 0,
  questions: [
    {
      id: 'q1',
      type: 'free-response',
      text: 'First prompt.',
      timeLimit: 0,
      correctAnswer: '',
      incorrectAnswers: [],
      points: 10,
    },
  ],
};

const attempt = (
  studentUid: string,
  n: number,
  answer: string | null
): QuizResponse => ({
  studentUid,
  _responseKey: studentUid,
  answers:
    answer === null
      ? [
          {
            questionId: 'q1',
            answer: '',
            answeredAt: 0,
            unresponded: 'abandoned',
          },
        ]
      : [{ questionId: 'q1', answer, answeredAt: 0 }],
  status: 'completed',
  joinedAt: 0,
  submittedAt: n,
  score: 0,
  tabSwitchWarnings: 0,
  completedAttempts: n,
});

const names = new Map([
  ['a', 'Lovelace, Ada'],
  ['b', 'Hopper, Grace'],
  ['c', 'Babbage, Charles'],
  ['d', 'Young, Dora'],
]);

type SaveFn = React.ComponentProps<typeof FreeResponseGrader>['onSaveGrade'];

const renderGrader = (
  responses: QuizResponse[],
  attempts: Map<string, QuizResponse[]>,
  onSaveGrade: SaveFn = vi.fn().mockResolvedValue(undefined),
  extra: Partial<React.ComponentProps<typeof FreeResponseGrader>> = {}
) =>
  render(
    <FreeResponseGrader
      quiz={quiz}
      responses={responses}
      attemptsByResponseKey={attempts}
      displayNameByResponseKey={names}
      teacherUid="teacher-1"
      onSaveGrade={onSaveGrade}
      onClose={vi.fn()}
      autoAdvance={false}
      allowExcuse
      {...extra}
    />
  );

const flush = () => act(() => Promise.resolve());

describe('FreeResponseGrader — attempts', () => {
  it('lists a student whose latest attempt is blank and opens their answered attempt', () => {
    const live = attempt('a', 2, null);
    renderGrader(
      [live, attempt('b', 1, '<p>only try</p>')],
      new Map([['a', [attempt('a', 1, '<p>first answer</p>'), live]]])
    );
    fireEvent.click(screen.getByText('Lovelace, Ada'));
    expect(screen.getByText('first answer')).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Attempt' });
    const one = screen.getByRole('button', { name: '1' });
    const two = screen.getByRole('button', { name: '2 · No answers' });
    expect(group.contains(one)).toBe(true);
    expect(one.getAttribute('aria-pressed')).toBe('true');
    expect((two as HTMLButtonElement).disabled).toBe(true);
  });

  it('switches between answered attempts and saves to the one shown', async () => {
    const onSave = vi.fn<SaveFn>().mockResolvedValue(undefined);
    const live = attempt('a', 2, '<p>second answer</p>');
    renderGrader(
      [live],
      new Map([['a', [attempt('a', 1, '<p>first answer</p>'), live]]]),
      onSave
    );
    expect(screen.getByText('second answer')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Excuse' }));
    await flush();
    expect(onSave.mock.calls[0].slice(0, 2)).toEqual(['a', 'q1']);
    expect(onSave.mock.calls[0][3]).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: '1' }));
    expect(screen.getByText('first answer')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Excuse' }));
    await flush();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1].slice(0, 2)).toEqual(['a', 'q1']);
    expect(onSave.mock.calls[1][3]).toBe(1);
  });

  it('opens on the attempt the results view asked for', () => {
    const live = attempt('a', 2, '<p>second answer</p>');
    renderGrader(
      [live],
      new Map([['a', [attempt('a', 1, '<p>first answer</p>'), live]]]),
      undefined,
      { initialTarget: { questionId: 'q1', responseKey: 'a', attempt: 1 } }
    );
    expect(screen.getByText('first answer')).toBeTruthy();
  });

  it('stays on the selected student when earlier attempts load and add rows', () => {
    const retaking: QuizResponse = {
      ...attempt('c', 1, null),
      answers: [],
      status: 'in-progress',
    };
    const live = [
      attempt('a', 1, '<p>ada answer</p>'),
      attempt('b', 1, '<p>grace answer</p>'),
      retaking,
    ];
    const props = {
      quiz,
      responses: live,
      displayNameByResponseKey: names,
      teacherUid: 'teacher-1',
      onSaveGrade: vi.fn<SaveFn>().mockResolvedValue(undefined),
      onClose: vi.fn(),
      autoAdvance: false,
    };
    const { rerender } = render(
      <FreeResponseGrader {...props} attemptsByResponseKey={new Map()} />
    );
    fireEvent.click(screen.getByText('Lovelace, Ada'));
    expect(screen.getByText('ada answer')).toBeTruthy();
    rerender(
      <FreeResponseGrader
        {...props}
        attemptsByResponseKey={
          new Map([['c', [attempt('c', 1, '<p>charles answer</p>'), retaking]]])
        }
      />
    );
    expect(screen.getByText('Babbage, Charles')).toBeTruthy();
    expect(screen.getByText('ada answer')).toBeTruthy();
  });

  it('opens on the asked-for student once their earlier attempt loads', () => {
    const retaking: QuizResponse = {
      ...attempt('d', 1, null),
      answers: [],
      status: 'in-progress',
    };
    const props = {
      quiz,
      responses: [attempt('a', 1, '<p>ada answer</p>'), retaking],
      displayNameByResponseKey: names,
      teacherUid: 'teacher-1',
      onSaveGrade: vi.fn<SaveFn>().mockResolvedValue(undefined),
      onClose: vi.fn(),
      autoAdvance: false,
      initialTarget: { questionId: 'q1', responseKey: 'd', attempt: 1 },
    };
    const { rerender } = render(
      <FreeResponseGrader {...props} attemptsByResponseKey={new Map()} />
    );
    rerender(
      <FreeResponseGrader
        {...props}
        attemptsByResponseKey={
          new Map([['d', [attempt('d', 1, '<p>dora answer</p>'), retaking]]])
        }
      />
    );
    expect(screen.getByText('dora answer')).toBeTruthy();
  });

  it('shows no attempt picker for a student with one attempt', () => {
    renderGrader([attempt('b', 1, '<p>only</p>')], new Map());
    expect(screen.queryByRole('group', { name: 'Attempt' })).toBeNull();
  });
});

describe('FreeResponseGrader — unanswered questions', () => {
  it('lists a submitted student who left a written answer blank without holding up grading', () => {
    const blank: QuizResponse = { ...attempt('b', 1, null), answers: [] };
    renderGrader([attempt('a', 1, '<p>answer</p>'), blank], new Map());
    fireEvent.click(screen.getByText('Hopper, Grace'));
    expect(screen.getAllByText('No answer').length).toBeGreaterThan(0);
    expect(document.body.textContent).toMatch(/1\s*\/\s*2\s*graded/i);
  });

  it('lists a submitted student with no recording and offers the scoring choices', () => {
    const spoken: QuizData = {
      ...quiz,
      questions: [
        {
          ...quiz.questions[0],
          recording: { mode: 'audio' },
        } as QuizData['questions'][number],
      ],
    };
    render(
      <FreeResponseGrader
        quiz={spoken}
        responses={[{ ...attempt('b', 1, null), answers: [] }]}
        displayNameByResponseKey={names}
        teacherUid="teacher-1"
        onSaveGrade={vi.fn().mockResolvedValue(undefined)}
        onClose={vi.fn()}
        resolveTakeUrl={vi.fn()}
        autoAdvance={false}
      />
    );
    expect(screen.getByText('Hopper, Grace')).toBeTruthy();
    expect(screen.getByText('No response')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Blank/ })).toBeTruthy();
  });

  it('leaves out a student still working', () => {
    const working: QuizResponse = {
      ...attempt('b', 1, null),
      answers: [],
      status: 'in-progress',
    };
    renderGrader([attempt('a', 1, '<p>answer</p>'), working], new Map());
    expect(screen.queryByText('Hopper, Grace')).toBeNull();
  });
});
