import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useQuizPendingOpens } from '@/components/widgets/QuizWidget/controller/useQuizPendingOpens';
import type {
  QuizAssignment,
  QuizConfig,
  QuizData,
  QuizMetadata,
  WidgetData,
} from '@/types';

vi.mock('@/components/widgets/QuizWidget/usePendingQuizPreview', () => ({
  usePendingQuizPreview: vi.fn(),
}));

type Args = Parameters<typeof useQuizPendingOpens>[0];

const meta = {
  id: 'q1',
  title: 'Cells',
  driveFileId: 'f1',
  sync: { groupId: 'g1', lastSyncedVersion: 1 },
} as QuizMetadata;
const quiz = { id: 'q1', title: 'Cells', questions: [] } as unknown as QuizData;
const run = (id: string) =>
  ({
    id,
    quizId: 'q1',
    quizTitle: 'Cells',
    code: `code-${id}`,
    status: 'active',
  }) as QuizAssignment;
const config = { view: 'manager', managerTab: 'library' } as QuizConfig;
const reveal = (target: string, widgetId: string | null = 'w1') =>
  ({ widgetId, syncGroupId: 'g1', target }) as Args['pendingQuizReveal'];

describe('useQuizPendingOpens', () => {
  const spies = {
    clearPendingAssignmentSetup: vi.fn(),
    clearPendingAssignmentEdit: vi.fn(),
    clearPendingQuizReveal: vi.fn(),
    setEditingAssignment: vi.fn(),
    setEditingQuiz: vi.fn(),
    setEditingMeta: vi.fn(),
    updateWidget: vi.fn(),
    loadQuiz: vi.fn(),
    loadAnswerKeyQuiz: vi.fn(),
    withSampleBankDraw: vi.fn(),
    setLoadedQuizFileId: vi.fn(),
    setLoadedQuizData: vi.fn(),
    isDistrictCopy: vi.fn(),
    setView: vi.fn(),
  };
  const claudeReview = { markReviewed: vi.fn() };
  const quizzes = [meta];
  const base = {
    ...spies,
    claudeReview: claudeReview as unknown as Args['claudeReview'],
    widget: { id: 'w1' } as WidgetData,
    config,
    isReview: false,
    quizzes,
    quizzesLoading: false,
    assignments: [] as QuizAssignment[],
    kindAssignments: [] as QuizAssignment[],
    assignmentsLoading: false,
    pendingAssignmentEditId: null,
    pendingQuizReveal: null,
  } satisfies Args;
  const render = (over: Partial<Args> = {}) =>
    renderHook((props: Args) => useQuizPendingOpens(props), {
      initialProps: { ...base, ...over },
    });

  beforeEach(() => {
    vi.resetAllMocks();
    spies.loadQuiz.mockResolvedValue(quiz);
    spies.loadAnswerKeyQuiz.mockResolvedValue(quiz);
    spies.withSampleBankDraw.mockImplementation((q: QuizData) =>
      Promise.resolve(q)
    );
    spies.isDistrictCopy.mockReturnValue(false);
  });

  it('opens settings for an assignment once the list has it', () => {
    const a = run('a1');
    const view = render({ pendingAssignmentEditId: 'a1' });
    expect(spies.setEditingAssignment).not.toHaveBeenCalled();
    view.rerender({
      ...base,
      pendingAssignmentEditId: 'a1',
      assignments: [a],
    });
    expect(spies.setEditingAssignment).toHaveBeenCalledWith(a);
    expect(spies.clearPendingAssignmentEdit).toHaveBeenCalledTimes(1);
  });

  it('drops waiting requests when the widget goes away', () => {
    render().unmount();
    expect(spies.clearPendingAssignmentSetup).toHaveBeenCalledTimes(1);
    expect(spies.clearPendingAssignmentEdit).toHaveBeenCalledTimes(1);
  });

  it('opens the one live run in the monitor with the config from the request', async () => {
    let release: (data: QuizData) => void = () => undefined;
    spies.loadAnswerKeyQuiz.mockReturnValue(
      new Promise<QuizData>((resolve) => (release = resolve))
    );
    const live = [run('a1')];
    const view = render({
      kindAssignments: live,
      pendingQuizReveal: reveal('monitor'),
    });
    expect(spies.updateWidget).not.toHaveBeenCalled();
    view.rerender({
      ...base,
      kindAssignments: live,
      config: { ...config, managerTab: 'archive' },
    });
    await act(async () => {
      release(quiz);
      await Promise.resolve();
    });
    expect(spies.updateWidget).toHaveBeenCalledTimes(1);
    expect(spies.updateWidget).toHaveBeenCalledWith(
      'w1',
      {
        config: expect.objectContaining({
          view: 'monitor',
          managerTab: 'library',
          activeAssignmentId: 'a1',
          activeLiveSessionCode: 'code-a1',
          plcMode: false,
        }) as QuizConfig,
      },
      { pickItem: true }
    );
  });

  it('lands on the active list when two runs are live', () => {
    render({
      kindAssignments: [run('a1'), run('a2')],
      pendingQuizReveal: reveal('monitor'),
    });
    expect(spies.loadAnswerKeyQuiz).not.toHaveBeenCalled();
    expect(spies.updateWidget).toHaveBeenCalledWith('w1', {
      config: { ...config, view: 'manager', managerTab: 'active' },
    });
  });

  it('waits for the lists, and leaves a request meant for another widget', () => {
    render({ quizzesLoading: true, pendingQuizReveal: reveal('monitor') });
    render({ pendingQuizReveal: reveal('monitor', 'other') });
    render({ isReview: true, pendingQuizReveal: reveal('monitor', null) });
    expect(spies.clearPendingQuizReveal).not.toHaveBeenCalled();
    expect(spies.updateWidget).not.toHaveBeenCalled();
  });

  it('opens the editor for a teacher quiz and the preview for a district copy', async () => {
    const { result } = render();
    await act(() => result.current.openQuizEditor(meta));
    expect(spies.setEditingQuiz).toHaveBeenCalledWith(quiz);
    expect(spies.setEditingMeta).toHaveBeenCalledWith(meta);
    expect(claudeReview.markReviewed).toHaveBeenCalledWith(meta);

    spies.setEditingQuiz.mockClear();
    spies.isDistrictCopy.mockReturnValue(true);
    await act(() => result.current.openQuizEditor(meta));
    expect(spies.setEditingQuiz).not.toHaveBeenCalled();
    expect(spies.setLoadedQuizData).toHaveBeenCalledWith(quiz);
    expect(spies.setView).toHaveBeenCalledWith('preview');
  });
});
