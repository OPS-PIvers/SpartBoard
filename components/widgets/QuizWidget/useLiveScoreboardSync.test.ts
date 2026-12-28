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

  const roster = (
    name: string,
    students: [string, string, string][],
    over: Partial<Args['rosters'][number]> = {}
  ) =>
    ({
      id: name,
      name,
      students: students.map(([firstName, lastName, pin]) => ({
        id: `${name}-${pin}`,
        firstName,
        lastName,
        pin,
      })),
      ...over,
    }) as unknown as Args['rosters'][number];

  const period1 = roster('P1', [
    ['Ada', 'Byron', '11'],
    ['Grace', 'Hopper', '22'],
  ]);

  const named = {
    liveScoreboardScoring: 'completion',
    liveScoreboardMode: 'name',
    periodNames: ['P1'],
  } as QuizConfig;

  const syncedBoard = (over: Partial<Args> = {}) => {
    const run = setup({
      config: named,
      rosters: [period1],
      responses: [response('u1', '11', 2), response('u2', '22', 1)],
      widgets: [board('sb-1')],
      ...over,
    });
    vi.advanceTimersByTime(500);
    const written = teamsFrom(run.updateWidget) ?? [];
    const adjusted = written.map((team) => ({
      ...team,
      score: team.score + 5,
    }));
    const base = {
      ...run.base,
      widgets: [board('sb-1', { teams: adjusted, liveQuizWidgetId: 'quiz-1' })],
    };
    run.hook.rerender(base);
    run.updateWidget.mockClear();
    const change = (next: Partial<Args>) => {
      run.hook.rerender({ ...base, ...next });
      vi.advanceTimersByTime(2000);
    };
    return { ...run, adjusted, change };
  };

  const nameAndScore = (teams: ScoreboardConfig['teams'] | undefined) =>
    teams?.map((team) => [team.name, team.score]);

  it('renames the teams and keeps manual points when switching to names', () => {
    const { change, adjusted, updateWidget } = syncedBoard({
      config: { ...named, liveScoreboardMode: 'pin' },
    });
    change({ config: named });
    expect(updateWidget).toHaveBeenCalledTimes(1);
    expect(teamsFrom(updateWidget)).toEqual([
      { ...adjusted[0], name: 'Ada Byron' },
      { ...adjusted[1], name: 'Grace Hopper' },
    ]);
  });

  it('keeps manual points when switching to PINs', () => {
    const { change, adjusted, updateWidget } = syncedBoard();
    change({ config: { ...named, liveScoreboardMode: 'pin' } });
    expect(nameAndScore(teamsFrom(updateWidget))).toEqual([
      ['PIN 11', adjusted[0].score],
      ['PIN 22', adjusted[1].score],
    ]);
  });

  it('keeps manual points when a name is fixed in the roster', () => {
    const { change, adjusted, updateWidget } = syncedBoard();
    change({
      rosters: [
        roster('P1', [
          ['Ada', 'Lovelace', '11'],
          ['Grace', 'Hopper', '22'],
        ]),
      ],
    });
    expect(nameAndScore(teamsFrom(updateWidget))).toEqual([
      ['Ada Lovelace', adjusted[0].score],
      ['Grace Hopper', adjusted[1].score],
    ]);
  });

  it('writes nothing for a roster edit that changes no shown name', () => {
    const { change, updateWidget } = syncedBoard();
    change({
      rosters: [
        roster('P1', [
          ['Ada', 'Byron', '11'],
          ['Grace', 'Hopper', '22'],
          ['Alan', 'Turing', '33'],
        ]),
      ],
    });
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it.each([
    ['a load error', roster('P1', [], { loadError: 'Drive is offline' })],
    ['no students', roster('P1', [])],
  ])('keeps the names when the roster comes back with %s', (_, broken) => {
    const { change, updateWidget } = syncedBoard();
    change({ rosters: [broken] });
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('keeps the names on a connected board with no label choice saved', () => {
    const { change, updateWidget } = syncedBoard({
      config: { ...named, liveScoreboardMode: undefined },
      connectedScoreboardId: 'sb-1',
    });
    change({ rosters: [roster('P1', [], { loadError: 'Drive is offline' })] });
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('keeps the names when an answer arrives while the roster is missing', () => {
    const { change, updateWidget } = syncedBoard();
    change({
      rosters: [roster('P1', [])],
      responses: [
        {
          ...response('u1', '11', 3),
          answers: [{ questionId: 'q1', answer: '4', answeredAt: 2 }],
        },
        response('u2', '22', 1),
      ],
    });
    expect(teamsFrom(updateWidget)?.map((team) => team.name)).toEqual([
      'Ada Byron',
      'Grace Hopper',
    ]);
  });

  const inPeriod = (uid: string, classPeriod: string, points: number) => ({
    ...response(uid, '11', points),
    classPeriod,
  });
  const twoPeriods = { ...named, periodNames: ['P1', 'P2'] };
  const bothRosters = [
    roster('P1', [['Ada', 'Byron', '11']]),
    roster('P2', [['Alan', 'Turing', '11']]),
  ];
  const sharedPin = [inPeriod('u1', 'P1', 1), inPeriod('u2', 'P2', 2)];

  it('keeps each score with its own name when two periods share a PIN', () => {
    const { change, adjusted, updateWidget } = syncedBoard({
      config: twoPeriods,
      rosters: bothRosters,
      responses: sharedPin,
    });
    change({
      rosters: [roster('P1', [['Ada', 'King', '11']]), bothRosters[1]],
    });
    expect(nameAndScore(teamsFrom(updateWidget))).toEqual([
      ['Alan Turing', adjusted[0].score],
      ['Ada King', adjusted[1].score],
    ]);
  });

  it('shows PINs on two teams that share a PIN', () => {
    const { change, adjusted, updateWidget } = syncedBoard({
      config: twoPeriods,
      rosters: bothRosters,
      responses: sharedPin,
    });
    change({ config: { ...twoPeriods, liveScoreboardMode: 'pin' } });
    expect(nameAndScore(teamsFrom(updateWidget))).toEqual([
      ['PIN 11', adjusted[0].score],
      ['PIN 11', adjusted[1].score],
    ]);
  });

  it('leaves two PIN teams alone when it cannot tell which name is whose', () => {
    const { change, updateWidget } = syncedBoard({
      config: { ...twoPeriods, liveScoreboardMode: 'pin' },
      rosters: bothRosters,
      responses: sharedPin,
    });
    change({ config: twoPeriods });
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('never gives a PIN the name from another period', () => {
    const { change, updateWidget } = syncedBoard({
      config: twoPeriods,
      rosters: [bothRosters[0]],
      responses: [sharedPin[0]],
    });
    change({ responses: sharedPin });
    expect(teamsFrom(updateWidget)?.map((t) => t.name)).toEqual([
      'PIN 11',
      'Ada Byron',
    ]);
  });

  it('forgets the names it wrote when the live session changes', () => {
    const { change, updateWidget } = syncedBoard({
      config: twoPeriods,
      rosters: [bothRosters[0]],
      responses: [inPeriod('u1', 'P1', 1)],
    });
    change({
      liveSession: {
        id: 's2',
        status: 'active',
        sessionMode: 'game',
      } as unknown as Args['liveSession'],
      responses: [inPeriod('u1', 'P2', 3)],
    });
    expect(teamsFrom(updateWidget)?.map((t) => t.name)).toEqual(['PIN 11']);
  });

  it('rescores the teams when the teacher changes the scoring', () => {
    const question = (id: string) => ({
      id,
      type: 'MC',
      text: id,
      correctAnswer: '4',
      incorrectAnswers: ['3'],
      timeLimit: 0,
    });
    const { hook, base, updateWidget } = setup({
      config: { liveScoreboardScoring: 'per-question' } as QuizConfig,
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
          answers: [{ questionId: 'q1', answer: '4', answeredAt: 1 }],
        } as unknown as Args['responses'][number],
      ],
    });
    vi.advanceTimersByTime(500);
    expect(teamsFrom(updateWidget)?.[0].score).toBe(100);

    updateWidget.mockClear();
    hook.rerender({
      ...base,
      config: { liveScoreboardScoring: 'completion' } as QuizConfig,
    });
    vi.advanceTimersByTime(500);
    expect(teamsFrom(updateWidget)?.[0].score).toBe(50);
  });
});
