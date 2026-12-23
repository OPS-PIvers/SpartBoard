import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useQuizLoader } from '@/hooks/useQuizLoader';
import type { BankSource } from '@/hooks/useBankSources';
import type { QuizData, QuizMetadata } from '@/types';

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const meta = { id: 'q1', driveFileId: 'library-1' } as QuizMetadata;
const file = (id: string): QuizData =>
  ({
    id: 'q1',
    title: id,
    questions: [
      {
        id: 'x',
        type: 'MC',
        text: 'Q',
        correctAnswer: id,
        incorrectAnswers: [],
      },
    ],
  }) as unknown as QuizData;

describe('useQuizLoader (the quiz shared by preview, results and monitor)', () => {
  const addToast = vi.fn();
  const setView = vi.fn();
  const loadQuizData = vi.fn();
  const saveDriveSnapshot = vi.fn();
  const loadBankContent = vi.fn();
  const loadBankContentsForQuiz = vi.fn();
  const render = () =>
    renderHook(() =>
      useQuizLoader({
        quizzes: [meta],
        loadQuizData,
        saveDriveSnapshot,
        loadBankContent,
        loadBankContentsForQuiz,
        setView,
        addToast,
      })
    ).result;

  beforeEach(() => {
    vi.resetAllMocks();
    loadQuizData.mockImplementation((id: string) => Promise.resolve(file(id)));
  });

  it('shows loading while it reads, then holds the quiz and its file', async () => {
    let release: (quiz: QuizData) => void = () => undefined;
    loadQuizData.mockReturnValue(
      new Promise<QuizData>((resolve) => (release = resolve))
    );
    const result = render();
    let done: Promise<QuizData | null> = Promise.resolve(null);
    act(() => {
      done = result.current.loadQuiz(meta);
    });
    expect(result.current.loadingQuizData).toBe(true);
    await act(async () => {
      release(file('library-1'));
      await done;
    });
    expect(result.current.loadingQuizData).toBe(false);
    expect(result.current.loadedQuizData?.title).toBe('library-1');
    expect(result.current.loadedQuizFileId).toBe('library-1');
  });

  it('keeps the error for the library and clears it on the next load', async () => {
    loadQuizData.mockRejectedValueOnce(new Error('offline'));
    const result = render();
    await act(async () => {
      expect(await result.current.loadQuiz(meta)).toBeNull();
    });
    expect(addToast).toHaveBeenCalledWith('offline', 'error');
    expect(result.current.dataError).toBe('offline');
    await act(async () => void (await result.current.loadQuiz(meta)));
    expect(result.current.dataError).toBeNull();
  });

  it('a quiet load throws instead of showing a message', async () => {
    loadQuizData.mockRejectedValue(new Error('offline'));
    const result = render();
    await act(async () => {
      await expect(
        result.current.loadQuiz(meta, undefined, true)
      ).rejects.toThrow('offline');
    });
    expect(addToast).not.toHaveBeenCalled();
    expect(result.current.loadingQuizData).toBe(false);
  });

  it('loads an assignment’s own copy and holds that file id', async () => {
    const result = render();
    await act(
      async () =>
        void (await result.current.loadAnswerKeyQuiz(meta, {
          frozenDriveFileId: 'frozen-1',
        }))
    );
    expect(loadQuizData).toHaveBeenNthCalledWith(1, 'frozen-1');
    expect(result.current.loadedQuizFileId).toBe('frozen-1');
  });

  it.each(['loadQuizQuietly', 'loadAnswerKeyQuizQuietly'] as const)(
    '%s never replaces the open quiz or shows a spinner',
    async (name) => {
      const result = render();
      await act(async () => {
        const quiz = await result.current[name](meta, {});
        expect(quiz?.title).toBe('library-1');
      });
      expect(result.current.loadedQuizData).toBeNull();
      expect(result.current.loadingQuizData).toBe(false);
      loadQuizData.mockRejectedValue(new Error('offline'));
      await act(async () => {
        expect(await result.current[name](meta, {})).toBeNull();
      });
      expect(addToast).toHaveBeenCalledWith('offline', 'error');
    }
  );

  it('opens a question bank as a preview', async () => {
    loadBankContent.mockResolvedValue({ id: 'b1', title: '', questions: [] });
    const result = render();
    await act(() =>
      result.current.previewBankSource({ title: 'Unit 1' } as BankSource)
    );
    expect(result.current.loadedQuizData).toMatchObject({
      id: 'b1',
      title: 'Unit 1',
    });
    expect(result.current.loadedQuizFileId).toBeNull();
    expect(setView).toHaveBeenCalledWith('preview');
  });

  it('assigns without a frozen copy when the snapshot fails or banks are drawn', async () => {
    const result = render();
    saveDriveSnapshot.mockResolvedValueOnce('frozen-1');
    expect(await result.current.freezeForAssign(file('a'))).toBe('frozen-1');
    saveDriveSnapshot.mockRejectedValueOnce(new Error('x'));
    expect(await result.current.freezeForAssign(file('a'))).toBeUndefined();
    saveDriveSnapshot.mockClear();
    const banked = {
      ...file('a'),
      bankSlots: [{ id: 'slot', bankId: 'b1', mode: 'random', count: 2 }],
    } as unknown as QuizData;
    expect(await result.current.freezeForAssign(banked)).toBeUndefined();
    expect(saveDriveSnapshot).not.toHaveBeenCalled();
  });

  it('previews a bank quiz unfilled when the banks fail to load', async () => {
    loadBankContentsForQuiz.mockRejectedValue(new Error('x'));
    const banked = {
      ...file('a'),
      bankSlots: [{ id: 'slot', bankId: 'b1', mode: 'random', count: 2 }],
    } as unknown as QuizData;
    expect(await render().current.withSampleBankDraw(banked)).toBe(banked);
    expect(addToast).toHaveBeenCalledWith(
      'Could not load the question banks for this quiz.',
      'error'
    );
  });
});
