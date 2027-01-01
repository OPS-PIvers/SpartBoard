import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { PeriodAccess } from '@/types';
import {
  restoreRun,
  useAssignmentClassActions,
  type AssignmentLifecycle,
  type AssignmentRun,
} from '@/hooks/useAssignmentClassActions';

const store = vi.hoisted(() => ({
  doc: null as Record<string, unknown> | null,
  writes: [] as Array<[string, Record<string, unknown>]>,
  times: [] as Array<{ id: string; data: () => unknown }>,
  periodArgs: [] as unknown[],
}));

const periods = vi.hoisted(() => ({
  startPeriod: vi.fn(() => Promise.resolve([])),
  reopenPeriod: vi.fn(() => Promise.resolve([])),
  pausePeriod: vi.fn(() => Promise.resolve()),
  closePeriod: vi.fn((_key: string, _at?: number) => Promise.resolve()),
  closeAllPeriods: vi.fn(() => Promise.resolve()),
  closePeriods: vi.fn(),
}));
periods.closePeriods.mockImplementation(
  async (keys: readonly string[], at?: number) => {
    for (const k of keys) await periods.closePeriod(k, at);
  }
);
vi.mock('@/hooks/usePeriodAccess', () => ({
  usePeriodAccess: (...args: unknown[]) => {
    store.periodArgs = args;
    return periods;
  },
}));
vi.mock('firebase/firestore', () => {
  class FieldPath {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  }
  const apply = (path: string, fields: Record<string, unknown>) => {
    store.writes.push([path, fields]);
    if (!store.doc || !path.startsWith('users/')) return;
    for (const [k, v] of Object.entries(fields)) {
      const segs = k.split('.');
      if (segs[0] === 'periodAccess') {
        const pa = store.doc.periodAccess as Record<
          string,
          Record<string, unknown>
        >;
        pa[segs[1]] = { ...pa[segs[1]], [segs[2]]: v };
      } else store.doc[k] = v;
    }
  };
  return {
    FieldPath,
    collection: (...segs: string[]) => segs.join('/'),
    doc: (_db: unknown, ...segs: string[]) => segs.join('/'),
    getDocs: vi.fn(() => Promise.resolve({ docs: store.times })),
    getDoc: vi.fn(() =>
      Promise.resolve({
        data: () => (store.doc ? structuredClone(store.doc) : undefined),
      })
    ),
    updateDoc: vi.fn((path: string, fields: Record<string, unknown>) => {
      apply(path, fields);
      return Promise.resolve();
    }),
    writeBatch: () => {
      const ops: Array<[string, Record<string, unknown>]> = [];
      return {
        update: (p: string, ...args: unknown[]) => {
          if (!(args[0] instanceof FieldPath))
            return ops.push([p, args[0] as Record<string, unknown>]);
          const out: Record<string, unknown> = {};
          for (let i = 0; i < args.length; i += 2)
            out[(args[i] as FieldPath).segments.join('.')] = args[i + 1];
          return ops.push([p, out]);
        },
        commit: () => {
          for (const [p, f] of ops) apply(p, f);
          return Promise.resolve();
        },
      };
    },
    runTransaction: async (
      _db: unknown,
      fn: (tx: {
        get: (p: string) => Promise<{ data: () => unknown }>;
        update: (p: string, ...args: unknown[]) => void;
      }) => Promise<unknown>
    ) => {
      const ops: Array<[string, Record<string, unknown>]> = [];
      const result = await fn({
        get: () =>
          Promise.resolve({
            data: () => (store.doc ? structuredClone(store.doc) : undefined),
          }),
        update: (p, ...args) => {
          const out: Record<string, unknown> = {};
          for (let i = 0; i < args.length; i += 2)
            out[(args[i] as FieldPath).segments.join('.')] = args[i + 1];
          ops.push([p, out]);
        },
      });
      for (const [p, f] of ops) apply(p, f);
      return result;
    },
  };
});
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 't1' }, canAccessFeature: () => true }),
}));

const row = (over: Partial<PeriodAccess> = {}): PeriodAccess => ({
  state: 'open',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label: 'P',
  ...over,
});

const COLLECTIONS = {
  sessionCollection: 'mini_app_sessions',
  assignmentCollection: 'miniapp_assignments',
  refreshIdle: false,
};

const lifecycleOf = (over: Partial<AssignmentLifecycle> = {}) => ({
  end: vi.fn((): Promise<void> => {
    if (store.doc) store.doc.status = 'archived';
    return Promise.resolve();
  }),
  reopen: vi.fn((): Promise<void> => {
    if (store.doc) store.doc.status = 'active';
    return Promise.resolve();
  }),
  turnInClass: vi.fn(() => Promise.resolve()),
  turnInDelayMs: 1000,
  ...over,
});

const setup = (run: AssignmentRun, lifecycle: AssignmentLifecycle) => {
  store.doc = structuredClone(run) as unknown as Record<string, unknown>;
  return renderHook(() =>
    useAssignmentClassActions(run, COLLECTIONS, lifecycle, [])
  ).result;
};

const run = (over: Partial<AssignmentRun> = {}): AssignmentRun => ({
  id: 'a1',
  sessionId: 's9',
  teacherUid: 't1',
  status: 'active',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  store.writes = [];
});
afterEach(() => vi.useRealTimers());

describe('useAssignmentClassActions', () => {
  it('writes the session by its own id and the assignment by the assignment id', async () => {
    const x = setup(
      run({ periodAccess: { c1: row(), c2: row() } }),
      lifecycleOf()
    );
    await act(() => x.current.closeClass('c1'));
    expect(store.writes.map(([p]) => p)).toEqual([
      'mini_app_sessions/s9',
      'users/t1/miniapp_assignments/a1',
    ]);
    expect(store.periodArgs[0]).toMatchObject({ id: 's9' });
    expect(store.periodArgs[1]).toMatchObject({
      sessionCollection: 'mini_app_sessions',
      assignmentId: 'a1',
      refreshIdle: false,
    });
  });

  it('closing a paused class keeps when its pause began', async () => {
    const x = setup(
      run({
        periodAccess: {
          c1: row({ state: 'paused', pausedAt: 5 }),
          c2: row(),
        },
      }),
      lifecycleOf()
    );
    await act(() => x.current.closeClass('c1'));
    expect(store.writes).toHaveLength(2);
    for (const [, fields] of store.writes) {
      expect(fields['periodAccess.c1.pausedAt']).toBe(5);
      expect(fields['periodAccess.c1.closedAt']).toBeGreaterThan(5);
    }
  });

  it('turns the last class in after End when End does not turn work in', async () => {
    vi.useFakeTimers();
    const lifecycle = lifecycleOf();
    const x = setup(
      run({
        periodAccess: { c1: row(), c2: row({ state: 'closed', closedAt: 5 }) },
      }),
      lifecycle
    );
    await act(() => x.current.closeClass('c1'));
    expect(lifecycle.end).toHaveBeenCalledWith('a1');
    vi.advanceTimersByTime(1000);
    expect(lifecycle.turnInClass).toHaveBeenCalledWith(
      's9',
      'c1',
      expect.any(Number)
    );
  });

  it('leaves the last class to End when End turns work in', async () => {
    vi.useFakeTimers();
    const lifecycle = lifecycleOf({ endTurnsIn: true });
    const x = setup(run({ periodAccess: { c1: row() } }), lifecycle);
    await act(() => x.current.closeClass('c1'));
    vi.advanceTimersByTime(1000);
    expect(lifecycle.end).toHaveBeenCalledTimes(1);
    expect(lifecycle.turnInClass).not.toHaveBeenCalled();
  });

  it("reads the kind's own ended spelling and does not end twice", async () => {
    const lifecycle = lifecycleOf();
    const x = setup(
      run({
        status: 'archived',
        periodAccess: { c1: row({ state: 'closed', closedAt: 5 }) },
      }),
      lifecycle
    );
    await act(() => x.current.closeAll());
    expect(lifecycle.end).not.toHaveBeenCalled();
  });

  it('takes a custom isEnded', async () => {
    const lifecycle = lifecycleOf({ isEnded: () => true });
    const x = setup(run({ periodAccess: { c1: row() } }), lifecycle);
    await act(() => x.current.closeAll());
    expect(lifecycle.end).not.toHaveBeenCalled();
  });

  it('opening a class of an ended run reopens it without a resume', async () => {
    const lifecycle = lifecycleOf();
    const x = setup(
      run({
        status: 'archived',
        periodAccess: { c1: row({ state: 'closed', closedAt: 5 }) },
      }),
      lifecycle
    );
    await act(() => x.current.reopenClass('c1'));
    expect(periods.reopenPeriod).toHaveBeenCalledWith('c1');
    expect(lifecycle.reopen).toHaveBeenCalledWith('a1');
  });

  it('a single-line pause throws when the kind has no whole-run pause', async () => {
    const x = setup(run(), lifecycleOf());
    await expect(x.current.pauseClass(null)).rejects.toThrow(
      'This assignment cannot be paused.'
    );
  });

  it('a single-line Close marks closedAt and ends the run', async () => {
    const lifecycle = lifecycleOf();
    const x = setup(run(), lifecycle);
    await act(() => x.current.closeClass(null));
    expect(store.doc?.closedAt).toEqual(expect.any(Number));
    expect(lifecycle.end).toHaveBeenCalledWith('a1');
  });

  it('clears Done and close marks when it reopens an ended run', async () => {
    const x = setup(
      run({
        status: 'inactive',
        doneAt: 7,
        periodAccess: { c1: row({ state: 'closed', closedAt: 5 }) },
      }),
      lifecycleOf()
    );
    await act(() => x.current.reopenClass('c1'));
    expect(store.doc).toMatchObject({ doneAt: null, closedAt: null });
  });

  it('Close for all classes turns in each closed class when End does not', async () => {
    vi.useFakeTimers();
    const lifecycle = lifecycleOf();
    periods.closeAllPeriods.mockImplementationOnce(() => {
      const pa = store.doc?.periodAccess as Record<
        string,
        Record<string, unknown>
      >;
      for (const k of Object.keys(pa))
        pa[k] = { ...pa[k], state: 'closed', closedAt: 9 };
      return Promise.resolve();
    });
    const x = setup(run({ periodAccess: { c1: row(), c2: row() } }), lifecycle);
    await act(() => x.current.closeAll());
    vi.advanceTimersByTime(1000);
    expect(lifecycle.end).toHaveBeenCalledTimes(1);
    expect(lifecycle.turnInClass).toHaveBeenCalledWith('s9', 'c1', 9);
    expect(lifecycle.turnInClass).toHaveBeenCalledWith('s9', 'c2', 9);
  });

  it('Move to Finished leaves the turn-in to End when End turns work in', async () => {
    vi.useFakeTimers();
    const lifecycle = lifecycleOf({ endTurnsIn: true });
    const x = setup(
      run({ periodAccess: { c1: row({ state: 'closed', closedAt: 9 }) } }),
      lifecycle
    );
    await act(() => x.current.moveToDone());
    vi.advanceTimersByTime(1000);
    expect(lifecycle.turnInClass).not.toHaveBeenCalled();
  });

  it('hands a cleared single-line window to the kind so student pointers follow', async () => {
    const onWindowCleared = vi.fn(() => Promise.resolve());
    const x = setup(
      run({ status: 'inactive', closedAt: 5, closeAt: 10 }),
      lifecycleOf({ onWindowCleared })
    );
    await act(() => x.current.reopenClass(null));
    expect(onWindowCleared).toHaveBeenCalledWith('a1', { closeAt: null });
  });

  it('reopening one class clears a run-wide close that has passed', async () => {
    const onWindowCleared = vi.fn(() => Promise.resolve());
    const x = setup(
      run({
        closeAt: 10,
        periodAccess: {
          c1: row({ state: 'closed', closedAt: 9 }),
          c2: row({ state: 'closed', closedAt: 9 }),
        },
      }),
      lifecycleOf({ onWindowCleared })
    );
    await act(() => x.current.reopenClass('c1'));
    expect(store.doc?.closeAt).toBeNull();
    expect(onWindowCleared).toHaveBeenCalledWith('a1', { closeAt: null });
  });

  it('reopening one class keeps the passed close on other classes still open', async () => {
    const x = setup(
      run({
        closeAt: 10,
        periodAccess: {
          c1: row({ state: 'closed', closedAt: 9 }),
          c2: row({ state: 'open' }),
          c3: row({ state: 'open', closeAt: 99 }),
        },
      }),
      lifecycleOf({})
    );
    await act(() => x.current.reopenClass('c1'));
    const pa = store.doc?.periodAccess as Record<string, PeriodAccess>;
    expect(store.doc?.closeAt).toBeNull();
    expect(pa.c2.closeAt).toBe(10);
    expect(pa.c3.closeAt).toBe(99);
    expect(pa.c1.closeAt).toBeNull();
  });

  it('stamps when a single line is opened, so a class left open is measured from it', async () => {
    const x = setup(run({ status: 'inactive', closedAt: 5 }), lifecycleOf({}));
    await act(() => x.current.reopenClass(null));
    expect(store.doc?.openedAt).toEqual(expect.any(Number));
  });

  it('tells the kind which class opened or reopened', async () => {
    const onClassOpened = vi.fn(() => Promise.resolve());
    const x = setup(
      run({
        periodAccess: {
          c1: row({ state: 'closed', closedAt: 9 }),
          c2: row(),
        },
      }),
      lifecycleOf({ onClassOpened })
    );
    await act(() => x.current.reopenClass('c1'));
    await act(() => x.current.openClass('c2'));
    expect(onClassOpened.mock.calls).toEqual([
      ['a1', 'c1'],
      ['a1', 'c2'],
    ]);
  });
});

describe('restoreRun', () => {
  it('resumes only after the reopen has finished, so a resume read sees it', async () => {
    store.doc = { status: 'archived' };
    const seen: string[] = [];
    const lifecycle = lifecycleOf({
      reopen: vi.fn(async () => {
        await Promise.resolve();
        if (store.doc) store.doc.status = 'active';
        seen.push('reopen');
      }),
      resume: vi.fn(() => {
        seen.push(`resume:${String(store.doc?.status)}`);
        return Promise.resolve();
      }),
    });
    await restoreRun(run({ status: 'active' }), 't1', COLLECTIONS, lifecycle);
    expect(seen).toEqual(['reopen', 'resume:active']);
  });

  it('does not resume a run that was paused or ended', async () => {
    store.doc = { status: 'archived' };
    const resume = vi.fn(() => Promise.resolve());
    const lifecycle = lifecycleOf({ resume });
    await restoreRun(run({ status: 'paused' }), 't1', COLLECTIONS, lifecycle);
    await restoreRun(run({ status: 'archived' }), 't1', COLLECTIONS, lifecycle);
    expect(resume).not.toHaveBeenCalled();
  });
});

describe('closing the last class with a later own Opens', () => {
  it.each(['open', 'paused'] as const)(
    'holds a run whose class is %s instead of ending it',
    async (state) => {
      const openAt = Date.now() + 3_600_000;
      const until = openAt + 24 * 3_600_000;
      const onHeld = vi.fn();
      const lifecycle = lifecycleOf({ keepLiveForPasses: true, onHeld });
      const own = {
        ...run({ periodAccess: { c1: row({ state }) } }),
        studentOwnTimes: { s1: { openAt } },
        ownTimesByStudentUid: { s1: { openAt, classId: 'c1' } },
      };
      const x = setup(own, lifecycle);
      await act(() => x.current.closeClass('c1'));
      const hold = { until, students: { s1: { from: openAt, until } } };
      expect(onHeld).toHaveBeenCalledWith(hold, 'c1');
      expect(store.doc?.passHold).toEqual(hold);
      expect(lifecycle.end).not.toHaveBeenCalled();
      await act(() => x.current.closeAll());
      expect(onHeld).toHaveBeenLastCalledWith(hold, null);
      expect(lifecycle.end).not.toHaveBeenCalled();
    }
  );

  it('names no student on a session that hides times', async () => {
    const until = Date.now() + 3_600_000;
    store.times = [
      { id: 's1', data: () => ({ studentAccess: { s1: until } }) },
    ];
    const own = {
      ...run({ periodAccess: { c1: row() } }),
      studentTimesHidden: true,
    };
    const x = setup(own, lifecycleOf({ keepLiveForPasses: true }));
    await act(() => x.current.closeClass('c1'));
    store.times = [];
    const holds = store.writes.map(([path, w]) => [path, w.passHold]);
    expect(holds).toEqual([
      [expect.stringMatching(/_sessions\//), { until }],
      [
        expect.stringMatching(/^users\//),
        { until, students: { s1: { from: null, until } } },
      ],
    ]);
  });
});

describe('useAssignmentClassActions with a server writer (Writing)', () => {
  const HELD = { until: 9e12, students: { s1: { from: null, until: 9e12 } } };
  const sent: Array<[string, unknown]> = [];
  const writer = {
    commit: vi.fn((_id: string, patch: unknown) => {
      sent.push(['commit', patch]);
      return Promise.resolve();
    }),
    mark: vi.fn((_id: string, marks: unknown) => {
      sent.push(['mark', marks]);
      return Promise.resolve();
    }),
    clearWindow: vi.fn((_id: string, patch: unknown) => {
      sent.push(['clearWindow', patch]);
      return Promise.resolve();
    }),
    closeClass: vi.fn(
      (_id: string, key: string, _closedAt: number, hold: boolean) => {
        sent.push(['closeClass', { key, hold }]);
        return Promise.resolve(hold ? HELD : null);
      }
    ),
    passes: vi.fn(() => Promise.resolve()),
    endOrHold: vi.fn((id: string) => {
      sent.push(['endOrHold', id]);
      return Promise.resolve(HELD);
    }),
    restore: vi.fn(() => Promise.resolve()),
  };
  const WRITER_COLLECTIONS = {
    sessionCollection: 'writing_assignment_sessions',
    assignmentCollection: 'writing_assignment_records',
    refreshIdle: false,
    writer,
  };
  const writingLifecycle = () =>
    lifecycleOf({
      isEnded: (a) => a.status === 'ended',
      reopenClearsMarks: true,
      turnInClass: undefined,
      end: vi.fn((): Promise<void> => {
        sent.push(['end', null]);
        if (store.doc) store.doc.status = 'ended';
        return Promise.resolve();
      }),
      reopen: vi.fn((): Promise<void> => {
        sent.push(['reopen', null]);
        if (store.doc) store.doc.status = 'active';
        return Promise.resolve();
      }),
    });
  const setupWriter = (r: AssignmentRun, lifecycle: AssignmentLifecycle) => {
    store.doc = structuredClone(r) as unknown as Record<string, unknown>;
    return renderHook(() =>
      useAssignmentClassActions(r, WRITER_COLLECTIONS, lifecycle, [])
    ).result;
  };
  const noDirectWrites = () => expect(store.writes).toEqual([]);

  beforeEach(() => {
    sent.length = 0;
  });

  it('sends period rows through the writer', () => {
    setupWriter(run({ periodAccess: { c1: row() } }), writingLifecycle());
    const opts = store.periodArgs[1] as {
      commit?: (p: unknown) => Promise<void>;
    };
    expect(typeof opts.commit).toBe('function');
    void opts.commit?.({ periodAccess: { c1: { state: 'paused' } } });
    expect(writer.commit).toHaveBeenCalledWith('a1', {
      periodAccess: { c1: { state: 'paused' } },
    });
  });

  it('closes one class through the writer, which ends the run on the last one', async () => {
    const lifecycle = writingLifecycle();
    const x = setupWriter(
      run({ periodAccess: { c1: row(), c2: row({ state: 'closed' }) } }),
      lifecycle
    );
    await act(() => x.current.closeClass('c1'));
    expect(sent).toEqual([['closeClass', { key: 'c1', hold: false }]]);
    expect(lifecycle.end).not.toHaveBeenCalled();
    noDirectWrites();
  });

  it('asks the server to hold the run for passes, and reports the hold', async () => {
    const onHeld = vi.fn();
    const x = setupWriter(
      run({ periodAccess: { c1: row(), c2: row({ state: 'closed' }) } }),
      { ...writingLifecycle(), keepLiveForPasses: true, onHeld }
    );
    await act(() => x.current.closeClass('c1'));
    expect(sent).toEqual([['closeClass', { key: 'c1', hold: true }]]);
    expect(onHeld).toHaveBeenCalledWith(HELD, 'c1');
    sent.length = 0;
    await act(() => x.current.closeAll());
    expect(sent).toEqual([['endOrHold', 'a1']]);
    expect(onHeld).toHaveBeenLastCalledWith(HELD, null);
    noDirectWrites();
  });

  it('a single line Close marks and ends; Open clears a passed close', async () => {
    const onWindowCleared = vi.fn(() => Promise.resolve());
    const x = setupWriter(run({ closeAt: 10 }), {
      ...writingLifecycle(),
      onWindowCleared,
    });
    await act(() => x.current.closeClass(null));
    expect(sent).toEqual([
      ['mark', { closedAt: expect.any(Number) }],
      ['end', null],
    ]);
    sent.length = 0;
    await act(() => x.current.openClass(null));
    expect(sent).toEqual([
      ['clearWindow', { closeAt: null }],
      ['reopen', null],
    ]);
    expect(onWindowCleared).toHaveBeenCalledWith('a1', { closeAt: null });
    noDirectWrites();
  });

  it('Move to Finished closes the classes, marks Done and ends', async () => {
    const x = setupWriter(
      run({ periodAccess: { c1: row(), c2: row({ closedAt: 3 }) } }),
      writingLifecycle()
    );
    await act(() => x.current.moveToDone());
    expect(periods.closeAllPeriods).toHaveBeenCalled();
    expect(sent).toEqual([
      ['mark', { doneAt: expect.any(Number) }],
      ['end', null],
    ]);
    noDirectWrites();
  });

  it('a single line cannot be paused', async () => {
    const x = setupWriter(run(), writingLifecycle());
    await expect(x.current.pauseClass(null)).rejects.toThrow(
      'cannot be paused'
    );
  });

  it('refuses anyone but the assigning teacher', async () => {
    const x = setupWriter(run({ teacherUid: 'other' }), writingLifecycle());
    await expect(x.current.closeAll()).rejects.toThrow(
      'Only the assigning teacher'
    );
    expect(sent).toEqual([]);
  });

  it('Undo goes through the writer', async () => {
    const prev = run({ status: 'ended', periodAccess: { c1: row() } });
    await restoreRun(prev, 't1', WRITER_COLLECTIONS, writingLifecycle());
    expect(writer.restore).toHaveBeenCalledWith(prev, true);
    noDirectWrites();
  });
});
