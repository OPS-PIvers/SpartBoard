import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));

import { FreeResponseGrader } from '@/components/widgets/QuizWidget/components/FreeResponseGrader';
import { paperPrivateKey } from '@/utils/paperCropFetch';
import { AuthContext } from '@/context/AuthContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';
import type {
  PaperPrivateAnswer,
  QuizData,
  QuizResponse,
  QuizResponseAnswer,
  WrittenAnswerGrade,
} from '@/types';

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Quiz',
  createdAt: 0,
  updatedAt: 0,
  questions: [
    {
      id: 'mc',
      type: 'MC',
      text: 'Pick.',
      timeLimit: 0,
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
    },
    {
      id: 'q1',
      type: 'free-response',
      text: 'Explain.',
      timeLimit: 0,
      correctAnswer: '',
      incorrectAnswers: [],
      points: 4,
    },
  ],
};

const paperAnswer = (
  over: Partial<QuizResponseAnswer>
): QuizResponseAnswer => ({
  questionId: 'q1',
  answer: '',
  answeredAt: 0,
  paperScanId: 'scan1',
  paperTranscript: 'pending',
  artifacts: [
    {
      id: 'hw_scan1_q1',
      slot: 'primary',
      kind: 'handwriting',
      storagePath: 'paper_written_crops/t1/scan1/1/q1.webp',
      uploadState: 'uploaded',
    },
  ],
  ...over,
});

const response = (key: string, answer: QuizResponseAnswer): QuizResponse => ({
  studentUid: key,
  _responseKey: key,
  answers: [answer],
  status: 'completed',
  joinedAt: 0,
  submittedAt: 0,
  score: 0,
  tabSwitchWarnings: 0,
  completedAttempts: 1,
});

const graded = (points: number, paperScore?: { scanId: string }) => ({
  ...response(
    'ada',
    paperAnswer({ paperTranscript: 'done', answer: '<p>Hi</p>' })
  ),
  grading: {
    q1: {
      pointsAwarded: points,
      gradedBy: 'teacher-1',
      gradedAt: 1,
      ...(paperScore ? { paperScore } : {}),
    },
  },
});

const privateDoc = (newerScore?: number): PaperPrivateAnswer => ({
  scanId: 'scan1',
  status: 'done',
  attempts: 1,
  charged: false,
  updatedAt: 0,
  ...(newerScore !== undefined
    ? {
        newerScan: {
          scanId: 'scan2',
          page: 1,
          state: 'ink',
          score: newerScore,
        },
      }
    : {}),
});

const renderGrader = (
  r: QuizResponse,
  priv: PaperPrivateAnswer,
  onSave = vi
    .fn<(k: string, q: string, g: WrittenAnswerGrade) => Promise<void>>()
    .mockResolvedValue(undefined)
) => {
  render(
    <AuthContext.Provider
      value={
        {
          canAccessFeature: () => true,
          canAccessQuizMediaResponse: () => false,
        } as unknown as AuthContextType
      }
    >
      <FreeResponseGrader
        quiz={quiz}
        responses={[r]}
        displayNameByResponseKey={new Map([['ada', 'Lovelace, Ada']])}
        teacherUid="teacher-1"
        sessionId="s1"
        paperPrivate={new Map([[paperPrivateKey('ada', 'q1'), priv]])}
        resolvePaperCrop={vi
          .fn()
          .mockResolvedValue('data:image/webp;base64,AA')}
        onSaveGrade={onSave}
        onClose={vi.fn()}
      />
    </AuthContext.Provider>
  );
  return onSave;
};

beforeEach(() => window.localStorage.clear());

describe('FreeResponseGrader paper scores', () => {
  it('notes a bubbled score and clears the note when the score changes', async () => {
    const onSave = renderGrader(graded(3, { scanId: 'scan1' }), privateDoc());
    expect(screen.getByText('Scored on paper')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Use paper score/ })
    ).toBeNull();

    const pts = screen.getByLabelText(/^Score$/);
    fireEvent.change(pts, { target: { value: '2' } });
    expect(screen.queryByText('Scored on paper')).toBeNull();
    fireEvent.keyDown(pts, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const grade = onSave.mock.calls[0][2];
    expect(grade.pointsAwarded).toBe(2);
    expect('paperScore' in grade).toBe(false);
  });

  it('keeps the paper score when only the comment changes', async () => {
    const onSave = renderGrader(graded(3, { scanId: 'scan1' }), privateDoc());
    fireEvent.change(document.getElementById('grade-comment') as HTMLElement, {
      target: { value: 'Good start' },
    });
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
    expect(onSave.mock.calls[0][2].paperScore).toEqual({ scanId: 'scan1' });
  });

  it('applies a rescan score with Use paper score', async () => {
    const onSave = renderGrader(graded(2), privateDoc(4));
    expect(screen.queryByText('Scored on paper')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Use paper score (4)' })
    );
    expect(screen.getByLabelText<HTMLInputElement>(/^Score$/).value).toBe('4');
    expect(screen.getByText('Scored on paper')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Use paper score/ })
    ).toBeNull();
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
    const grade = onSave.mock.calls[0][2];
    expect(grade.pointsAwarded).toBe(4);
    expect(grade.paperScore).toEqual({ scanId: 'scan2' });
  });

  it('hides Use paper score when the rescan score is over the points', () => {
    renderGrader(graded(2), privateDoc(9));
    expect(
      screen.queryByRole('button', { name: /Use paper score/ })
    ).toBeNull();
  });
});
