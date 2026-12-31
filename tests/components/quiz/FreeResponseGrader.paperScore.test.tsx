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

const graded = (
  points: number,
  paperScore?: WrittenAnswerGrade['paperScore']
) => ({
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

const privateDoc: PaperPrivateAnswer = {
  scanId: 'scan1',
  status: 'done',
  attempts: 1,
  charged: false,
  updatedAt: 0,
};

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

const PAPER = { scanId: 'scan1', score: 3 };

describe('FreeResponseGrader paper scores', () => {
  it('shows only the standard score while the score matches', () => {
    renderGrader(graded(3, PAPER), privateDoc);
    expect(screen.queryByText(/Paper score/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear override' })).toBeNull();
  });

  it('keeps the paper score when the teacher overrides it', async () => {
    const onSave = renderGrader(graded(3, PAPER), privateDoc);
    const pts = screen.getByLabelText(/^Score$/);
    fireEvent.change(pts, { target: { value: '2' } });
    expect(screen.getByRole('button', { name: 'Clear override' })).toBeTruthy();
    fireEvent.keyDown(pts, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const grade = onSave.mock.calls[0][2];
    expect(grade.pointsAwarded).toBe(2);
    expect(grade.paperScore).toEqual(PAPER);
  });

  it('Clear override keeps the maximum the paper score was out of', async () => {
    const r = graded(2, {
      ...PAPER,
      max: 9,
      bubbled: { points: 3, max: 9 },
    });
    const onSave = renderGrader(
      { ...r, grading: { q1: { ...r.grading.q1, pointsMax: 7 } } },
      privateDoc
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear override' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
    expect(onSave.mock.calls[0][2]).toMatchObject({
      pointsAwarded: 3,
      pointsMax: 9,
    });
  });

  it('records the current maximum when the same score is typed by hand', async () => {
    const onSave = renderGrader(
      graded(2, { ...PAPER, max: 9, bubbled: { points: 3, max: 9 } }),
      privateDoc
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear override' }));
    const pts = screen.getByLabelText(/^Score$/);
    fireEvent.change(pts, { target: { value: '1' } });
    fireEvent.change(pts, { target: { value: '3' } });
    fireEvent.keyDown(pts, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][2]).toMatchObject({
      pointsAwarded: 3,
      pointsMax: 4,
    });
  });

  it('Clear override puts the paper score back', async () => {
    const onSave = renderGrader(graded(2, PAPER), privateDoc);
    expect(screen.queryByText(/Paper score/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear override' }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Score$/).value).toBe('3');
    expect(screen.queryByText(/Paper score/)).toBeNull();
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
    const grade = onSave.mock.calls[0][2];
    expect(grade.pointsAwarded).toBe(3);
    expect(grade.paperScore).toEqual(PAPER);
  });
});
