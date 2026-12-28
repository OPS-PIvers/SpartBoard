import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { QuizConfig, ScoreboardConfig, WidgetData } from '@/types';
import { useLiveScoreboardSync } from './useLiveScoreboardSync';

type Args = Parameters<typeof useLiveScoreboardSync>[0];

const response = (uid: string, pin: string, score: number) =>
  ({
    studentUid: uid,
    pin,
    status: 'completed',
    answers: [],
    game: { points: score },
  }) as unknown as Args['responses'][number];

const board = (id: string, config: Partial<ScoreboardConfig> = {}) =>
  ({
    id,
    type: 'scoreboard',
    config: { teams: [], ...config },
  }) as unknown as WidgetData;

const setup = (over: Partial<Args> = {}) => {
  const updateWidget = vi.fn();
  const addWidget = vi.fn();
  const base: Args = {
    enabled: true,
    widgetId: 'quiz-1',
    config: { liveScoreboardScoring: 'completion' } as QuizConfig,
    widgets: [],
    responses: [response('u1', '11', 100)],
    liveQuizData: {
      questions: [],
      title: 'Q',
    } as unknown as Args['liveQuizData'],
    liveSession: {
      id: 's1',
      status: 'active',
      sessionMode: 'game',
    } as unknown as Args['liveSession'],
    rosters: [],
    connectedScoreboardId: undefined,
    connectionsOn: false,
    takenScoreboardIds: new Set(),
    byStudentUid: new Map(),
    fibGrading: { questions: undefined },
    updateWidget,
    addWidget,
  };
  const hook = renderHook((p: Args) => useLiveScoreboardSync(p), {
    initialProps: { ...base, ...over },
  });
  return { hook, base: { ...base, ...over }, updateWidget, addWidget };
};

describe('useLiveScoreboardSync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does nothing while sync is off', () => {
    const { addWidget, updateWidget } = setup({ enabled: false });
    vi.advanceTimersByTime(5000);
    expect(addWidget).not.toHaveBeenCalled();
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('creates a Scoreboard 500ms after the first run when none exists', () => {
    const { addWidget } = setup();
    vi.advanceTimersByTime(499);
    expect(addWidget).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(addWidget).toHaveBeenCalledTimes(1);
    const [type, overrides] = addWidget.mock.calls[0] as [
      string,
      { config: ScoreboardConfig },
    ];
    expect(type).toBe('scoreboard');
    expect(overrides.config.liveQuizWidgetId).toBe('quiz-1');
    expect(overrides.config.teams).toHaveLength(1);
  });

  it('updates the existing Scoreboard and remembers it on the quiz config', () => {
    const { updateWidget, addWidget } = setup({
      widgets: [board('sb-1', { history: [] })],
    });
    vi.advanceTimersByTime(500);
    expect(addWidget).not.toHaveBeenCalled();
    const [id, patch] = updateWidget.mock.calls[0] as [
      string,
      { config: ScoreboardConfig },
    ];
    expect(id).toBe('sb-1');
    expect(patch.config.liveQuizWidgetId).toBe('quiz-1');
    expect(patch.config.teams).toHaveLength(1);
    const [quizId, quizPatch] = updateWidget.mock.calls[1] as [
      string,
      { config: QuizConfig },
    ];
    expect(quizId).toBe('quiz-1');
    expect(quizPatch.config.liveScoreboardWidgetId).toBe('sb-1');
  });

  it('waits 2000ms to sync a later change and skips an unchanged re-render', () => {
    const { hook, base, updateWidget } = setup({
      widgets: [board('sb-1')],
    });
    vi.advanceTimersByTime(500);
    updateWidget.mockClear();

    hook.rerender({ ...base, responses: [...base.responses] });
    vi.advanceTimersByTime(5000);
    expect(updateWidget).not.toHaveBeenCalled();

    hook.rerender({
      ...base,
      responses: [response('u1', '11', 100), response('u2', '22', 50)],
    });
    vi.advanceTimersByTime(1999);
    expect(updateWidget).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    const patch = updateWidget.mock.calls[0][1] as { config: ScoreboardConfig };
    expect(patch.config.teams).toHaveLength(2);
  });

  it('syncs to a newly connected Scoreboard at once', () => {
    const { hook, base, updateWidget } = setup({
      widgets: [board('sb-1'), board('sb-2')],
    });
    vi.advanceTimersByTime(500);
    updateWidget.mockClear();

    hook.rerender({ ...base, connectedScoreboardId: 'sb-2' });
    vi.advanceTimersByTime(499);
    expect(updateWidget).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(updateWidget.mock.calls[0][0]).toBe('sb-2');
  });

  it('scores a non-game session as running accuracy', () => {
    const question = (id: string) => ({
      id,
      type: 'MC',
      text: id,
      correctAnswer: '4',
      incorrectAnswers: ['3'],
      timeLimit: 0,
    });
    const answered = (questionId: string, answer: string) => ({
      questionId,
      answer,
      answeredAt: 1,
    });
    const { updateWidget } = setup({
      config: {} as QuizConfig,
      widgets: [board('sb-1')],
      liveSession: {
        id: 's1',
        status: 'active',
      } as unknown as Args['liveSession'],
      liveQuizData: {
        questions: [question('q1'), question('q2')],
      } as unknown as Args['liveQuizData'],
      responses: [
        {
          studentUid: 'u1',
          pin: '11',
          status: 'in-progress',
          answers: [answered('q1', '4'), answered('q2', '3')],
        } as unknown as Args['responses'][number],
      ],
    });
    vi.advanceTimersByTime(500);
    const patch = updateWidget.mock.calls[0][1] as { config: ScoreboardConfig };
    expect(patch.config.teams).toHaveLength(1);
    expect(patch.config.teams?.[0].score).toBe(50);
  });

  it('clears the LIVE badge on a Scoreboard this quiz left', () => {
    const { updateWidget } = setup({
      connectionsOn: true,
      connectedScoreboardId: 'sb-2',
      widgets: [board('sb-1', { liveQuizWidgetId: 'quiz-1' }), board('sb-2')],
    });
    vi.advanceTimersByTime(500);
    const oldBoard = updateWidget.mock.calls.find((c) => c[0] === 'sb-1');
    expect(oldBoard).toBeDefined();
    expect(
      (oldBoard?.[1] as { config: ScoreboardConfig }).config.liveQuizWidgetId
    ).toBeUndefined();
    const newBoard = updateWidget.mock.calls.find((c) => c[0] === 'sb-2');
    expect(
      (newBoard?.[1] as { config: ScoreboardConfig }).config.liveQuizWidgetId
    ).toBe('quiz-1');
  });

  it('cancels a pending sync on unmount', () => {
    const { hook, addWidget } = setup();
    hook.unmount();
    vi.advanceTimersByTime(5000);
    expect(addWidget).not.toHaveBeenCalled();
  });
});

describe('useLiveScoreboardSync settings changes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const teamsFrom = (updateWidget: ReturnType<typeof vi.fn>) =>
    (
      updateWidget.mock.calls.find((c) => c[0] === 'sb-1')?.[1] as
        { config: ScoreboardConfig } | undefined
    )?.config.teams;

  const roster = {
    id: 'r1',
    name: 'P1',
    students: [{ id: 'st1', firstName: 'Ada', lastName: 'Byron', pin: '11' }],
  } as unknown as Args['rosters'][number];

  it('relabels the teams when the teacher switches from PINs to names', () => {
    const config = {
      liveScoreboardScoring: 'completion',
      liveScoreboardMode: 'pin',
      periodNames: ['P1'],
    } as QuizConfig;
    const { hook, base, updateWidget } = setup({
      config,
      rosters: [roster],
      widgets: [board('sb-1')],
    });
    vi.advanceTimersByTime(500);
    expect(teamsFrom(updateWidget)?.[0].name).toBe('PIN 11');
    updateWidget.mockClear();

    hook.rerender({
      ...base,
      config: { ...config, liveScoreboardMode: 'name' },
    });
    vi.advanceTimersByTime(500);
    expect(teamsFrom(updateWidget)?.[0].name).toBe('Ada Byron');
  });

  it('rescores the teams when the teacher changes the scoring', () => {
    const { hook, base, updateWidget } = setup({
      widgets: [board('sb-1')],
    });
    vi.advanceTimersByTime(500);
    updateWidget.mockClear();

    hook.rerender({
      ...base,
      config: { liveScoreboardScoring: 'per-question' } as QuizConfig,
    });
    vi.advanceTimersByTime(500);
    expect(teamsFrom(updateWidget)).toHaveLength(1);
  });
});
