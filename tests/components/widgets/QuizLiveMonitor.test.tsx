import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  act,
  within,
  waitFor,
} from '@testing-library/react';
import { getDocsFromServer } from 'firebase/firestore';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import type {
  ClassRoster,
  QuizConfig,
  QuizData,
  QuizResponse,
  QuizSession,
} from '@/types';

const addToast = vi.fn();
const setAbsentStudents = vi.fn().mockResolvedValue(undefined);
const showConfirm = vi.fn().mockResolvedValue(false);

const deleteCall = vi.hoisted(() =>
  vi.fn<(name: string, data: unknown) => Promise<unknown>>()
);
vi.mock('firebase/functions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  httpsCallable: (_functions: unknown, name: string) => (data: unknown) =>
    deleteCall(name, data),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ orgId: 'test-org' }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast, setAbsentStudents }),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showConfirm,
    showAlert: vi.fn().mockResolvedValue(undefined),
    showPrompt: vi.fn().mockResolvedValue(null),
  }),
}));

vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    byStudentUid: new Map(),
    byAssignmentPseudonym: new Map(),
    targetRefKeyByStudentUid: new Map(),
    loading: false,
    error: null,
  }),
  formatStudentName: () => '',
}));

vi.mock('@/hooks/useLtiSessionNames', () => ({
  useLtiSessionNames: () => new Map(),
}));

vi.mock('@/utils/quizAudio', () => ({
  playPodiumFanfare: vi.fn(),
  playQuizCompleteCelebration: vi.fn(),
}));

const leaderboardBatch = vi.hoisted(() => {
  const batch = {
    update: vi.fn((..._args: unknown[]) => batch),
    set: vi.fn((..._args: unknown[]) => batch),
    delete: vi.fn(() => batch),
    commit: vi.fn(() => Promise.resolve()),
  };
  return batch;
});
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((..._args: unknown[]) => ({ __doc: _args.slice(1) })),
  collection: vi.fn(),
  getDocsFromServer: vi.fn(),
  updateDoc: vi.fn().mockResolvedValue(undefined),
  deleteField: vi.fn(() => '__DELETE__'),
  writeBatch: vi.fn(() => leaderboardBatch),
  FieldPath: class {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  },
}));

import { MonitorShell as QuizLiveMonitor } from '@/components/widgets/QuizWidget/components/monitor/MonitorShell';
import { timeFields } from '@/components/widgets/QuizWidget/components/monitor/studentTimeFormat';
import { QuestionDetail } from '@/components/widgets/QuizWidget/components/monitor/QuestionResults';

function fakeTimestamp(ms: number): import('firebase/firestore').Timestamp {
  return {
    toMillis: () => ms,
  } as import('firebase/firestore').Timestamp;
}

function makeQuizData(): QuizData {
  return {
    id: 'quiz-1',
    title: 'Sample Quiz',
    questions: [
      {
        id: 'q1',
        type: 'MC',
        text: 'Q1?',
        correctAnswer: 'a',
        incorrectAnswers: ['b', 'c', 'd'],
        timeLimit: 30,
        points: 1,
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };
}

function makeSession(overrides: Partial<QuizSession> = {}): QuizSession {
  return {
    id: 'sess-1',
    assignmentId: 'a-1',
    quizId: 'quiz-1',
    quizTitle: 'Sample Quiz',
    teacherUid: 'teacher-1',
    status: 'active',
    sessionMode: 'teacher',
    currentQuestionIndex: 0,
    startedAt: 1,
    endedAt: null,
    code: 'ABC123',
    totalQuestions: 1,
    publicQuestions: [],
    periodNames: ['Period 1'],
    questionPhase: 'answering',
    tabWarningsEnabled: true,
    ...overrides,
  } as unknown as QuizSession;
}

function makeResponse(
  overrides: Partial<QuizResponse> & { pin: string; classPeriod: string }
): QuizResponse {
  return {
    studentUid: `uid-${overrides.pin}`,
    _responseKey: `pin-${overrides.classPeriod}-${overrides.pin}`,
    joinedAt: 1,
    status: 'completed',
    answers: [{ questionId: 'q1', answer: 'a', answeredAt: 100 }],
    score: null,
    submittedAt: 200,
    tabSwitchWarnings: 0,
    ...overrides,
  } as unknown as QuizResponse;
}

function makeConfig(overrides: Partial<QuizConfig> = {}): QuizConfig {
  return {
    view: 'monitor',
    selectedQuizId: 'quiz-1',
    selectedQuizTitle: 'Sample Quiz',
    activeAssignmentId: 'a-1',
    activeLiveSessionCode: 'ABC123',
    resultsSessionId: null,
    periodNames: ['Period 1'],
    ...overrides,
  } as unknown as QuizConfig;
}

function makeRoster(name: string): ClassRoster {
  return {
    id: `roster-${name}`,
    name,
    driveFileId: null,
    studentCount: 0,
    createdAt: 1,
    students: [],
  };
}

const noopAsync = () => Promise.resolve();

interface RenderOpts {
  overridesByStudentUid?: Record<string, { closeAt?: number }> | null;
  session?: Partial<QuizSession>;
  config?: Partial<QuizConfig>;
  responses?: QuizResponse[];
  rosters?: ClassRoster[];
  onUpdateConfig?: (updates: Partial<QuizConfig>) => void;
  onEnd?: () => Promise<void>;
  onClearHand?: (key: string) => Promise<void>;
  assessmentOnly?: boolean;
  hideLiveScoreboard?: boolean;
  features?: string[];
  userUid?: string;
  onReleasePaperRow?: (key: string) => Promise<void>;
  onUnlockStudent?: (key: string) => Promise<void>;
}

function renderMonitor(opts: RenderOpts = {}) {
  const session = makeSession(opts.session);
  const config = makeConfig({
    periodNames: session.periodNames,
    ...opts.config,
  });
  const rosters: ClassRoster[] =
    opts.rosters ?? (session.periodNames ?? []).map(makeRoster);
  return render(
    <QuizLiveMonitor
      session={session}
      responses={opts.responses ?? []}
      quizData={makeQuizData()}
      onAdvance={noopAsync}
      onEnd={opts.onEnd ?? noopAsync}
      config={config}
      rosters={rosters}
      onUpdateConfig={opts.onUpdateConfig ?? vi.fn()}
      onClearHand={opts.onClearHand}
      assessmentOnly={opts.assessmentOnly}
      hideLiveScoreboard={opts.hideLiveScoreboard}
      rosterTargets={{}}
      onReleasePaperRow={opts.onReleasePaperRow}
      overridesByStudentUid={opts.overridesByStudentUid}
      onUnlockStudent={opts.onUnlockStudent}
    />,
    opts.features || opts.userUid
      ? {
          wrapper: ({ children }) => (
            <AuthContext.Provider
              value={
                {
                  canAccessFeature: (id: string) =>
                    opts.features?.includes(id) ?? false,
                  user: opts.userUid ? { uid: opts.userUid } : null,
                  globalPermissions: [],
                  selectedBuildings: [],
                } as unknown as AuthContextType
              }
            >
              {children}
            </AuthContext.Provider>
          ),
        }
      : undefined
  );
}

const openBucket = (label: RegExp) =>
  fireEvent.click(screen.getByRole('button', { name: label }));

describe('QuizLiveMonitor roster rows', () => {
  it('lists roster students who have not joined under Not started', () => {
    const roster: ClassRoster = {
      ...makeRoster('Period 1'),
      students: [
        { id: 's1', firstName: 'Ana', lastName: 'Lee', pin: '1111' },
        { id: 's2', firstName: 'Ben', lastName: 'Ray', pin: '2222' },
        { id: 's3', firstName: 'Cy', lastName: 'Oh', pin: '3333' },
        { id: 's4', firstName: 'Dee', lastName: 'Fox', pin: '4444' },
      ],
    };
    renderMonitor({
      session: { rosterIds: [roster.id] },
      rosters: [roster],
      responses: [
        makeResponse({
          pin: '1111',
          classPeriod: 'Period 1',
          status: 'joined',
          answers: [],
        }),
        makeResponse({
          pin: '2222',
          classPeriod: 'Period 1',
          status: 'in-progress',
          answers: [],
        }),
      ],
    });
    const notStarted = screen.getByRole('button', { name: /Not started/ });
    expect(notStarted).toHaveTextContent('3');
    openBucket(/Not started/);
    expect(screen.getByText('Ana Lee')).toBeInTheDocument();
    expect(screen.getByText('Joined')).toBeInTheDocument();
    expect(screen.getAllByText('Not joined')).toHaveLength(2);
    expect(screen.getByText('Cy Oh')).toBeInTheDocument();
    expect(screen.getByText('Dee Fox')).toBeInTheDocument();
    expect(screen.queryByText('Ben Ray')).not.toBeInTheDocument();
  });

  it('counts absent students apart and marks a student absent from the row menu', () => {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const roster: ClassRoster = {
      ...makeRoster('Period 1'),
      absent: { date, studentIds: ['s2'] },
      students: [
        { id: 's1', firstName: 'Ana', lastName: 'Lee', pin: '1111' },
        { id: 's2', firstName: 'Ben', lastName: 'Ray', pin: '2222' },
      ],
    };
    renderMonitor({
      session: { rosterIds: [roster.id] },
      rosters: [roster],
    });
    expect(screen.getByText('1 absent')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Not started/ })
    ).toHaveTextContent('1');
    openBucket(/Not started/);
    expect(
      screen.getByRole('button', { name: /^Absent: /, pressed: true })
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(
      screen.getByRole('button', { name: /^Absent: /, pressed: false })
    );
    expect(setAbsentStudents).toHaveBeenCalledWith(roster.id, ['s2', 's1']);
  });

  it('adds no roster rows when the session names no rosters', () => {
    renderMonitor({
      rosters: [
        {
          ...makeRoster('Period 1'),
          students: [
            { id: 's1', firstName: 'Ana', lastName: 'Lee', pin: '1111' },
          ],
        },
      ],
    });
    expect(screen.queryByText('Not joined')).not.toBeInTheDocument();
  });
});

describe('QuizLiveMonitor delete attempt', () => {
  const KEY = 'pin-Period 1-1111';
  const student = (overrides: Partial<QuizResponse> = {}) =>
    makeResponse({
      pin: '1111',
      classPeriod: 'Period 1',
      completedAttempts: 3,
      ...overrides,
    });
  const openMenu = (response: QuizResponse) => {
    renderMonitor({
      responses: [response],
      session: { attemptLimit: 4 },
      userUid: 'teacher-1',
    });
    openBucket(/Done/);
    fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
  };
  const pick = (label: string) => {
    fireEvent.click(screen.getByText('Delete attempt'));
    fireEvent.click(screen.getByText(label));
  };

  const saveCopies = (copies: Record<number, number>) =>
    vi.mocked(getDocsFromServer).mockResolvedValue({
      docs: Object.entries(copies).map(([n, submittedAt]) => ({
        id: n,
        data: () => ({ n: Number(n), submittedAt }),
      })),
    } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    saveCopies({ 1: 77, 2: 88, 3: 200 });
    showConfirm.mockResolvedValue(true);
    deleteCall.mockResolvedValue({ data: { current: 1 } });
  });
  afterEach(() => {
    showConfirm.mockResolvedValue(false);
  });

  it('leaves out a deleted attempt and names the one that comes back', async () => {
    saveCopies({ 1: 77, 3: 200 });
    openMenu(student({ deletedAttempts: [2] }));
    fireEvent.click(screen.getByText('Delete attempt'));
    expect(screen.getByText('First attempt')).toBeInTheDocument();
    expect(screen.queryByText('Second attempt')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Third attempt'));
    await waitFor(() => expect(deleteCall).toHaveBeenCalled());
    expect(showConfirm.mock.calls[0][0]).toContain(
      'Their first attempt will come back as submitted.'
    );
    expect(deleteCall).toHaveBeenCalledWith('deleteQuizAttemptV1', {
      sessionId: 'sess-1',
      responseKey: KEY,
      attempt: 3,
      latest: 3,
      submittedAt: 200,
      backTo: 1,
    });
  });

  it('names the saved attempt that comes back when one in between has no copy', async () => {
    saveCopies({ 1: 77, 3: 200 });
    openMenu(student());
    pick('Third attempt');
    await waitFor(() => expect(deleteCall).toHaveBeenCalled());
    expect(showConfirm.mock.calls[0][0]).toContain(
      'Their first attempt will come back as submitted.'
    );
    expect(deleteCall.mock.calls[0][1]).toMatchObject({ backTo: 1 });
  });

  it('claims no comeback number when the newest submission shares the number being deleted', async () => {
    vi.mocked(getDocsFromServer).mockResolvedValue({
      docs: [1, 2, 3].map((n) => ({
        id: String(n),
        data: () => ({ n, submittedAt: n * 10, closed: true }),
      })),
    } as never);
    renderMonitor({
      responses: [
        student({
          status: 'in-progress',
          completedAttempts: 2,
          submittedAt: null,
        }),
      ],
      session: { attemptLimit: 4 },
      userUid: 'teacher-1',
    });
    openBucket(/In progress/);
    fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
    pick('Third attempt');
    await waitFor(() => expect(deleteCall).toHaveBeenCalled());
    expect(showConfirm.mock.calls[0][0]).toBe(
      "This will delete the student's third attempt."
    );
    expect(deleteCall.mock.calls[0][1]).toMatchObject({
      attempt: 3,
      latest: 3,
      submittedAt: null,
      backTo: 3,
    });
  });

  it('asks nothing when no earlier attempt could come back', async () => {
    saveCopies({ 3: 200 });
    openMenu(student());
    pick('Third attempt');
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'This attempt is no longer saved.',
        'error'
      )
    );
    expect(showConfirm).not.toHaveBeenCalled();
  });

  it('lists every attempt on a response without the list', () => {
    openMenu(student());
    fireEvent.click(screen.getByText('Delete attempt'));
    for (const label of ['First attempt', 'Second attempt', 'Third attempt'])
      expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('is not offered once one attempt is left', () => {
    renderMonitor({
      responses: [student({ deletedAttempts: [1, 2] })],
      userUid: 'teacher-1',
    });
    openBucket(/Done/);
    expect(screen.getByText('PIN 1111')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Actions for/ })
    ).not.toBeInTheDocument();
  });

  it('sends the submit time of the saved copy for an earlier attempt', async () => {
    openMenu(student());
    pick('First attempt');
    await waitFor(() => expect(deleteCall).toHaveBeenCalled());
    expect(deleteCall.mock.calls[0][1]).toMatchObject({
      attempt: 1,
      latest: 3,
      submittedAt: 77,
      backTo: null,
    });
  });

  it('asks nothing when the earlier attempt has no saved copy', async () => {
    saveCopies({ 2: 88, 3: 200 });
    openMenu(student());
    pick('First attempt');
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'This attempt is no longer saved.',
        'error'
      )
    );
    expect(showConfirm).not.toHaveBeenCalled();
    expect(deleteCall).not.toHaveBeenCalled();
  });
});

describe('QuizLiveMonitor (rebuilt)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    showConfirm.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders the default face: buckets with counts, every name with its status, no join code, no score pills', () => {
    renderMonitor({
      responses: [
        makeResponse({ pin: '1111', classPeriod: 'Period 1' }),
        makeResponse({
          pin: '2222',
          classPeriod: 'Period 1',
          status: 'in-progress',
        }),
        makeResponse({
          pin: '3333',
          classPeriod: 'Period 1',
          status: 'joined',
          answers: [],
        }),
      ],
    });
    const counts = screen.getByRole('group', { name: 'Student status' });
    expect(within(counts).getByText('Not started')).toBeInTheDocument();
    expect(within(counts).getByText('In progress')).toBeInTheDocument();
    expect(within(counts).getByText('Done')).toBeInTheDocument();
    const names = screen.getByLabelText('Students');
    expect(within(names).getByText(/PIN 1111/)).toBeInTheDocument();
    expect(within(names).getByText(/PIN 2222/)).toBeInTheDocument();
    expect(within(names).getByText(/PIN 3333/)).toBeInTheDocument();
    expect(within(names).getByText('Done')).toBeInTheDocument();
    expect(within(names).getByText('In progress')).toBeInTheDocument();
    expect(within(names).getByText('Not started')).toBeInTheDocument();
    expect(
      screen.queryAllByRole('button', { name: /Actions for/ })
    ).toHaveLength(0);
    expect(screen.queryByText('ABC123')).not.toBeInTheDocument();
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument();
  });

  it('expands the tapped bucket inline and collapses it on the second tap', () => {
    renderMonitor({
      responses: [makeResponse({ pin: '1111', classPeriod: 'Period 1' })],
    });
    openBucket(/Done/);
    expect(screen.queryByLabelText('Students')).not.toBeInTheDocument();
    expect(screen.getByText(/PIN 1111/)).toBeInTheDocument();
    openBucket(/Done/);
    expect(screen.getByLabelText('Students')).toBeInTheDocument();
  });

  it('counts hands and idle separately; board view (default) hides who they are', () => {
    const now = Date.now();
    renderMonitor({
      session: { handRaiseEnabled: true },
      responses: [
        makeResponse({
          pin: '1111',
          classPeriod: 'Period 1',
          status: 'in-progress',
          handRaisedAt: fakeTimestamp(now - 60_000),
        }),
        makeResponse({
          pin: '2222',
          classPeriod: 'Period 1',
          status: 'in-progress',
          lastWriteAt: fakeTimestamp(now - 300_000),
        }),
      ],
    });
    expect(screen.getByText('1 hand')).toBeInTheDocument();
    expect(screen.getByText('1 idle')).toBeInTheDocument();
    expect(screen.queryByText(/need help/)).not.toBeInTheDocument();
    openBucket(/In progress/);
    expect(screen.queryByText(/Raised hand/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Idle/)).not.toBeInTheDocument();
  });

  it('teacher view pins raised hands above the rest with a Clear action and badges idle rows', async () => {
    const onClearHand = vi.fn().mockResolvedValue(undefined);
    const now = Date.now();
    renderMonitor({
      onClearHand,
      session: { handRaiseEnabled: true },
      config: { monitorBoardView: false },
      responses: [
        makeResponse({
          pin: '1111',
          classPeriod: 'Period 1',
          status: 'in-progress',
          handRaisedAt: fakeTimestamp(now - 60_000),
        }),
        makeResponse({
          pin: '2222',
          classPeriod: 'Period 1',
          status: 'in-progress',
          lastWriteAt: fakeTimestamp(now - 300_000),
        }),
        makeResponse({
          pin: '3333',
          classPeriod: 'Period 1',
          status: 'in-progress',
        }),
      ],
    });
    openBucket(/In progress/);
    expect(screen.getByText(/Raised hand/)).toBeInTheDocument();
    expect(screen.getByLabelText('Idle 5 min')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /^Clear raised hand for / })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(onClearHand).toHaveBeenCalledWith('pin-Period 1-1111');
  });

  it('keeps scores hidden by default and persists the Scores toggle to widget config', () => {
    const onUpdateConfig = vi.fn();
    renderMonitor({
      onUpdateConfig,
      responses: [makeResponse({ pin: '1111', classPeriod: 'Period 1' })],
    });
    openBucket(/Done/);
    expect(screen.queryByText('100%')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Scores' }));
    expect(onUpdateConfig).toHaveBeenCalledWith({ monitorShowScores: true });
  });

  it('shows score pills and proficiency tints when the persisted toggles are on', () => {
    renderMonitor({
      config: { monitorShowScores: true, monitorShowProficiency: true },
      responses: [makeResponse({ pin: '1111', classPeriod: 'Period 1' })],
    });
    openBucket(/Done/);
    expect(screen.getByText('1/1 · 100%')).toBeInTheDocument();
  });

  it('persists sort and filter choices and applies the score filter to the visible list', () => {
    const onUpdateConfig = vi.fn();
    renderMonitor({
      onUpdateConfig,
      config: { monitorFilterBy: 'low' },
      responses: [
        makeResponse({ pin: '1111', classPeriod: 'Period 1' }),
        makeResponse({
          pin: '2222',
          classPeriod: 'Period 1',
          answers: [{ questionId: 'q1', answer: 'b', answeredAt: 100 }],
        }),
      ],
    });
    openBucket(/Done/);
    expect(screen.queryByText(/PIN 1111/)).not.toBeInTheDocument();
    expect(screen.getByText(/PIN 2222/)).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: /Sort students/i }), {
      target: { value: 'score' },
    });
    expect(onUpdateConfig).toHaveBeenCalledWith({ monitorSortBy: 'score' });
    fireEvent.change(
      screen.getByRole('combobox', { name: /Filter students/i }),
      { target: { value: 'tabs' } }
    );
    expect(onUpdateConfig).toHaveBeenCalledWith({ monitorFilterBy: 'tabs' });
  });

  it.each([false, true])(
    'assessmentOnly=%s: settings drop podium, reveal and scoreboard sync only when set (D9)',
    (assessmentOnly) => {
      renderMonitor({
        assessmentOnly,
        session: { soundEffectsEnabled: true },
      });
      expect(!!screen.queryByRole('button', { name: 'More actions' })).toBe(
        !assessmentOnly
      );
      if (!assessmentOnly) {
        fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
        expect(screen.getByText('Mute sounds')).toBeInTheDocument();
        expect(screen.getByText('Present to class')).toBeInTheDocument();
      }
      expect(
        screen.getByRole('button', { name: 'Question results' })
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Quiz settings' }));
      for (const name of [
        'Podium between questions',
        'Answer reveal on board',
        'Sync to scoreboard widget',
      ]) {
        expect(!!screen.queryByRole('switch', { name })).toBe(!assessmentOnly);
      }
      expect(
        screen.getByRole('switch', { name: 'Board view' })
      ).toBeInTheDocument();
    }
  );

  it('a Quiz widget keeps podium and reveal on a legacy paced session but never offers scoreboard sync', () => {
    renderMonitor({ hideLiveScoreboard: true });
    fireEvent.click(screen.getByRole('button', { name: 'Quiz settings' }));
    expect(
      screen.getByRole('switch', { name: 'Podium between questions' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('switch', { name: 'Sync to scoreboard widget' })
    ).toBeNull();
  });

  it('hides the Tab warnings toggle when the session has tab warnings disabled', () => {
    renderMonitor({
      session: { tabWarningsEnabled: false },
      responses: [makeResponse({ pin: '1111', classPeriod: 'Period 1' })],
    });
    openBucket(/Done/);
    expect(
      screen.queryByRole('button', { name: 'Tab warnings' })
    ).not.toBeInTheDocument();
  });

  it('narrows buckets by class but keeps the leaderboard broadcast on the unfiltered set', () => {
    vi.useFakeTimers();
    try {
      leaderboardBatch.update.mockClear();
      leaderboardBatch.set.mockClear();
      renderMonitor({
        session: { periodNames: ['P1', 'P2'], speedBonusEnabled: true },
        responses: [
          makeResponse({ pin: '1111', classPeriod: 'P1' }),
          makeResponse({ pin: '2222', classPeriod: 'P2' }),
        ],
      });
      fireEvent.change(screen.getByRole('combobox', { name: 'Class' }), {
        target: { value: 'P1' },
      });
      expect(screen.getAllByText('1').length).toBeGreaterThan(0);

      act(() => {
        vi.advanceTimersByTime(400);
      });
      const leaderboardCall = leaderboardBatch.update.mock.calls.find(
        (c) =>
          typeof c[1] === 'object' &&
          c[1] !== null &&
          Array.isArray((c[1] as { liveLeaderboard?: unknown }).liveLeaderboard)
      );
      if (!leaderboardCall) throw new Error('leaderboard broadcast missing');
      const broadcast = (leaderboardCall[1] as { liveLeaderboard: object[] })
        .liveLeaderboard;
      expect(broadcast).toHaveLength(2);
      for (const entry of broadcast) {
        expect(entry).not.toHaveProperty('pin');
        expect(entry).not.toHaveProperty('name');
      }
      expect(leaderboardBatch.set).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ names: expect.any(Object) })
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('swaps the Pause button for class controls on a per-period session', () => {
    const session = makeSession({
      sessionMode: 'student',
      accessMode: 'assessment',
      periodAccess: {
        'cl-1': {
          state: 'open',
          openAt: null,
          closeAt: null,
          bellPeriodId: null,
          verified: true,
          label: 'Period 1',
        },
        'cl-3': {
          state: 'closed',
          openAt: null,
          closeAt: null,
          bellPeriodId: null,
          verified: true,
          label: 'Period 3',
        },
      },
    });
    const props = {
      session,
      responses: [],
      quizData: makeQuizData(),
      onAdvance: noopAsync,
      onEnd: noopAsync,
      onPause: noopAsync,
      onResume: noopAsync,
      config: makeConfig(),
      rosters: [makeRoster('Period 1')],
      onUpdateConfig: vi.fn(),
    };
    const { rerender } = render(<QuizLiveMonitor {...props} />);
    expect(screen.getByRole('combobox', { name: 'Class' })).toHaveValue('cl-1');
    expect(
      screen.getByRole('option', { name: 'Period 3 · Closed' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'More time for Period 1' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/done$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Assessment Mode/)).not.toBeInTheDocument();
    rerender(
      <QuizLiveMonitor
        {...props}
        session={makeSession({ sessionMode: 'student' })}
      />
    );
    expect(
      screen.queryByRole('combobox', { name: 'Class' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Pause$/ })).toBeInTheDocument();
  });

  it('offers Let in now only for a student whose period is not open', () => {
    const closed = {
      state: 'closed' as const,
      openAt: null,
      closeAt: null,
      bellPeriodId: null,
      verified: true,
    };
    renderMonitor({
      session: {
        sessionMode: 'student',
        accessMode: 'assessment',
        periodAccess: {
          'cl-1': { ...closed, state: 'open', label: 'Period 1' },
          'cl-3': { ...closed, label: 'Period 3' },
        },
      },
      responses: [
        makeResponse({
          pin: '1111',
          classPeriod: 'Period 1',
          classId: 'cl-3',
          status: 'joined',
          answers: [],
        }),
        makeResponse({
          pin: '2222',
          classPeriod: 'Period 1',
          classId: 'cl-1',
          status: 'joined',
          answers: [],
        }),
      ],
      config: { monitorBoardView: false },
    });
    openBucket(/Not started/);
    const menus = screen.getAllByRole('button', { name: /^Actions for/ });
    expect(menus).toHaveLength(2);
    const letIn = menus.map((menu) => {
      fireEvent.click(menu);
      const offered = !!screen.queryByRole('menuitem', { name: 'Let in now' });
      expect(
        screen.getByRole('menuitem', { name: 'Schedule for later' })
      ).toBeInTheDocument();
      fireEvent.click(menu);
      return offered;
    });
    expect(letIn.filter(Boolean)).toHaveLength(1);
  });

  it.each([
    ['offers', {}, 60, 1],
    ['hides, while a Let in runs,', { 'u-1': 1 }, 60, 0],
    ['hides, without a saved Closes,', {}, null, 0],
    ['hides, when the Closes is over,', {}, -5, 0],
  ])(
    '%s Remove schedule for a later Closes with no pass yet',
    (
      _label,
      letIn: Record<string, number>,
      saved: number | null,
      offered: number
    ) => {
      const until = Date.now() + 60 * 60_000;
      renderMonitor({
        session: {
          sessionMode: 'student',
          periodAccess: {
            'cl-1': {
              state: 'open',
              openAt: null,
              closeAt: null,
              bellPeriodId: null,
              verified: true,
              label: 'Period 1',
            },
          },
          studentOwnTimes: { 'u-1': { withClass: true } },
          studentAccess: Object.fromEntries(
            Object.keys(letIn).map((u) => [u, until])
          ),
        },
        responses: [
          makeResponse({
            pin: '1111',
            studentUid: 'u-1',
            classPeriod: 'Period 1',
            classId: 'cl-1',
            status: 'joined',
            answers: [],
          }),
        ],
        config: { monitorBoardView: false },
        overridesByStudentUid:
          saved === null
            ? null
            : { 'u-1': { closeAt: Date.now() + saved * 60_000 } },
      });
      openBucket(/Not started/);
      fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Schedule for later' })
      );
      expect(
        screen.queryAllByRole('button', { name: 'Remove schedule' })
      ).toHaveLength(offered);
    }
  );

  it('shows a monitor time after the class when a later Closes is saved', () => {
    const closeAt = Date.now() + 60_000;
    renderMonitor({
      session: {
        sessionMode: 'student',
        periodAccess: {
          'cl-1': {
            state: 'open',
            openAt: null,
            closeAt,
            bellPeriodId: null,
            verified: true,
            label: 'Period 1',
          },
        },
        studentOwnTimes: { 'u-1': { withClass: true } },
        studentAccess: { 'u-1': closeAt + 6 * 3_600_000 },
        studentAccessFrom: { 'u-1': closeAt + 5 * 3_600_000 },
      },
      responses: [
        makeResponse({
          pin: '1111',
          studentUid: 'u-1',
          classPeriod: 'Period 1',
          classId: 'cl-1',
          status: 'joined',
          answers: [],
        }),
      ],
      config: { monitorBoardView: false },
      overridesByStudentUid: { 'u-1': { closeAt: closeAt + 3_600_000 } },
    });
    openBucket(/Not started/);
    expect(document.querySelector('.lucide-calendar-clock')).not.toBeNull();
  });

  it('offers Remove schedule for a later Closes without marking the row', () => {
    const closeAt = Date.now() + 60_000;
    const openedAt = Date.now() - 45 * 60_000;
    renderMonitor({
      session: {
        sessionMode: 'student',
        periodAccess: {
          'cl-1': {
            state: 'open',
            openAt: null,
            closeAt,
            openedAt,
            bellPeriodId: null,
            verified: true,
            label: 'Period 1',
          },
        },
        studentOwnTimes: { 'u-1': { withClass: true } },
        studentAccess: { 'u-1': closeAt + 60_000 },
        studentAccessFrom: { 'u-1': closeAt },
      },
      responses: [
        makeResponse({
          pin: '1111',
          studentUid: 'u-1',
          classPeriod: 'Period 1',
          classId: 'cl-1',
          status: 'joined',
          answers: [],
        }),
      ],
      config: { monitorBoardView: false },
      overridesByStudentUid: { 'u-1': { closeAt: closeAt + 60_000 } },
    });
    openBucket(/Not started/);
    expect(document.querySelector('.lucide-calendar-clock')).toBeNull();
    const opened = Date.now();
    fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Schedule for later' })
    );
    expect(
      screen.getByRole('button', { name: 'Remove schedule' })
    ).toBeInTheDocument();
    const shown = (label: string) =>
      screen.getByLabelText<HTMLInputElement>(label).value;
    const own = timeFields(closeAt + 60_000);
    expect(shown('Closes time')).toBe(own.time);
    expect([timeFields(opened), timeFields(Date.now())]).toContainEqual({
      day: shown('Opens'),
      time: shown('Opens time'),
    });
  });

  describe('Let student rejoin', () => {
    const claimed = () =>
      makeResponse({
        pin: '1111',
        classPeriod: 'Period 1',
        studentUid: 'anon-1',
        paperWrittenBatchId: 'b1',
      });
    const menuItems = (userUid: string) => {
      renderMonitor({
        userUid,
        responses: [claimed()],
        config: { monitorBoardView: false },
        onReleasePaperRow: noopAsync,
      });
      openBucket(/Done/);
      const menu = screen.queryByRole('button', { name: /^Actions for/ });
      if (menu) fireEvent.click(menu);
    };

    it('is offered to the teacher who owns the session', () => {
      menuItems('teacher-1');
      expect(
        screen.getByRole('menuitem', { name: 'Let student rejoin' })
      ).toBeInTheDocument();
    });

    it('is hidden from a co-teacher or shared viewer, who the server would refuse', () => {
      menuItems('co-teacher');
      expect(
        screen.queryByRole('menuitem', { name: 'Let student rejoin' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^Actions for/ })
      ).not.toBeInTheDocument();
    });
  });

  it('opens a shared-Pause multi-class session on All classes', () => {
    render(
      <AuthContext.Provider
        value={
          {
            canAccessFeature: () => true,
            globalPermissions: [],
            selectedBuildings: [],
          } as unknown as AuthContextType
        }
      >
        <QuizLiveMonitor
          session={makeSession({ periodNames: ['P1', 'P2'] })}
          responses={[
            makeResponse({ pin: '1111', classPeriod: 'P1' }),
            makeResponse({ pin: '2222', classPeriod: 'P2' }),
          ]}
          quizData={makeQuizData()}
          onAdvance={noopAsync}
          onEnd={noopAsync}
          config={makeConfig({ periodNames: ['P1', 'P2'] })}
          rosters={['P1', 'P2'].map(makeRoster)}
          onUpdateConfig={vi.fn()}
        />
      </AuthContext.Provider>
    );
    expect(screen.getByRole('combobox', { name: 'Class' })).toHaveValue('');
  });

  it('drops Join code when join codes are off for the teacher building', () => {
    const auth = (buildings: string[]) =>
      ({
        canAccessFeature: () => true,
        globalPermissions: [
          { featureId: 'anonymous-join', enabled: true, buildings: ['hs'] },
        ],
        selectedBuildings: buildings,
      }) as unknown as AuthContextType;
    const monitor = (
      <QuizLiveMonitor
        session={makeSession()}
        responses={[]}
        quizData={makeQuizData()}
        onAdvance={noopAsync}
        onEnd={noopAsync}
        config={makeConfig()}
        rosters={[]}
        onUpdateConfig={vi.fn()}
      />
    );
    const { rerender } = render(
      <AuthContext.Provider value={auth(['hs'])}>
        {monitor}
      </AuthContext.Provider>
    );
    expect(
      screen.getByRole('button', { name: 'Join code' })
    ).toBeInTheDocument();
    rerender(
      <AuthContext.Provider value={auth(['ms'])}>
        {monitor}
      </AuthContext.Provider>
    );
    expect(screen.queryByRole('button', { name: 'Join code' })).toBeNull();
  });

  it('does not call onEnd when the Close all confirm is declined', async () => {
    const onEnd = vi.fn().mockResolvedValue(undefined);
    renderMonitor({ onEnd });
    showConfirm.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Close all' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(showConfirm).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
  });
});

describe('QuestionDetail correct-answer lock', () => {
  const question = makeQuizData().questions[0];
  const responses = [
    makeResponse({ pin: '1111', classPeriod: 'Period 1' }),
    makeResponse({
      pin: '2222',
      classPeriod: 'Period 1',
      answers: [{ questionId: 'q1', answer: 'b', answeredAt: 100 }],
    }),
  ];

  it('never marks the correct answer while the session is live', () => {
    render(
      <QuestionDetail
        session={makeSession({ status: 'active' })}
        question={question}
        index={0}
        responses={responses}
      />
    );
    expect(
      screen.getByText(
        /Correct answers appear in results after the session ends/i
      )
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Correct answer')).not.toBeInTheDocument();
  });

  it('marks the correct answer once the session has ended', () => {
    render(
      <QuestionDetail
        session={makeSession({ status: 'ended' })}
        question={question}
        index={0}
        responses={responses}
      />
    );
    expect(
      screen.queryByText(/appear in results after the session ends/i)
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Correct answer')).toBeInTheDocument();
  });
});

describe('QuestionDetail blank answers', () => {
  const question = makeQuizData().questions[0];
  const blank = {
    questionId: 'q1',
    answer: '',
    answeredAt: 100,
    unresponded: 'passed' as const,
  };

  it('counts only real answers and shows submitted blanks as a No answer bar', () => {
    render(
      <QuestionDetail
        session={makeSession({ status: 'ended' })}
        question={question}
        index={0}
        responses={[
          makeResponse({ pin: '1111', classPeriod: 'Period 1' }),
          makeResponse({
            pin: '2222',
            classPeriod: 'Period 1',
            answers: [{ questionId: 'q1', answer: 'b', answeredAt: 100 }],
          }),
          makeResponse({
            pin: '3333',
            classPeriod: 'Period 1',
            answers: [blank],
          }),
          makeResponse({
            pin: '4444',
            classPeriod: 'Period 1',
            status: 'in-progress',
            answers: [blank],
          }),
        ]}
      />
    );
    expect(screen.getByText(/· 2 answered/)).toBeInTheDocument();
    const rows = screen.getAllByTestId('answer-distribution-row');
    expect(rows).toHaveLength(5);
    expect(rows[4]).toHaveTextContent('No answer');
    const widths = rows.map(
      (row) =>
        (row.lastElementChild?.firstElementChild as HTMLElement).style.width
    );
    expect(widths).toEqual(['33%', '33%', '0%', '0%', '33%']);
  });
});

describe('Unlock attempt after the close', () => {
  const YESTERDAY = Date.now() - 24 * 60 * 60 * 1000;
  const row = (closeAt: number | null) => ({
    state: 'open' as const,
    openAt: null,
    closeAt,
    bellPeriodId: null,
    verified: true,
    label: 'Period 1',
  });
  const passWrites = () =>
    leaderboardBatch.update.mock.calls.filter((call) =>
      call.some(
        (arg) =>
          (arg as { segments?: string[] } | null)?.segments?.[0] ===
          'studentAccess'
      )
    );

  async function unlock(session: Partial<QuizSession>): Promise<void> {
    const onUnlockStudent = vi.fn().mockResolvedValue(undefined);
    showConfirm.mockResolvedValueOnce(true);
    renderMonitor({
      session: { sessionMode: 'student', attemptLimit: 1, ...session },
      responses: [
        makeResponse({
          pin: '1111',
          classPeriod: 'Period 1',
          classId: 'cl-1',
          completedAttempts: 1,
        }),
      ],
      onUnlockStudent,
      config: { monitorBoardView: false },
    });
    openBucket(/Done/);
    fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unlock attempt' }));
    await waitFor(() =>
      expect(onUnlockStudent).toHaveBeenCalledWith('pin-Period 1-1111')
    );
  }

  beforeEach(() => leaderboardBatch.update.mockClear());

  it('lets the student in when their class closed yesterday', async () => {
    await unlock({
      closeAt: YESTERDAY,
      periodAccess: { 'cl-1': row(YESTERDAY) },
    });
    await waitFor(() => expect(passWrites()).toHaveLength(1));
    expect(passWrites()[0]).toContainEqual(
      expect.objectContaining({ segments: ['studentAccess', 'uid-1111'] })
    );
  });

  it('gives the pass until the end of the day', async () => {
    await unlock({
      closeAt: YESTERDAY,
      periodAccess: { 'cl-1': row(YESTERDAY) },
    });
    await waitFor(() => expect(passWrites()).toHaveLength(1));
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    expect(passWrites()[0]).toContain(end.getTime());
  });

  it('keeps a time already set for later', async () => {
    await unlock({
      closeAt: YESTERDAY,
      periodAccess: { 'cl-1': row(YESTERDAY) },
      studentAccess: { 'uid-1111': Date.now() + 48 * 3_600_000 },
      studentAccessFrom: { 'uid-1111': Date.now() + 24 * 3_600_000 },
    });
    expect(passWrites()).toHaveLength(0);
  });

  it('gives no pass on a whole-quiz session, where the unlock alone lets them in', async () => {
    await unlock({ closeAt: YESTERDAY });
    expect(passWrites()).toHaveLength(0);
  });

  it('gives no pass while the class is still open', async () => {
    await unlock({ periodAccess: { 'cl-1': row(null) } });
    expect(passWrites()).toHaveLength(0);
  });
});
