import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuizPaperRewordSync } from '@/hooks/useQuizPaperRewordSync';
import type { QuizAssignment, QuizData } from '@/types';

const call = vi.fn();
vi.mock('@/config/firebase', () => ({ functions: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => call }));

const quiz = (choice = 'A'): QuizData =>
  ({
    id: 'q1',
    title: 'Cells',
    questions: [
      {
        id: 'x',
        type: 'MC',
        paperOwnTest: true,
        text: 'Which one?',
        correctAnswer: choice,
        incorrectAnswers: ['B'],
      },
    ],
  }) as unknown as QuizData;
const scanned = { quizId: 'q1', hasPaperResponses: true } as QuizAssignment;

describe('useQuizPaperRewordSync (scanned answers follow an edited quiz)', () => {
  const addToast = vi.fn();
  const render = (assignments = [scanned], enabled = true) =>
    renderHook(() =>
      useQuizPaperRewordSync({
        paperSheets: { enabled },
        canAccessFeature: () => true,
        assignments,
        addToast,
      })
    ).result.current;

  beforeEach(() => {
    vi.clearAllMocks();
    call.mockResolvedValue({ data: {} });
  });

  it('does nothing without scanned answers or with paper off', async () => {
    await render([])(quiz());
    await render([scanned], false)(quiz());
    expect(call).not.toHaveBeenCalled();
  });

  it('sends each wording once', async () => {
    const sync = render();
    await sync(quiz());
    await sync(quiz());
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({ quizId: 'q1' })
    );
    await sync(quiz('A wall'));
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('names skipped questions only the first time', async () => {
    call.mockResolvedValue({ data: { questionsSkipped: ['x'] } });
    const sync = render();
    await sync(quiz());
    await sync(quiz('Changed'));
    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith(
      'Some scanned answers were not updated. Their choices changed too much.',
      'info'
    );
  });

  it('says so once a minute on failure and lets the next save retry', async () => {
    call.mockRejectedValue(new Error('offline'));
    const sync = render();
    await sync(quiz());
    await sync(quiz());
    expect(call).toHaveBeenCalledTimes(2);
    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith(
      'Quiz saved, but scanned answers could not be updated. Save again to retry.',
      'error'
    );
  });
});
