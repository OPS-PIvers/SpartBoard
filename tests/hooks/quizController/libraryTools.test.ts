import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useQuizMerge } from '@/components/widgets/QuizWidget/controller/useQuizMerge';
import { useQuizPublishState } from '@/components/widgets/QuizWidget/controller/useQuizPublishState';
import { useQuizChooseCounts } from '@/components/widgets/QuizWidget/controller/useQuizChooseCounts';
import {
  applySectionCounts,
  sectionRuleChanges,
  sessionNeedsCounts,
} from '@/hooks/quizCountedChoicesWrite';
import type { QuizAssignment, QuizData, QuizMetadata } from '@/types';

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/hooks/quizCountedChoicesWrite', () => ({
  applySectionCounts: vi.fn(),
  sectionRuleChanges: vi.fn(),
  sessionNeedsCounts: vi.fn(),
}));

const meta = (id: string) =>
  ({ id, title: `Quiz ${id}`, driveFileId: `f-${id}` }) as QuizMetadata;
const question = (text: string) => ({
  id: `id-${text}`,
  type: 'MC',
  text,
  correctAnswer: 'yes',
  incorrectAnswers: ['no'],
});
const quiz = (...texts: string[]) =>
  ({ questions: texts.map(question) }) as unknown as QuizData;

describe('useQuizMerge', () => {
  const loadQuizData = vi.fn();
  const saveQuiz = vi.fn();
  const showConfirm = vi.fn();
  const addToast = vi.fn();
  const setEditingQuiz = vi.fn();
  const setEditingMeta = vi.fn();
  const merge = () =>
    renderHook(() =>
      useQuizMerge({
        loadQuizData,
        saveQuiz,
        showConfirm,
        addToast,
        setEditingQuiz,
        setEditingMeta,
      })
    ).result.current.handleMergeQuizzes([meta('1'), meta('2')]);

  beforeEach(() => {
    vi.resetAllMocks();
    loadQuizData.mockImplementation((id: string) =>
      Promise.resolve(id === 'f-1' ? quiz('a', 'b') : quiz('b', 'c'))
    );
    saveQuiz.mockResolvedValue(meta('merged'));
  });

  it.each([
    [true, ['a', 'b', 'c']],
    [false, ['a', 'b', 'b', 'c']],
  ])(
    'asks about duplicates (remove: %s) and opens the result',
    async (remove, texts) => {
      showConfirm.mockResolvedValue(remove);
      expect(await merge()).toBe(true);
      const saved = saveQuiz.mock.calls[0][0] as QuizData;
      expect(saved.questions.map((q) => q.text)).toEqual(texts);
      expect(saved.title).toBe('Quiz 1 + Quiz 2');
      expect(new Set(saved.questions.map((q) => q.id)).size).toBe(texts.length);
      expect(setEditingQuiz).toHaveBeenCalledWith(saved);
      expect(setEditingMeta).toHaveBeenCalledWith(meta('merged'));
    }
  );

  it('brings passages, sections and bank questions along', async () => {
    const passage = { id: 'p', type: 'text', url: '', label: 'Fox', text: 'x' };
    const full = {
      title: 'Full',
      language: 'es',
      questions: [
        {
          ...question('a'),
          stimulusIds: ['p'],
          passageRef: { stimulusId: 'p', blockIds: [] },
        },
      ],
      stimuli: [passage],
      sections: [{ id: 's', title: 'Reading', chooseCount: 1 }],
      bankSlots: [
        {
          id: 'b',
          bankId: 'bank',
          bankTitle: 'Bank',
          mode: 'random',
          count: 2,
        },
      ],
      order: [
        { kind: 'section', id: 's' },
        { kind: 'slot', id: 'b' },
        { kind: 'question', id: 'id-a' },
      ],
    } as unknown as QuizData;
    const plain = { ...quiz('c'), title: 'Plain', language: 'es' };
    loadQuizData.mockImplementation((id: string) =>
      Promise.resolve(id === 'f-1' ? full : plain)
    );
    await merge();
    const saved = saveQuiz.mock.calls[0][0] as QuizData;
    expect(saved.stimuli).toEqual([
      { ...passage, id: saved.questions[0].stimulusIds?.[0] },
    ]);
    expect(saved.questions[0].passageRef?.stimulusId).toBe(
      saved.stimuli?.[0].id
    );
    expect(saved.language).toBe('es');
    expect(saved.bankSlots).toMatchObject([{ bankId: 'bank', count: 2 }]);
    expect(saved.sections?.map((s) => s.title)).toEqual(['Reading', 'Plain']);
    expect(saved.order).toEqual([
      { kind: 'section', id: saved.sections?.[0].id },
      { kind: 'slot', id: saved.bankSlots?.[0].id },
      { kind: 'question', id: saved.questions[0].id },
      { kind: 'section', id: saved.sections?.[1].id },
      { kind: 'question', id: saved.questions[1].id },
    ]);
  });

  it('reports a failed read and saves nothing', async () => {
    loadQuizData.mockRejectedValue(new Error('Drive is down'));
    expect(await merge()).toBe(false);
    expect(addToast).toHaveBeenCalledWith('Drive is down', 'error');
    expect(saveQuiz).not.toHaveBeenCalled();
  });
});

describe('useQuizPublishState', () => {
  it('asks first when the quiz is still running', () => {
    const { result } = renderHook(() =>
      useQuizPublishState({
        countPendingPaperTranscripts: vi.fn(),
        loadHasAttemptsLeft: vi.fn(),
      })
    );
    const live = { id: 'a', status: 'active' } as QuizAssignment;
    const ended = { id: 'b', status: 'inactive' } as QuizAssignment;
    act(() => result.current.requestPublishScores(live));
    expect(result.current.publishInProgressFor).toBe(live);
    expect(result.current.publishingAssignment).toBeNull();
    act(() => result.current.requestPublishScores(ended));
    expect(result.current.publishingAssignment).toBe(ended);
  });

  it('counts waiting paper answers across the chosen assignments', async () => {
    const count = vi.fn((id: string) => Promise.resolve(id === 'a' ? 2 : 3));
    const { result } = renderHook(() =>
      useQuizPublishState({
        countPendingPaperTranscripts: count,
        loadHasAttemptsLeft: vi.fn(),
      })
    );
    expect(result.current.publishWrittenReturn).toBeUndefined();
    act(() => {
      void result.current.bulkPublish.request([
        { id: 'a', hasPaperWritten: true },
        { id: 'b', hasPaperWritten: true },
        { id: 'c' },
      ] as QuizAssignment[]);
    });
    expect(await result.current.publishWrittenReturn?.loadPendingCount()).toBe(
      5
    );
  });
});

describe('useQuizPublishState loadAnswersHeld', () => {
  const live = { id: 'a', status: 'active' } as QuizAssignment;
  const other = { id: 'b', status: 'paused' } as QuizAssignment;
  const ended = { id: 'c', status: 'inactive' } as QuizAssignment;
  const setup = (heldId: string) => {
    const load = vi.fn((id: string) => Promise.resolve(id === heldId));
    const { result } = renderHook(() =>
      useQuizPublishState({
        countPendingPaperTranscripts: vi.fn(),
        loadHasAttemptsLeft: load,
      })
    );
    return { load, result };
  };

  it('checks an open quiz, and skips one that has ended', async () => {
    const { result } = setup('a');
    expect(result.current.loadAnswersHeld).toBeUndefined();
    act(() => result.current.setPublishingAssignment(live));
    expect(await result.current.loadAnswersHeld?.()).toBe(true);
    act(() => result.current.setPublishingAssignment(ended));
    expect(result.current.loadAnswersHeld).toBeUndefined();
  });

  it('skips a quiz that this publish will end', () => {
    const { result } = setup('a');
    act(() => {
      result.current.setPublishEndsAssignment(true);
      result.current.setPublishingAssignment(live);
    });
    expect(result.current.loadAnswersHeld).toBeUndefined();
  });

  it('checks every open quiz in a bulk publish', async () => {
    const { load, result } = setup('b');
    act(() => {
      void result.current.bulkPublish.request([live, other, ended]);
    });
    expect(await result.current.loadAnswersHeld?.()).toBe(true);
    expect(load.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
  });
});

describe('useQuizChooseCounts', () => {
  const loadQuizData = vi.fn();
  const showConfirm = vi.fn();
  const addToast = vi.fn();
  const after = quiz('a');
  const changes = new Map([['s', { chooseCount: 2 }]]);
  const offer = () =>
    renderHook(() =>
      useQuizChooseCounts({
        assignments: [
          { id: 'mine', quizId: '1' },
          { id: 'other', quizId: '2' },
        ] as QuizAssignment[],
        showConfirm,
        loadQuizData,
        loadBankContentsForQuiz: vi.fn(),
        addToast,
      })
    ).result.current.offerChooseCountUpdate(null, after, meta('1'));

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(sectionRuleChanges).mockReturnValue(changes);
    vi.mocked(sessionNeedsCounts).mockResolvedValue(true);
  });

  it('updates only the assignments of this quiz, after a yes', async () => {
    showConfirm.mockResolvedValue(true);
    await offer();
    expect(vi.mocked(applySectionCounts).mock.calls).toEqual([
      [{ sessionId: 'mine', changes, quiz: after }],
    ]);
    expect(addToast).toHaveBeenCalledWith('Assignment updated.', 'success');
  });

  it('names what changed in the question', async () => {
    showConfirm.mockResolvedValue(false);
    await offer();
    vi.mocked(sectionRuleChanges).mockReturnValue(
      new Map([['s', { notScored: true, awardPoints: 0 }]])
    );
    await offer();
    expect(
      showConfirm.mock.calls.map(([message]) => message as string)
    ).toEqual([
      'This quiz has 1 assignment. Use the new answer count there too? Scores update to match.',
      'This quiz has 1 assignment. Use the new section scoring there too? Scores update to match.',
    ]);
  });

  it('writes nothing after a no, or when no count changed', async () => {
    showConfirm.mockResolvedValue(false);
    await offer();
    vi.mocked(sectionRuleChanges).mockReturnValue(new Map());
    await offer();
    expect(showConfirm).toHaveBeenCalledTimes(1);
    expect(applySectionCounts).not.toHaveBeenCalled();
  });

  it('offers a retry when the write fails', async () => {
    showConfirm.mockResolvedValue(true);
    vi.mocked(applySectionCounts).mockRejectedValue(new Error('denied'));
    await offer();
    expect(addToast).toHaveBeenCalledWith(
      'Could not update the assignments.',
      'error',
      expect.objectContaining({ label: 'Retry' })
    );
  });
});
