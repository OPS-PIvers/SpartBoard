import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  FieldPath,
  getDocs,
  runTransaction,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  BuildingScheduleDefaults,
  FeaturePermission,
  PauseSpan,
  PeriodAccess,
} from '@/types';
import {
  capAtDue,
  letInUntil,
  startCloseAt,
  usePeriodAccess,
  LET_IN_FALLBACK_MS,
  type PeriodAccessActions,
} from '@/hooks/usePeriodAccess';
import { reopenFields } from '@/hooks/quizAssignments/reopenFields';
import { quizAttemptDeadline } from '@/functions/src/quizTurnIn';
import { closedRow } from '@/utils/periodAccess';
import { resolveAttemptDeadline } from '@/utils/quizTimeLimit';
import { BELL_CLOSE_CUSHION_MS } from '@/utils/periodPlan';

vi.mock('firebase/firestore', () => ({
  arrayRemove: vi.fn((v: unknown) => ({ remove: v })),
  deleteField: vi.fn(() => '__delete__'),
  collection: vi.fn((_db: unknown, ...segs: string[]) => segs.join('/')),
  deleteDoc: vi.fn(),
  doc: vi.fn((parent: unknown, ...segs: string[]) =>
    [...(typeof parent === 'string' ? [parent] : []), ...segs].join('/')
  ),
  FieldPath: class {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  },
  getDocs: vi.fn(),
  query: vi.fn((ref: unknown) => ref),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => '__ts__'),
  Timestamp: { fromMillis: vi.fn((ms: number) => ms) },
  updateDoc: vi.fn(),
  where: vi.fn((...args: unknown[]) => args),
  writeBatch: vi.fn(),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));

const permissions: FeaturePermission[] = [];
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1' },
    featurePermissions: permissions,
  }),
}));

const day = new Date(2026, 8, 29);
const at = (h: number, m: number) => new Date(2026, 8, 29, h, m).getTime();
const schedule: BuildingScheduleDefaults = {
  buildingId: 'high',
  items: [],
  schedules: [
    {
      id: 'regular',
      name: 'Regular',
      days: [day.getDay()],
      items: [
        {
          task: 'Period 1',
          startTime: '08:15',
          endTime: '09:05',
          isClassPeriod: true,
          periodId: 'P1',
        },
        {
          task: 'Period 3',
          startTime: '10:40',
          endTime: '11:30',
          isClassPeriod: true,
          periodId: 'P3',
        },
      ],
    },
  ],
};
permissions.push({
  widgetType: 'schedule',
  accessLevel: 'public',
  betaUsers: [],
  enabled: true,
  config: { buildingDefaults: { high: schedule } },
} as unknown as FeaturePermission);

const rosters = [
  { id: 'r1', bellPeriod: { buildingId: 'high', periodId: 'P1' } },
  { id: 'r3', bellPeriod: { buildingId: 'high', periodId: 'P3' } },
  { id: 'r5' },
];
const period = (over: Partial<PeriodAccess>): PeriodAccess => ({
  state: 'closed',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label: 'P',
  ...over,
});

describe('bell helpers', () => {
  it('leaves a Manual class open until paused or its due, and keeps a future window otherwise', () => {
    const now = at(8, 30);
    expect(startCloseAt({ accessMode: 'assessment' }, period({}), now)).toBe(
      null
    );
    expect(
      startCloseAt(
        { accessMode: 'assessment', dueLocks: true, dueAt: at(23, 59) },
        period({}),
        now
      )
    ).toBe(at(23, 59));
    expect(
      startCloseAt(
        { accessMode: 'assessment', dueLocks: true, dueAt: now - 5 },
        period({}),
        now
      )
    ).toBeNull();
    expect(
      startCloseAt(
        { accessMode: 'assignment' },
        period({ closeAt: now + 5 }),
        now
      )
    ).toBe(now + 5);
    expect(
      startCloseAt(
        { accessMode: 'assignment' },
        period({ closeAt: now - 5 }),
        now
      )
    ).toBeNull();
    expect(
      startCloseAt(
        { accessMode: 'assignment', dueLocks: true, dueAt: now + 3 },
        period({ closeAt: now + 5 }),
        now
      )
    ).toBe(now + 3);
  });

  it('caps a period close at the session close', () => {
    expect(capAtDue(50, null, 0)).toBe(50);
    expect(capAtDue(null, 40, 0)).toBe(40);
    expect(capAtDue(50, 40, 0)).toBe(40);
    expect(capAtDue(30, 40, 0)).toBe(30);
    expect(capAtDue(50, 40, 45)).toBe(50);
    expect(capAtDue(null, 40, 45)).toBeNull();
  });

  it('lets a student in until the bell of whichever period is in session', () => {
    const pa = { a: period({ rosterId: 'r1' }), b: period({ rosterId: 'r3' }) };
    expect(letInUntil(pa, rosters, permissions, at(10, 50))).toBe(
      at(11, 30) + BELL_CLOSE_CUSHION_MS
    );
    expect(letInUntil(pa, rosters, permissions, at(10, 0))).toBe(
      at(10, 0) + LET_IN_FALLBACK_MS
    );
  });
});

describe('usePeriodAccess', () => {
  const update = vi.fn();
  const set = vi.fn();
  const commit = vi.fn();
  const server: { periodAccess?: Record<string, PeriodAccess> } = {};

  beforeEach(() => {
    delete server.periodAccess;
    (runTransaction as Mock).mockImplementation(
      (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
        fn({ get: () => Promise.resolve({ data: () => server }), update })
    );
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(at(8, 30));
    (writeBatch as Mock).mockReturnValue({ update, set, commit });
    commit.mockResolvedValue(undefined);
    (updateDoc as Mock).mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  const session = {
    id: 's1',
    teacherUid: 'teacher-1',
    accessMode: 'assessment' as const,
    periodAccess: {
      'cl-1': period({ rosterId: 'r1', label: 'P1' }),
      'roster:r5': period({ rosterId: 'r5', label: 'P5' }),
    },
  };
  const collections = {
    sessionCollection: 'quiz_sessions',
    assignmentCollection: 'quiz_assignments',
  };

  const fieldWrites = (ref: string) =>
    update.mock.calls
      .filter(([r]) => r === ref)
      .map(([, ...rest]: unknown[]) => {
        const out: Record<string, unknown> = {};
        for (let i = 0; i < rest.length; i += 2)
          out[(rest[i] as { segments: string[] }).segments.join('.')] =
            rest[i + 1];
        return out;
      });

  it('starts a Manual period with no close on the session and the assignment, refreshing its stale responses', async () => {
    const stale = {
      ref: 'resp-a',
      get: (f: string) => (f === 'classId' ? 'cl-1' : undefined),
    };
    const other = {
      ref: 'resp-b',
      get: (f: string) => (f === 'classId' ? 'roster:r5' : undefined),
    };
    (getDocs as Mock).mockResolvedValue({ docs: [stale, other] });
    const { result } = renderHook(() =>
      usePeriodAccess(session, collections, rosters)
    );
    await act(async () => {
      await result.current.startPeriod('cl-1');
    });
    expect(update).toHaveBeenCalledWith('resp-a', { lastWriteAt: '__ts__' });
    expect(update).not.toHaveBeenCalledWith('resp-b', expect.anything());
    const expected = {
      'periodAccess.cl-1.state': 'open',
      'periodAccess.cl-1.openAt': null,
      'periodAccess.cl-1.closeAt': null,
      'periodAccess.cl-1.openedAt': at(8, 30),
    };
    expect(fieldWrites('quiz_sessions/s1')).toEqual([expected]);
    expect(fieldWrites('users/teacher-1/quiz_assignments/s1')).toEqual([
      expected,
    ]);
  });

  it('keeps a started Manual class open past its end bell until a later due', async () => {
    (getDocs as Mock).mockResolvedValue({ docs: [] });
    const due = at(23, 59);
    const { result } = renderHook(() =>
      usePeriodAccess(
        { ...session, dueLocks: true, dueAt: due },
        collections,
        rosters
      )
    );
    await act(async () => {
      await result.current.startAll();
    });
    expect(fieldWrites('quiz_sessions/s1')).toEqual([
      expect.objectContaining({ 'periodAccess.cl-1.closeAt': due }),
      expect.objectContaining({ 'periodAccess.roster:r5.closeAt': due }),
    ]);
  });

  it('holds Start and Extend to a Manual due date on the session', async () => {
    (getDocs as Mock).mockResolvedValue({ docs: [] });
    const due = at(9, 0);
    const { result } = renderHook(() =>
      usePeriodAccess(
        { ...session, dueLocks: true, dueAt: due },
        collections,
        rosters
      )
    );
    await act(async () => {
      await result.current.startAll();
    });
    expect(fieldWrites('quiz_sessions/s1')).toEqual([
      expect.objectContaining({ 'periodAccess.cl-1.closeAt': due }),
      expect.objectContaining({ 'periodAccess.roster:r5.closeAt': due }),
    ]);
    update.mockClear();
    await act(async () => {
      await result.current.extendPeriod('cl-1', null);
    });
    expect(fieldWrites('quiz_sessions/s1')[0]).toEqual({
      'periodAccess.cl-1.closeAt': due,
    });
  });

  it('leaves a Start after a passed Manual due open until paused', async () => {
    (getDocs as Mock).mockResolvedValue({ docs: [] });
    const { result } = renderHook(() =>
      usePeriodAccess(
        { ...session, dueLocks: true, dueAt: Date.now() - 60_000 },
        collections,
        rosters
      )
    );
    await act(async () => {
      await result.current.startAll();
    });
    expect(fieldWrites('quiz_sessions/s1')).toEqual([
      expect.objectContaining({ 'periodAccess.cl-1.closeAt': null }),
      expect.objectContaining({ 'periodAccess.roster:r5.closeAt': null }),
    ]);
  });

  it('leaves Start and Extend uncapped by a Scheduled close, before and after it', async () => {
    (getDocs as Mock).mockResolvedValue({ docs: [] });
    for (const closeAt of [at(9, 0), Date.now() - 60_000]) {
      update.mockClear();
      const scheduled = { ...session, closeAt, dueAt: closeAt };
      const { result } = renderHook(() =>
        usePeriodAccess(scheduled, collections, rosters)
      );
      await act(async () => {
        await result.current.startAll();
      });
      expect(fieldWrites('quiz_sessions/s1')).toEqual([
        expect.objectContaining({ 'periodAccess.cl-1.closeAt': null }),
        expect.objectContaining({ 'periodAccess.roster:r5.closeAt': null }),
      ]);
      update.mockClear();
      await act(async () => {
        await result.current.extendPeriod('cl-1', null);
      });
      expect(fieldWrites('quiz_sessions/s1')[0]).toEqual({
        'periodAccess.cl-1.closeAt': null,
      });
    }
  });

  it('pauses with a pausedAt stamp and lets a student in on the session only', async () => {
    const { result } = renderHook(() =>
      usePeriodAccess(session, collections, rosters)
    );
    await act(async () => {
      await result.current.pausePeriod('cl-1');
      await result.current.letIn('student-9');
    });
    expect(fieldWrites('quiz_sessions/s1')).toEqual([
      {
        'periodAccess.cl-1.state': 'paused',
        'periodAccess.cl-1.pausedAt': at(8, 30),
      },
      expect.objectContaining({
        'studentAccess.student-9': at(9, 5) + BELL_CLOSE_CUSHION_MS,
      }),
    ]);
    expect(updateDoc).not.toHaveBeenCalled();
  });

  const letInWrites = (): Record<string, unknown> =>
    fieldWrites('quiz_sessions/s1')[0];

  const timesDoc = (uid: string) => {
    const call = (set.mock.calls as unknown[][]).find(
      ([ref]) => ref === `quiz_sessions/s1/student_times/${uid}`
    );
    return call && { data: call[1], fields: call[2] };
  };

  it("puts a quiz student's time on their own doc in the same write", async () => {
    const { result } = renderHook(() =>
      usePeriodAccess(session, collections, rosters)
    );
    await act(async () => {
      await result.current.setStudentTime('u1', {
        from: at(9, 0),
        until: at(9, 30),
      });
    });
    expect(timesDoc('u1')).toEqual({
      data: {
        studentAccess: { u1: at(9, 30) },
        studentAccessFrom: { u1: at(9, 0) },
      },
      fields: {
        mergeFields: [
          { segments: ['studentAccess', 'u1'] },
          { segments: ['studentAccessFrom', 'u1'] },
        ],
      },
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('writes a quiz that hides student times on the docs alone', async () => {
    (getDocs as Mock).mockResolvedValue({ docs: [] });
    const { result } = renderHook(() =>
      usePeriodAccess(
        {
          ...session,
          studentTimesHidden: true,
          reopenedFor: ['u2'],
          passHold: { until: 1, students: {} },
        },
        collections,
        rosters
      )
    );
    await act(async () => {
      await result.current.letIn('u1', at(9, 0));
      await result.current.setStudentTime('u2', null);
    });
    expect(
      (update.mock.calls as unknown[][])
        .filter(([r]) => r === 'quiz_sessions/s1')
        .map(([, patch]) => patch)
    ).toEqual([
      { passHold: { until: at(9, 0) } },
      { passHold: { until: at(8, 30) } },
    ]);
    expect(timesDoc('u1')).toBeDefined();
    expect(timesDoc('u2')).toBeDefined();
  });

  it('writes no student doc outside quiz sessions', async () => {
    const { result } = renderHook(() =>
      usePeriodAccess(
        session,
        {
          sessionCollection: 'mini_app_sessions',
          assignmentCollection: 'mini_app_assignments',
        },
        rosters
      )
    );
    await act(async () => {
      await result.current.setStudentTime('u1', {
        from: at(9, 0),
        until: at(9, 30),
      });
    });
    expect(updateDoc).toHaveBeenCalledTimes(1);
    expect(set).not.toHaveBeenCalled();
  });

  it('records when a quiz Let in began, keeping the start when one still running is extended', async () => {
    const until = at(9, 5) + BELL_CLOSE_CUSHION_MS;
    const initialProps: { s: Parameters<typeof usePeriodAccess>[0] } = {
      s: session,
    };
    const { result, rerender } = renderHook(
      ({ s }) => usePeriodAccess(s, collections, rosters),
      { initialProps }
    );
    await act(async () => {
      await result.current.letIn('student-9');
    });
    expect(letInWrites()['studentLetIn.student-9']).toEqual({
      at: at(8, 30),
      until,
    });
    update.mockClear();
    vi.setSystemTime(at(8, 40));
    rerender({
      s: {
        ...session,
        studentAccess: { 'student-9': until },
        studentLetIn: { 'student-9': { at: at(8, 30), until } },
      },
    });
    await act(async () => {
      await result.current.letIn('student-9');
    });
    expect(letInWrites()['studentLetIn.student-9']).toEqual({
      at: at(8, 30),
      until,
    });
  });

  it('writes no Let in record outside quiz sessions', async () => {
    const { result } = renderHook(() =>
      usePeriodAccess(
        session,
        {
          sessionCollection: 'mini_app_sessions',
          assignmentCollection: 'mini_app_assignments',
        },
        rosters
      )
    );
    await act(async () => {
      await result.current.letIn('student-9');
    });
    const written = (updateDoc as Mock).mock.calls[0].slice(1) as unknown[];
    expect(
      written
        .filter((_, i) => i % 2 === 0)
        .map((f) => (f as { segments: string[] }).segments.join('.'))
    ).toEqual(['studentAccess.student-9', 'studentAccessFrom.student-9']);
  });

  it('sends Start, Pause and Let in through commit when the kind saves by callable', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      usePeriodAccess(
        session,
        {
          sessionCollection: 'writing_assignment_sessions',
          assignmentCollection: 'writing_assignment_records',
          refreshIdle: false,
          commit: send,
        },
        rosters
      )
    );
    await act(async () => {
      await result.current.startPeriod('cl-1');
      await result.current.pausePeriod('cl-1');
      await result.current.letIn('student-9');
    });
    expect(writeBatch).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(getDocs).not.toHaveBeenCalled();
    expect(send.mock.calls.map(([p]: unknown[]) => p)).toEqual([
      {
        periodAccess: {
          'cl-1': {
            state: 'open',
            openAt: null,
            closeAt: null,
            openedAt: at(8, 30),
          },
        },
      },
      { periodAccess: { 'cl-1': { state: 'paused', pausedAt: at(8, 30) } } },
      { studentAccess: { 'student-9': at(9, 5) + BELL_CLOSE_CUSHION_MS } },
    ]);
  });

  it('closes a class with a closedAt mark and reopens it straight to open', async () => {
    (getDocs as Mock).mockResolvedValue({ docs: [] });
    const closed = {
      ...session,
      periodAccess: {
        'cl-1': period({ rosterId: 'r1', closedAt: at(8, 0) }),
        'roster:r5': period({ rosterId: 'r5', state: 'open' }),
      },
    };
    const { result } = renderHook(() =>
      usePeriodAccess(closed, collections, rosters)
    );
    await act(async () => {
      await result.current.closePeriod('roster:r5');
      await result.current.reopenPeriod('cl-1');
    });
    const writes = [
      {
        'periodAccess.roster:r5.state': 'closed',
        'periodAccess.roster:r5.closedAt': at(8, 30),
        'periodAccess.roster:r5.pausedAt': at(8, 30),
      },
      {
        'periodAccess.cl-1.state': 'open',
        'periodAccess.cl-1.openAt': null,
        'periodAccess.cl-1.closeAt': null,
        'periodAccess.cl-1.closedAt': null,
        'periodAccess.cl-1.openedAt': at(8, 30),
      },
    ];
    expect(fieldWrites('quiz_sessions/s1')).toEqual(writes);
    expect(fieldWrites('users/teacher-1/quiz_assignments/s1')).toEqual(writes);
  });

  it('closes every class not already closed by hand, through commit too', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const mixed = {
      ...session,
      periodAccess: {
        a: period({ state: 'open' }),
        b: period({ state: 'paused', pausedAt: at(8, 10) }),
        ready: period({}),
        done: period({ closedAt: at(8, 0) }),
      },
    };
    const { result } = renderHook(() =>
      usePeriodAccess(
        mixed,
        { ...collections, refreshIdle: false, commit: send },
        rosters
      )
    );
    await act(async () => {
      await result.current.closeAllPeriods();
    });
    const row = { state: 'closed', closedAt: at(8, 30), pausedAt: at(8, 30) };
    expect(send).toHaveBeenCalledWith({
      periodAccess: { a: row, b: row, ready: row },
    });
    await act(() => result.current.pausePeriod('b'));
    expect(send).toHaveBeenLastCalledWith({
      periodAccess: { b: { state: 'paused', pausedAt: at(8, 30) } },
    });
    expect(runTransaction).not.toHaveBeenCalled();
    expect(writeBatch).not.toHaveBeenCalled();
  });

  const paused = (over: Partial<PeriodAccess> = {}) =>
    period({ state: 'paused', pausedAt: at(8, 10), ...over });

  it.each([
    [
      'closing one class',
      (r: { current: PeriodAccessActions }) => r.current.closePeriod('cl-1'),
    ],
    [
      'closing all classes',
      (r: { current: PeriodAccessActions }) => r.current.closeAllPeriods(),
    ],
  ])('%s keeps when a pause began', async (_name, act1) => {
    const { result } = renderHook(() =>
      usePeriodAccess(
        { ...session, periodAccess: { 'cl-1': paused() } },
        collections,
        rosters
      )
    );
    await act(() => act1(result));
    const row = {
      'periodAccess.cl-1.state': 'closed',
      'periodAccess.cl-1.closedAt': at(8, 30),
      'periodAccess.cl-1.pausedAt': at(8, 10),
    };
    expect(fieldWrites('quiz_sessions/s1')).toEqual([row]);
    expect(fieldWrites('users/teacher-1/quiz_assignments/s1')).toEqual([row]);
  });

  it.each([
    [
      'pausing one class again',
      (r: { current: PeriodAccessActions }) => r.current.pausePeriod('cl-1'),
    ],
    [
      'pausing all classes again',
      (r: { current: PeriodAccessActions }) => r.current.pauseAll(),
    ],
  ])('%s keeps when its pause began', async (_name, pauseAgain) => {
    for (const row of [
      paused(),
      period({ pausedAt: at(8, 10), closedAt: at(8, 20) }),
    ]) {
      const { result } = renderHook(() =>
        usePeriodAccess(
          { ...session, periodAccess: { 'cl-1': row } },
          collections,
          rosters
        )
      );
      await act(() => pauseAgain(result));
    }
    const kept = {
      'periodAccess.cl-1.state': 'paused',
      'periodAccess.cl-1.pausedAt': at(8, 10),
    };
    expect(fieldWrites('quiz_sessions/s1')).toEqual([kept, kept]);
    expect(fieldWrites('users/teacher-1/quiz_assignments/s1')).toEqual([
      kept,
      kept,
    ]);
  });

  it('pausing a class that was opened again starts a new pause', async () => {
    for (const over of [
      { pauseSpans: [{ from: at(8, 10), to: at(8, 15) }] },
      {},
    ]) {
      const { result } = renderHook(() =>
        usePeriodAccess(
          {
            ...session,
            periodAccess: { 'cl-1': paused({ state: 'open', ...over }) },
          },
          collections,
          rosters
        )
      );
      await act(() => result.current.pausePeriod('cl-1'));
    }
    const fresh = {
      'periodAccess.cl-1.state': 'paused',
      'periodAccess.cl-1.pausedAt': at(8, 30),
    };
    expect(fieldWrites('quiz_sessions/s1')).toEqual([fresh, fresh]);
  });

  const resumed = () =>
    paused({
      state: 'open',
      pauseSpans: [{ from: at(8, 10), to: at(8, 20) }],
    });
  const stalePaused = () =>
    renderHook(() =>
      usePeriodAccess(
        { ...session, periodAccess: { 'cl-1': paused() } },
        collections,
        rosters
      )
    ).result;

  it.each([
    ['Close', (r: PeriodAccessActions) => r.closePeriod('cl-1')],
    ['Close for several', (r: PeriodAccessActions) => r.closePeriods(['cl-1'])],
    ['Close for all', (r: PeriodAccessActions) => r.closeAllPeriods()],
    ['Pause', (r: PeriodAccessActions) => r.pausePeriod('cl-1')],
    ['Pause all', (r: PeriodAccessActions) => r.pauseAll()],
  ])(
    '%s from an old tab starts a new pause for a class opened again elsewhere',
    async (_name, press) => {
      server.periodAccess = { 'cl-1': resumed() };
      const result = stalePaused();
      await act(() => press(result.current));
      for (const ref of [
        'quiz_sessions/s1',
        'users/teacher-1/quiz_assignments/s1',
      ])
        expect(fieldWrites(ref)).toEqual([
          expect.objectContaining({
            'periodAccess.cl-1.pausedAt': at(8, 30),
          }),
        ]);
    }
  );

  it('Close for all goes by the saved classes, not an old tab', async () => {
    server.periodAccess = {
      'cl-1': resumed(),
      'roster:r5': period({ closedAt: at(8, 25), pausedAt: at(8, 25) }),
    };
    const { result } = renderHook(() =>
      usePeriodAccess(
        {
          ...session,
          periodAccess: {
            'cl-1': period({ closedAt: at(8, 0) }),
            'roster:r5': period({ state: 'open' }),
          },
        },
        collections,
        rosters
      )
    );
    await act(() => result.current.closeAllPeriods());
    expect(fieldWrites('quiz_sessions/s1')).toEqual([
      {
        'periodAccess.cl-1.state': 'closed',
        'periodAccess.cl-1.closedAt': at(8, 30),
        'periodAccess.cl-1.pausedAt': at(8, 30),
      },
    ]);
  });

  it('queues a close or pause while offline, as before', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const result = stalePaused();
    await act(() => result.current.closeAllPeriods());
    await act(() => result.current.pausePeriod('cl-1'));
    onLine.mockRestore();
    expect(runTransaction).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledTimes(2);
    expect(fieldWrites('quiz_sessions/s1')).toHaveLength(2);
  });

  it('queues the close when the server cannot be reached, and passes on other errors', async () => {
    const result = stalePaused();
    (runTransaction as Mock).mockRejectedValueOnce({ code: 'unavailable' });
    await act(() => result.current.closeAllPeriods());
    expect(commit).toHaveBeenCalledTimes(1);
    expect(fieldWrites('quiz_sessions/s1')).toEqual([
      {
        'periodAccess.cl-1.state': 'closed',
        'periodAccess.cl-1.closedAt': at(8, 30),
        'periodAccess.cl-1.pausedAt': at(8, 10),
      },
    ]);
    const denied = { code: 'permission-denied' };
    (runTransaction as Mock).mockRejectedValueOnce(denied);
    await expect(result.current.closeAllPeriods()).rejects.toBe(denied);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('queues the close after four seconds on a stalled connection and drops the late transaction', async () => {
    let answer: (snap: unknown) => void = () => undefined;
    let late: Promise<unknown> = Promise.resolve();
    (runTransaction as Mock).mockImplementationOnce(
      (_db: unknown, fn: (tx: unknown) => Promise<unknown>) => {
        late = fn({
          get: () => new Promise((resolve) => (answer = resolve)),
          update,
        });
        return late;
      }
    );
    const result = stalePaused();
    const closing = result.current.closeAllPeriods();
    await vi.advanceTimersByTimeAsync(3_999);
    expect(commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await closing;
    expect(commit).toHaveBeenCalledTimes(1);
    expect(fieldWrites('quiz_sessions/s1')).toHaveLength(1);
    answer({ data: () => server });
    await expect(late).rejects.toThrow();
    expect(fieldWrites('quiz_sessions/s1')).toHaveLength(1);
  });

  it('credits a timed student from the pause when a class is paused, closed and reopened', async () => {
    (getDocs as Mock).mockResolvedValue({ docs: [] });
    vi.setSystemTime(at(8, 20));
    const closed = {
      ...paused(),
      ...closedRow(paused(), at(8, 20)),
    };
    vi.setSystemTime(at(8, 30));
    const { result } = renderHook(() =>
      usePeriodAccess(
        { ...session, periodAccess: { 'cl-1': closed } },
        collections,
        rosters
      )
    );
    await act(() => result.current.reopenPeriod('cl-1'));
    const spans = fieldWrites('quiz_sessions/s1')[0][
      'periodAccess.cl-1.pauseSpans'
    ] as PauseSpan[];
    expect(spans).toEqual([{ from: at(8, 10), to: at(8, 30) }]);
    expect(resolveAttemptDeadline(at(8, 0), 15, undefined, spans)).toBe(
      at(8, 35)
    );
  });

  it.each([
    ['its close time or the bell', { closeAt: at(8, 20) }, {}],
    ['a locking due date', {}, { dueLocks: true, dueAt: at(8, 20) }],
  ])(
    'credits the whole pause when a paused class passes %s',
    async (_name, over, run) => {
      (getDocs as Mock).mockResolvedValue({ docs: [] });
      const { result } = renderHook(() =>
        usePeriodAccess(
          { ...session, ...run, periodAccess: { 'cl-1': paused(over) } },
          collections,
          rosters
        )
      );
      await act(() => result.current.startPeriod('cl-1'));
      expect(fieldWrites('quiz_sessions/s1')[0]).toMatchObject({
        'periodAccess.cl-1.pauseSpans': [{ from: at(8, 10), to: at(8, 30) }],
      });
    }
  );

  it('the server credits the pause when it checks time at the close', () => {
    const closed = { ...paused(), ...closedRow(paused(), at(8, 30)) };
    expect(
      quizAttemptDeadline(
        {
          sessionMode: 'student',
          timeLimitMinutes: 15,
          periodAccess: { 'cl-1': closed },
        },
        { classId: 'cl-1', attemptStartedAt: at(8, 0), studentUid: 'u1' },
        undefined,
        at(8, 30)
      )
    ).toBe(at(8, 35));
  });

  it('stamps the close when an earlier pause was already credited', () => {
    const now = at(8, 30);
    const credited = [{ from: at(8, 10), to: at(8, 15) }];
    expect(closedRow(paused({ pauseSpans: credited }), now).pausedAt).toBe(now);
    expect(
      closedRow(
        period({ state: 'open', pausedAt: at(8, 10), pauseSpans: credited }),
        now
      ).pausedAt
    ).toBe(now);
    expect(
      closedRow(period({ state: 'open', pausedAt: at(8, 10) }), now).pausedAt
    ).toBe(now);
    expect(closedRow(undefined, now).pausedAt).toBe(now);
  });

  it('keeps the pause when Let students back in shuts a paused class', () => {
    const fields = reopenFields(
      undefined,
      { 'cl-1': paused() },
      { uids: ['u1'], letInUids: ['u1'], until: at(9, 0) }
    ).session as unknown[];
    const i = fields.findIndex(
      (f) =>
        f instanceof FieldPath &&
        (f as unknown as { segments: string[] }).segments.join('.') ===
          'periodAccess.cl-1.pausedAt'
    );
    expect(fields[i + 1]).toBe(at(8, 10));
  });

  it('extends a live period by ten minutes or clears its close', async () => {
    const live = {
      ...session,
      periodAccess: {
        'cl-1': period({ state: 'open', closeAt: at(9, 5), rosterId: 'r1' }),
      },
    };
    const { result } = renderHook(() =>
      usePeriodAccess(live, collections, rosters)
    );
    await act(async () => {
      await result.current.extendPeriod('cl-1', 10 * 60 * 1000);
      await result.current.extendPeriod('cl-1', null);
    });
    expect(fieldWrites('quiz_sessions/s1')).toEqual([
      { 'periodAccess.cl-1.closeAt': at(9, 15) },
      { 'periodAccess.cl-1.closeAt': null },
    ]);
  });

  it('clears a reopened student back to the class, dropping their reopen so the next turn-in submits them', async () => {
    const reopen = (ref: string, status: string) => ({
      ref,
      get: (f: string) => ({ unlocked: true, unlockKind: 'reopen', status })[f],
    });
    const plain = {
      ref: 'resp-plain',
      get: (f: string) => (f === 'unlocked' ? false : undefined),
    };
    (getDocs as Mock).mockResolvedValue({
      docs: [reopen('resp-u1', 'in-progress'), plain],
    });
    const reopened = {
      ...session,
      reopenedFor: ['u1', 'u2'],
      studentAccess: { u1: at(9, 0), u2: at(9, 0) },
      studentAccessFrom: { u1: at(8, 0) },
    };
    const { result } = renderHook(() =>
      usePeriodAccess(reopened, collections, rosters)
    );
    await act(async () => {
      await result.current.setStudentTime('u1', null);
    });
    expect(where).toHaveBeenCalledWith('studentUid', '==', 'u1');
    expect(fieldWrites('quiz_sessions/s1')).toEqual([
      {
        'studentAccess.u1': '__delete__',
        'studentAccessFrom.u1': '__delete__',
        'studentOwnTimes.u1': '__delete__',
        reopenedFor: { remove: 'u1' },
      },
    ]);
    expect(fieldWrites('users/teacher-1/quiz_assignments/s1')).toEqual([
      { reopenedFor: { remove: 'u1' } },
    ]);
    expect(update).toHaveBeenCalledWith('resp-u1', {
      unlocked: false,
      unlockKind: '__delete__',
    });
    expect(update).not.toHaveBeenCalledWith('resp-plain', expect.anything());
    expect(timesDoc('u1')?.data).toEqual({
      studentAccess: { u1: '__delete__' },
      studentAccessFrom: { u1: '__delete__' },
      studentOwnTimes: { u1: '__delete__' },
      reopenedFor: '__delete__',
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('clears a student who was not reopened with a plain field delete', async () => {
    const { result } = renderHook(() =>
      usePeriodAccess(
        { ...session, reopenedFor: ['u2'], studentAccess: { u1: at(9, 0) } },
        collections,
        rosters
      )
    );
    await act(async () => {
      await result.current.setStudentTime('u1', null);
    });
    expect(getDocs).not.toHaveBeenCalled();
    expect(letInWrites()).toEqual({
      'studentAccess.u1': '__delete__',
      'studentAccessFrom.u1': '__delete__',
    });
  });

  it.each([[[] as string[]], [['u1']]])(
    'clearing a Let in keeps the times from Modifications (reopened: %j)',
    async (reopenedFor) => {
      (getDocs as Mock).mockResolvedValue({ docs: [] });
      const { result } = renderHook(() =>
        usePeriodAccess(
          {
            ...session,
            reopenedFor,
            studentAccess: { u1: at(9, 0) },
            studentOwnTimes: { u1: { openAt: at(13, 0) } },
          },
          collections,
          rosters
        )
      );
      await act(async () => {
        await result.current.setStudentTime('u1', null);
      });
      const writes =
        reopenedFor.length > 0
          ? fieldWrites('quiz_sessions/s1')[0]
          : letInWrites();
      expect(writes).toMatchObject({
        'studentAccess.u1': '__delete__',
        'studentAccessFrom.u1': '__delete__',
      });
      expect(writes).not.toHaveProperty(['studentOwnTimes.u1']);
    }
  );

  it('clearing a Let in leaves an own time that has started to the server', async () => {
    const { result } = renderHook(() =>
      usePeriodAccess(
        {
          ...session,
          studentAccess: { u1: at(9, 0) },
          studentOwnTimes: { u1: { openAt: at(8, 20) } },
        },
        collections,
        rosters
      )
    );
    await act(async () => {
      await result.current.setStudentTime('u1', null);
    });
    expect(letInWrites()).toEqual({
      'studentAccess.u1': '__delete__',
      'studentAccessFrom.u1': '__delete__',
    });
  });

  it.each([
    ['own Opens', { openAt: at(9, 0) }],
    ['an own Closes alone', { withClass: true as const }],
  ])('clears %s from Modifications with the pass', async (_n, mark) => {
    const { result } = renderHook(() =>
      usePeriodAccess(
        { ...session, studentOwnTimes: { u1: mark } },
        collections,
        rosters
      )
    );
    await act(async () => {
      await result.current.setStudentTime('u1', null);
    });
    expect(letInWrites()).toEqual({
      'studentAccess.u1': '__delete__',
      'studentAccessFrom.u1': '__delete__',
      'studentOwnTimes.u1': '__delete__',
    });
  });
});
