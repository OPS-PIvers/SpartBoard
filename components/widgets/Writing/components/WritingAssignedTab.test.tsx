import { openAssignedPage } from '@/components/common/library/assigned/assignedPlace';
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassRoster, WritingAssignmentRecord } from '@/types';
import { WritingAssignedTab } from './WritingAssignedTab';
import { WritingAssignedFixture } from './writingAssignedFixture';

type Filter = { field: string; value: unknown };

const heldDocs = vi.hoisted(
  () => new Map<string, { status: string; turnedInAt?: number }>()
);

const calls = vi.hoisted(() => ({
  counts: 0,
  heldReads: 0,
  countGate: null as Promise<void> | null,
}));

const RESPONSES = [
  { classId: 'c1', status: 'draft' },
  { classId: 'c1', status: 'revising' },
  { classId: 'c1', status: 'turned-in' },
  { classId: 'c2', status: 'draft' },
];

vi.mock('@/config/firebase', () => ({ db: {}, functions: {}, auth: {} }));
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  collection: () => ({}),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: (path: string) => {
    if (path.includes('/responses/')) calls.heldReads += 1;
    return path.endsWith('/unreadable')
      ? Promise.reject(new Error('unreadable'))
      : Promise.resolve({ data: () => heldDocs.get(path) });
  },
  onSnapshot: () => () => undefined,
  where: (field: string, _op: string, value: unknown): Filter => ({
    field,
    value,
  }),
  query: (_ref: unknown, ...filters: Filter[]) => filters,
  getCountFromServer: async (filters: Filter[]) => {
    calls.counts += 1;
    await calls.countGate;
    return {
      data: () => ({
        count: RESPONSES.filter((r) =>
          filters.every(({ field, value }) =>
            [value].flat().includes(r[field as keyof typeof r])
          )
        ).length,
      }),
    };
  },
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    featurePermissions: [],
    canAccessFeature: () => true,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn(), rosters: [] }),
}));
vi.mock('@/hooks/useAssignmentClassActions', () => ({
  useAssignmentClassActions: () => ({}),
  restoreRun: vi.fn(),
}));
vi.mock('@/hooks/useSetAssignmentTargets', () => ({
  useSetAssignmentTargets: () => ({ setAssignmentTargets: vi.fn() }),
}));

vi.mock('@/components/assignmentsHub/AssignmentDetailPane', () => ({
  AssignmentDetailPane: ({
    row,
    onEditDone,
  }: {
    row: { id: string; kind: string; className: string };
    onEditDone: () => void;
  }) => <button onClick={onEditDone}>{`editing ${row.kind} ${row.id}`}</button>,
}));

const row = (label: string) => ({
  state: 'open' as const,
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label,
});
const record = {
  id: 's1',
  itemId: 'w1',
  title: 'Essay',
  teacherUid: 't1',
  status: 'active',
  createdAt: Date.now(),
  updatedAt: 1,
  classIds: ['c1', 'c2'],
  periodAccess: { c1: row('Period 1'), c2: row('Period 2') },
} as unknown as WritingAssignmentRecord;

type TabProps = Partial<React.ComponentProps<typeof WritingAssignedTab>>;

const tab = (extra: TabProps = {}) => (
  <WritingAssignedTab
    page
    records={[record]}
    loading={false}
    rosters={[]}
    onMonitor={vi.fn()}
    onResults={vi.fn()}
    onDelete={vi.fn()}
    {...extra}
  />
);

const renderTab = (extra: TabProps = {}) => render(tab(extra));

beforeEach(() => {
  window.localStorage.clear();
  heldDocs.clear();
  calls.counts = 0;
  calls.heldReads = 0;
  calls.countGate = null;
  openAssignedPage('writing', 's1');
});

describe('WritingAssignedTab let in count', () => {
  it('drops a let in student once they submit', async () => {
    const closed = { ...row('Period 1'), state: 'closed', closedAt: 1 };
    const until = Date.now() + 3_600_000;
    const held = {
      ...record,
      classIds: ['c1'],
      periodAccess: { c1: closed },
      passHold: {
        students: {
          a: { from: null, until },
          b: { from: null, until },
          unreadable: { from: null, until },
        },
      },
    } as unknown as WritingAssignmentRecord;
    heldDocs.set('writing_assignment_sessions/s1/responses/a', {
      status: 'turned-in',
      turnedInAt: Date.now(),
    });
    heldDocs.set('writing_assignment_sessions/s1/responses/b', {
      status: 'revising',
      turnedInAt: Date.now(),
    });
    renderTab({ records: [held] });
    expect(await screen.findByText('2 let in')).toBeInTheDocument();
  });
});

describe('WritingAssignedTab counts', () => {
  it('counts only submitted work, for each class', async () => {
    renderTab();
    expect(await screen.findByText('Open · 1 submitted')).toBeInTheDocument();
    expect(screen.getByText('Open · 0 submitted')).toBeInTheDocument();
  });
});

describe('WritingAssignedTab search', () => {
  it('uses a hint that fits its column, and gives it the clear button room', () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Assigned' }));
    const box = screen.getByRole('searchbox');
    expect(box).toHaveAttribute('placeholder', 'Search assignments');
    const empty = box.style.paddingRight;
    fireEvent.change(box, { target: { value: 'es' } });
    expect(box.style.paddingRight).not.toBe(empty);
  });
});

describe('WritingAssignedTab monitor', () => {
  it('opens the monitor on the class of the row it was selected on', () => {
    const onMonitor = vi.fn();
    renderTab({ onMonitor });
    fireEvent.click(screen.getByRole('button', { name: 'Monitor, Period 2' }));
    expect(onMonitor).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's1' }),
      'c2'
    );
  });
});

describe('WritingAssignedTab skipped students', () => {
  it('leaves a skipped student out of the class total', async () => {
    const access = { ...row('Period 5'), rosterId: 'p5' };
    const student = (id: string) => ({
      id,
      firstName: id,
      lastName: 'Test',
      pin: '01',
      classLinkSourcedId: id,
    });
    const rosters = [
      { id: 'p5', name: 'Period 5', students: ['a', 'b', 'c'].map(student) },
    ] as unknown as ClassRoster[];
    const skipping = {
      ...record,
      id: 's5',
      classIds: ['c5'],
      rosterIds: ['p5'],
      periodAccess: { c5: access },
      excludedTargets: [{ kind: 'classlink', sourcedId: 'c' }],
    } as unknown as WritingAssignmentRecord;
    openAssignedPage('writing', 's5');
    renderTab({ records: [skipping], rosters });
    expect(await screen.findByText(/ of 2 submitted$/)).toBeInTheDocument();
  });
});

describe('WritingAssignedTab settings', () => {
  it('opens the shared assignment editor from the menu', async () => {
    renderTab();
    fireEvent.click(
      await screen.findByRole('button', { name: /more|options/i })
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Settings' }));
    fireEvent.click(
      await screen.findByText('editing writing s1', {}, { timeout: 5000 })
    );
    expect(screen.queryByText('editing writing s1')).toBeNull();
  });
});

describe('WritingAssignedTab old list monitor', () => {
  it('opens the monitor on the current class from a row for several classes', () => {
    const onMonitor = vi.fn();
    renderTab({
      page: false,
      onMonitor,
      records: [
        {
          ...record,
          periodAccess: {
            c1: { ...row('Period 1'), state: 'closed', closedAt: 1 },
            c2: row('Period 2'),
          },
        } as unknown as WritingAssignmentRecord,
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Monitor' }));
    expect(onMonitor).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's1' }),
      'c2'
    );
  });
});

describe('WritingAssignedTab in a hidden browser tab', () => {
  const SECOND = 1_000;
  const MINUTE = 60 * SECOND;
  const COUNTS_PER_CLASS = 3;
  const ONE_RECORD = 2 * COUNTS_PER_CLASS;
  const flush = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  const wait = async (ms: number) => {
    await flush();
    for (let passed = 0; passed < ms; passed += SECOND)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SECOND);
      });
  };
  const setVisible = async (visible: boolean) => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(
      visible ? 'visible' : 'hidden'
    );
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
    });
  };
  const withHeld = (...uids: string[]) => {
    const now = Date.now();
    return {
      ...record,
      periodAccess: {
        c1: { ...row('Period 1'), state: 'closed', closedAt: 1 },
      },
      passHold: {
        students: Object.fromEntries(
          uids.map((uid) => [uid, { from: null, until: now + 60 * MINUTE }])
        ),
      },
    } as unknown as WritingAssignmentRecord;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-05T09:00:00Z'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('recounts every minute while visible', async () => {
    renderTab();
    await flush();
    expect(calls.counts).toBe(ONE_RECORD);
    await wait(3 * MINUTE);
    expect(calls.counts).toBe(4 * ONE_RECORD);
  });

  it('makes no counts over 10 hidden minutes with 5 assignments of 5 classes', async () => {
    const records = Array.from({ length: 5 }, (_, i) => ({
      ...record,
      id: `s${i + 1}`,
      periodAccess: Object.fromEntries(
        Array.from({ length: 5 }, (_c, c) => [
          `c${c + 1}`,
          row(`Period ${c + 1}`),
        ])
      ),
    }));
    renderTab({ records });
    await flush();
    expect(calls.counts).toBe(5 * 5 * COUNTS_PER_CLASS);
    await setVisible(false);
    calls.counts = 0;
    await wait(10 * MINUTE);
    expect(calls.counts).toBe(0);
  });

  it('recounts once on return after more than a minute, then each minute', async () => {
    renderTab();
    await flush();
    await setVisible(false);
    await wait(5 * MINUTE);
    expect(calls.counts).toBe(ONE_RECORD);
    await setVisible(true);
    expect(calls.counts).toBe(2 * ONE_RECORD);
    await wait(59 * SECOND);
    expect(calls.counts).toBe(2 * ONE_RECORD);
    await wait(SECOND);
    expect(calls.counts).toBe(3 * ONE_RECORD);
  });

  it('does not recount on quick flips inside a minute', async () => {
    renderTab();
    await flush();
    for (let i = 0; i < 5; i++) {
      await setVisible(false);
      await wait(5 * SECOND);
      await setVisible(true);
      await wait(5 * SECOND);
    }
    expect(calls.counts).toBe(ONE_RECORD);
  });

  it('counts an assignment that arrived while hidden once the teacher returns', async () => {
    const view = renderTab();
    await flush();
    await setVisible(false);
    const arrived = { ...record, id: 's2' };
    view.rerender(tab({ records: [record, arrived] }));
    await wait(10 * SECOND);
    expect(calls.counts).toBe(ONE_RECORD);
    await setVisible(true);
    expect(calls.counts).toBe(2 * ONE_RECORD);
  });

  it('keeps the old numbers on screen while it recounts', async () => {
    renderTab();
    await flush();
    expect(screen.getByText('Open · 1 submitted')).toBeInTheDocument();
    await setVisible(false);
    await wait(5 * MINUTE);
    let release: () => void = () => undefined;
    calls.countGate = new Promise((resolve) => {
      release = resolve;
    });
    await setVisible(true);
    expect(calls.counts).toBe(2 * ONE_RECORD);
    expect(screen.getByText('Open · 1 submitted')).toBeInTheDocument();
    release();
    await flush();
    expect(screen.getByText('Open · 1 submitted')).toBeInTheDocument();
  });

  it('makes no calls with fixture data, hidden or back', async () => {
    render(
      <WritingAssignedFixture.Provider value={{ counts: {}, grading: {} }}>
        {tab({ records: [withHeld('a')] })}
      </WritingAssignedFixture.Provider>
    );
    await wait(2 * MINUTE);
    await setVisible(false);
    await wait(5 * MINUTE);
    await setVisible(true);
    expect(calls).toMatchObject({ counts: 0, heldReads: 0 });
  });

  it('reads let in students each minute only while visible', async () => {
    const records = [withHeld('a', 'b')];
    renderTab({ records });
    await flush();
    expect(calls.heldReads).toBe(2);
    await wait(MINUTE);
    expect(calls.heldReads).toBe(4);
    await setVisible(false);
    await wait(10 * MINUTE);
    expect(calls.heldReads).toBe(4);
    await setVisible(true);
    expect(calls.heldReads).toBe(6);
    await setVisible(false);
    await wait(5 * SECOND);
    await setVisible(true);
    expect(calls.heldReads).toBe(6);
  });

  it('reads a student let in while hidden once the teacher returns', async () => {
    const view = renderTab({ records: [withHeld('a')] });
    await flush();
    await setVisible(false);
    view.rerender(tab({ records: [withHeld('a', 'b')] }));
    await wait(5 * SECOND);
    expect(calls.heldReads).toBe(1);
    await setVisible(true);
    expect(calls.heldReads).toBe(3);
  });
});
