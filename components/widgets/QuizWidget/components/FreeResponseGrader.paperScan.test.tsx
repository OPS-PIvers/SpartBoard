import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/i18n';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: () => undefined }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: () => Promise.resolve(true) }),
}));

import { FreeResponseGrader } from './FreeResponseGrader';
import { AuthContext } from '@/context/AuthContextValue';
import type { PaperBatch, QuizData, QuizResponse } from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';

beforeAll(() => {
  Object.assign(URL, {
    createObjectURL: () => 'blob:scan',
    revokeObjectURL: () => undefined,
  });
});

const quiz = {
  id: 'quiz-1',
  title: 'Paper',
  questions: [
    {
      id: 'q1',
      text: 'Pick the right answer.',
      type: 'MC',
      correctAnswer: 'A',
      incorrectAnswers: ['B', 'C', 'D'],
      timeLimit: 0,
    },
  ],
} as unknown as QuizData;

const batch: PaperBatch = {
  id: 'batch-1',
  quizId: 'quiz-1',
  rosterIds: [],
  questionCount: 1,
  choiceCount: 4,
  seats: {},
  spareSeats: [],
  pagesPerSheet: 1,
  createdAt: 0,
};

const paperResponse = (withPage: boolean, blank = false) =>
  ({
    _responseKey: 'ada',
    studentUid: 'u-ada',
    status: 'completed',
    paperBatchId: 'batch-1',
    paperSeat: 1,
    answers: blank ? [] : [{ questionId: 'q1', answer: 'B', answeredAt: 1 }],
    ...(withPage
      ? {
          paperPages: [
            {
              id: 'pg_scan-1_1',
              slot: 'primary',
              kind: 'paper-page',
              storagePath: 'paper_pages/t/scan-1/1/1.webp',
              uploadState: 'uploaded',
            },
          ],
        }
      : {}),
  }) as unknown as QuizResponse;

const renderGrader = (response: QuizResponse, flagOn = true) => {
  const loadKeptPage = vi.fn(() =>
    Promise.resolve(new Blob(['x'], { type: 'image/jpeg' }))
  );
  const auth = {
    canAccessFeature: (id: string) => flagOn && id === 'grader-paper-scan',
    canAccessQuizMediaResponse: () => false,
  } as unknown as AuthContextType;
  render(
    <AuthContext.Provider value={auth}>
      <FreeResponseGrader
        quiz={quiz}
        responses={[response]}
        displayNameByResponseKey={new Map([['ada', 'Ada Lovelace']])}
        teacherUid="teacher-1"
        sessionId="session-1"
        overrideAutoScores
        initialTarget={{ questionId: 'q1', responseKey: 'ada' }}
        loadPaperBatch={() => Promise.resolve(batch)}
        loadKeptPage={loadKeptPage}
        onSaveGrade={() => Promise.resolve()}
        onClose={() => undefined}
      />
    </AuthContext.Provider>
  );
  return { loadKeptPage };
};

describe('FreeResponseGrader scanned sheet', () => {
  it("cuts the question from the student's kept page and shows the whole page on request", async () => {
    const { loadKeptPage } = renderGrader(paperResponse(true));
    const img = await screen.findByAltText('Scanned sheet, page 1');
    expect(img.getAttribute('src')).toMatch(/^blob:/);
    expect(loadKeptPage).toHaveBeenCalledTimes(1);
    expect(img.className).toContain('absolute');
    fireEvent.click(screen.getByRole('radio', { name: 'Whole page' }));
    expect(
      (await screen.findByAltText('Scanned sheet, page 1')).className
    ).toContain('w-full');
  });

  it('lists a blank paper row so its scan can be checked and scored', async () => {
    renderGrader(paperResponse(true, true));
    expect(await screen.findByAltText('Scanned sheet, page 1')).toBeTruthy();
    expect(screen.getByText(/didn.t answer this question/)).toBeTruthy();
  });

  it('shows nothing when no page was kept', async () => {
    renderGrader(paperResponse(false));
    expect(await screen.findByText(/Pick the right answer/)).toBeTruthy();
    expect(screen.queryByText('Scanned sheet')).toBeNull();
  });

  it('shows nothing with the flag off', async () => {
    const { loadKeptPage } = renderGrader(paperResponse(true), false);
    expect(await screen.findByText(/Pick the right answer/)).toBeTruthy();
    expect(screen.queryByText('Scanned sheet')).toBeNull();
    expect(loadKeptPage).not.toHaveBeenCalled();
  });
});
