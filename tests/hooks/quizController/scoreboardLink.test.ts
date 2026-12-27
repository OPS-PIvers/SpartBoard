import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuizScoreboardLink } from '@/components/widgets/QuizWidget/controller/useQuizScoreboardLink';
import type { QuizConfig, QuizSession, WidgetData } from '@/types';

vi.mock('@/hooks/useConnectionsEnabled', () => ({
  useConnectionsEnabled: () => false,
}));
vi.mock('@/hooks/useConnectionWidgetTitle', () => ({
  useConnectionWidgetTitle: () => () => 'Scoreboard',
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({ byStudentUid: new Map() }),
}));
vi.mock('@/components/widgets/QuizWidget/useLiveScoreboardSync', () => ({
  useLiveScoreboardSync: vi.fn(),
}));

type Args = Parameters<typeof useQuizScoreboardLink>[0];

const board = (liveQuizWidgetId?: string) =>
  ({
    widgets: [
      { id: 'sb', type: 'scoreboard', config: { teams: [], liveQuizWidgetId } },
    ],
  }) as unknown as Args['activeDashboard'];
const config = {
  view: 'monitor',
  liveScoreboardEnabled: true,
  liveScoreboardWidgetId: 'sb',
} as QuizConfig;
const session = (status: QuizSession['status']) =>
  ({ id: 's1', status }) as QuizSession;

describe('useQuizScoreboardLink', () => {
  const updateWidget = vi.fn();
  const base = {
    widget: { id: 'w1' } as WidgetData,
    config,
    isReview: true,
    quizDropsScoreboard: false,
    orgId: null,
    activeDashboard: board('w1'),
    rosters: [],
    assignments: [],
    liveSession: session('active'),
    liveSessionLoading: false,
    responses: [],
    liveQuizData: null,
    updateWidget,
    addWidget: vi.fn(),
  } satisfies Args;
  const render = (over: Partial<Args> = {}) =>
    renderHook((props: Args) => useQuizScoreboardLink(props), {
      initialProps: { ...base, ...over },
    });

  beforeEach(() => vi.clearAllMocks());

  it('keeps the scoreboard while a review runs', () => {
    render();
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('lets go on pause but keeps the setting on for the resume', () => {
    render({ liveSession: session('paused') });
    expect(updateWidget.mock.calls).toEqual([
      [
        'sb',
        { config: { teams: [], liveQuizWidgetId: undefined } },
        { skipHistory: false },
      ],
    ]);
  });

  it('lets go at the end and switches the setting off', () => {
    render({ liveSession: session('ended') });
    expect(updateWidget).toHaveBeenCalledTimes(2);
    expect(updateWidget).toHaveBeenLastCalledWith('w1', {
      config: { ...config, liveScoreboardEnabled: false },
    });
  });

  it('frees a scoreboard an ordinary quiz still holds, outside undo', () => {
    render({
      isReview: false,
      quizDropsScoreboard: true,
      config: { ...config, liveScoreboardEnabled: false },
      liveSession: null,
    });
    expect(updateWidget.mock.calls).toEqual([
      [
        'sb',
        { config: { teams: [], liveQuizWidgetId: undefined } },
        { skipHistory: true },
      ],
    ]);
  });

  it('switches the setting off on top of the config from the same render', () => {
    const view = render();
    const newer = { ...config, managerTab: 'archive' } as QuizConfig;
    view.rerender({ ...base, config: newer, liveSession: session('ended') });
    expect(updateWidget).toHaveBeenLastCalledWith('w1', {
      config: { ...newer, liveScoreboardEnabled: false },
    });
  });

  it('lets go of the scoreboard as it is in the same render', () => {
    const view = render();
    const teams = [{ id: 't1', name: 'Red', score: 3 }];
    const newerBoard = {
      widgets: [
        {
          id: 'sb',
          type: 'scoreboard',
          config: { teams, liveQuizWidgetId: 'w1' },
        },
      ],
    } as unknown as Args['activeDashboard'];
    view.rerender({
      ...base,
      activeDashboard: newerBoard,
      liveSession: session('paused'),
    });
    expect(updateWidget.mock.calls).toEqual([
      [
        'sb',
        { config: { teams, liveQuizWidgetId: undefined } },
        { skipHistory: false },
      ],
    ]);
  });

  it('merges a config change into the newest config', () => {
    const view = render();
    const newer = { ...config, managerTab: 'archive' } as QuizConfig;
    view.rerender({ ...base, config: newer });
    view.result.current.handleUpdateQuizConfig({ view: 'manager' });
    expect(updateWidget).toHaveBeenCalledWith('w1', {
      config: { ...newer, view: 'manager' },
    });
  });
});
