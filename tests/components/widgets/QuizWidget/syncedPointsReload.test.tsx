import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSyncedPointsReload } from '@/components/widgets/QuizWidget/controller/useSyncedPointsReload';
import { TeacherScoreGrid } from '@/components/widgets/QuizWidget/components/results/TeacherScoreGrid';
import type {
  QuizAssignment,
  QuizConfig,
  QuizData,
  QuizResponse,
  WrittenAnswerGrade,
} from '@/types';

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const quizOf = (points: number) =>
  ({
    id: 'quiz1',
    title: 'Essay',
    questions: [
      {
        id: 'w1',
        type: 'free-response',
        teacherScored: true,
        text: 'Explain.',
        points,
      },
    ],
  }) as unknown as QuizData;
const assignmentOf = (points?: number) =>
  ({
    id: 'a1',
    quizId: 'quiz1',
    ...(points
      ? { syncedPoints: { version: 2, at: 5, points: { w1: points } } }
      : {}),
  }) as unknown as QuizAssignment;
const responses = [
  {
    studentUid: 's1',
    status: 'completed',
    answers: [{ questionId: 'w1', answer: 'Because', answeredAt: 1 }],
    grading: {
      w1: { pointsAwarded: 3, pointsMax: 4, gradedBy: 't1', gradedAt: 1 },
    },
  },
] as unknown as QuizResponse[];

const loadKeyQuizFor = vi.fn<(a: QuizAssignment) => Promise<QuizData | null>>();
const saveGrade =
  vi.fn<
    (key: string, id: string, grade: WrittenAnswerGrade) => Promise<void>
  >();

const OpenResults: React.FC<{
  assignment: QuizAssignment;
  view?: QuizConfig['view'];
}> = ({ assignment, view = 'results' }) => {
  const [quiz, setLoadedQuizData] = useState<QuizData | null>(quizOf(4));
  useSyncedPointsReload({
    config: { view, activeAssignmentId: 'a1' },
    assignments: [assignment],
    loadKeyQuizFor,
    setLoadedQuizData,
  });
  return (
    quiz && (
      <TeacherScoreGrid
        question={quiz.questions[0]}
        number={1}
        responses={responses}
        actions={{
          teacherUid: 't1',
          keyOf: (r) => r.studentUid,
          nameOf: () => 'Ada',
          onSaveGrade: saveGrade,
          onClearGrade: () => Promise.resolve(),
          onOpenGrader: vi.fn(),
        }}
      />
    )
  );
};

describe('results left open while another page syncs new points', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    saveGrade.mockResolvedValue();
    loadKeyQuizFor.mockImplementation((a) =>
      Promise.resolve(quizOf(a.syncedPoints?.points.w1 ?? 4))
    );
  });

  it('shows the new points, keeps a half-typed score and saves it out of them', async () => {
    const { rerender } = render(<OpenResults assignment={assignmentOf()} />);
    const input = screen.getByRole('textbox');
    input.focus();
    fireEvent.change(input, { target: { value: '8' } });
    await act(async () => {
      rerender(<OpenResults assignment={assignmentOf(10)} />);
      await Promise.resolve();
    });
    expect(screen.getByText('/ 10')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBe(input);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('8');
    await act(async () => {
      fireEvent.blur(input);
      await Promise.resolve();
    });
    expect(saveGrade).toHaveBeenCalledWith(
      's1',
      'w1',
      expect.objectContaining({ pointsAwarded: 8, pointsMax: 10 })
    );
  });

  it('reloads nothing away from the results or without a sync', () => {
    render(<OpenResults assignment={assignmentOf(10)} view="manager" />);
    render(<OpenResults assignment={assignmentOf()} />);
    expect(loadKeyQuizFor).not.toHaveBeenCalled();
  });

  it('keeps what is shown when the quiz cannot be read', async () => {
    loadKeyQuizFor.mockRejectedValue(new Error('offline'));
    await act(async () => {
      render(<OpenResults assignment={assignmentOf(10)} />);
      await Promise.resolve();
    });
    expect(screen.getByText('/ 4')).toBeInTheDocument();
  });
});
