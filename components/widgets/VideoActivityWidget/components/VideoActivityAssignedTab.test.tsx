import { openAssignedPage } from '@/components/common/library/assigned/assignedPlace';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { VideoActivityAssignment } from '@/types';
import { endKeptListeners } from '@/utils/keptListeners';
import type { AssignedRowProps } from '@/components/common/library/assigned';
import { VideoActivityAssignedTab } from './VideoActivityAssignedTab';
import type { VideoActivityLifecycle } from '../videoActivityLifecycle';

interface Store {
  responses: Record<string, Array<Record<string, unknown>>>;
  sessions: Record<string, Record<string, unknown>>;
  toasts: Array<[string, string]>;
}
const store: Store = vi.hoisted((): Store => ({
  responses: {},
  sessions: {},
  toasts: [],
}));

const actions = vi.hoisted(() => ({
  openClass: vi.fn(() => Promise.resolve([])),
  pauseClass: vi.fn(() => Promise.resolve()),
  closeClass: vi.fn(() => Promise.resolve()),
  reopenClass: vi.fn(() => Promise.resolve([])),
  closeAll: vi.fn(() => Promise.resolve()),
  moveToDone: vi.fn(() => Promise.resolve()),
}));

const turnIn = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('../videoClassTurnIn', () => ({ finalizeRunVideoResponses: turnIn }));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  FieldPath: class {},
  collection: (_db: unknown, ...segs: string[]) => segs.join('/'),
  doc: (_db: unknown, ...segs: string[]) => segs.join('/'),
  getDoc: (path: string) => {
    const segs = path.split('/');
    const data = store.sessions[segs[0] === 'users' ? segs[3] : segs[1]];
    return Promise.resolve({ exists: () => !!data, data: () => data });
  },
  onSnapshot: (path: string, next: (s: unknown) => void) => {
    const id = path.split('/')[1];
    next({
      docs: (store.responses[id] ?? []).map((r) => ({ data: () => r })),
    });
    return () => undefined;
  },
  updateDoc: vi.fn(() => Promise.resolve()),
  writeBatch: () => ({ update: vi.fn(), commit: () => Promise.resolve() }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    featurePermissions: [],
    canAccessFeature: () => false,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    addToast: (msg: string, tone: string) => store.toasts.push([msg, tone]),
  }),
}));
vi.mock('@/hooks/useAssignmentClassActions', () => ({
  useAssignmentClassActions: () => actions,
}));
vi.mock('@/components/common/library/assigned', async (orig) => {
  const real =
    await orig<typeof import('@/components/common/library/assigned')>();
  return {
    ...real,
    AssignedRow: (p: AssignedRowProps) => (
      <div data-testid={`row-${p.title}`}>
        {p.mainLabel && <button onClick={p.onMain}>{p.mainLabel}</button>}
        <button onClick={() => p.onClassAction('close', null)}>
          panel:Close
        </button>
        {p.menuActions.map((m) => (
          <button key={m.id} onClick={() => void m.onClick()}>
            menu:{m.label}
          </button>
        ))}
      </div>
    ),
  };
});

const lifecycle = {} as VideoActivityLifecycle;
const NOW = Date.now();

const base = (
  over: Partial<VideoActivityAssignment> & Record<string, unknown>
): VideoActivityAssignment =>
  ({
    activityId: 'act',
    activityTitle: 'Cells',
    activityDriveFileId: 'f',
    teacherUid: 't1',
    status: 'active',
    createdAt: NOW - 86_400_000,
    updatedAt: NOW,
    ...over,
  }) as VideoActivityAssignment;

const handlers = () => ({
  onMonitor: vi.fn(),
  onResults: vi.fn(),
  onPublish: vi.fn(),
  onCopyLink: vi.fn(),
  menu: vi.fn(() => [
    { id: 'copy-url', label: 'Copy link', onClick: vi.fn() },
    { id: 'pause-resume', label: 'Pause', onClick: vi.fn() },
    { id: 'deactivate', label: 'End assignment', onClick: vi.fn() },
    { id: 'share-with-peers', label: 'Share with peers', onClick: vi.fn() },
    { id: 'reactivate', label: 'Reactivate', onClick: vi.fn() },
    { id: 'settings', label: 'Settings', onClick: vi.fn() },
    { id: 'results', label: 'Results', onClick: vi.fn() },
    { id: 'publish-scores', label: 'Publish scores', onClick: vi.fn() },
    { id: 'unpublish-scores', label: 'Unpublish scores', onClick: vi.fn() },
    { id: 'delete', label: 'Delete', destructive: true, onClick: vi.fn() },
  ]),
});

const renderTab = (assignments: VideoActivityAssignment[], h = handlers()) => {
  render(
    <VideoActivityAssignedTab
      assignments={assignments}
      loading={false}
      rosters={[]}
      lifecycle={lifecycle}
      emptyTitle="Nothing active"
      emptySub="Assign a video activity from the Library."
      {...h}
    />
  );
  return h;
};

beforeEach(() => {
  endKeptListeners();
  store.responses = {};
  store.sessions = {};
  store.toasts = [];
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe('VideoActivityAssignedTab', () => {
  it('shows the empty state with no assignments', () => {
    renderTab([]);
    expect(screen.getByText('Nothing active')).toBeTruthy();
  });

  const menuOf = (title: string) =>
    [...screen.getByTestId(`row-${title}`).querySelectorAll('button')]
      .map((b) => b.textContent ?? '')
      .filter((t) => t.startsWith('menu:'))
      .map((t) => t.slice(5));

  it('names the class, not the timed video name, under an open run', () => {
    render(
      <VideoActivityAssignedTab
        assignments={[
          base({
            id: 'a1',
            className: 'Cells - Dec 24, 7:14 AM',
            periodNames: ['Period 2'],
            sessionSettings: {
              autoPlay: false,
              requireCorrectAnswer: false,
              allowSkipping: false,
            },
          }),
        ]}
        loading={false}
        rosters={[]}
        lifecycle={lifecycle}
        emptyTitle="Nothing active"
        emptySub="Assign a video activity from the Library."
        page
        {...handlers()}
      />
    );
    expect(screen.getAllByText(/Open in Period 2/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/7:14/)).toBeNull();
  });

  it('an open row menu holds whole-assignment items only', () => {
    renderTab([base({ id: 'a1' })]);
    expect(menuOf('Cells')).toEqual([
      'Copy link',
      'Settings',
      'Move to Finished',
      'Delete',
    ]);
    fireEvent.click(screen.getByText('panel:Close'));
    expect(actions.closeAll).toHaveBeenCalled();
  });

  it('opens the monitor on the class of the row it was selected on', () => {
    openAssignedPage('video-activity', 'a1');
    const h = handlers();
    const open = (label: string) => ({
      state: 'open' as const,
      openAt: null,
      closeAt: null,
      bellPeriodId: null,
      verified: true,
      label,
    });
    render(
      <VideoActivityAssignedTab
        assignments={[
          base({
            id: 'a1',
            periodAccess: { p1: open('P1'), p2: open('P2') },
            sessionSettings: {
              autoPlay: false,
              requireCorrectAnswer: false,
              allowSkipping: false,
            },
          }),
        ]}
        loading={false}
        rosters={[]}
        lifecycle={lifecycle}
        emptyTitle="Nothing active"
        emptySub="Assign a video activity from the Library."
        page
        {...h}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Monitor, P2' }));
    expect(h.onMonitor).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a1' }),
      'p2'
    );
  });

  it('an all-closed row drops links and settings and offers one publish item', () => {
    store.responses.a1 = [{ completedAt: NOW - 5000 }];
    renderTab([
      base({
        id: 'a1',
        status: 'inactive',
        closedAt: NOW - 1000,
      }),
    ]);
    expect(menuOf('Cells')).toEqual([
      'Publish scores',
      'Reopen',
      'Move to Finished',
      'Delete',
    ]);
  });

  it('never offers Pause or Reopen on a live run', async () => {
    store.responses['live-closed'] = [{ completedAt: NOW - 5000 }];
    renderTab([
      base({
        id: 'live-open',
        activityTitle: 'Open live',
        sessionMode: 'teacher',
      }),
      base({
        id: 'live-closed',
        activityTitle: 'Closed live',
        sessionMode: 'teacher',
        status: 'inactive',
        closedAt: NOW - 1000,
      }),
    ]);
    const open = screen.getByTestId('row-Open live');
    expect(open.textContent).not.toContain('menu:Pause');
    const closed = screen.getByTestId('row-Closed live');
    expect(closed.textContent).not.toContain('menu:Reopen');
    fireEvent.click(screen.getAllByText('panel:Close')[0]);
    await waitFor(() =>
      expect(store.toasts).toContainEqual(['Open live is closed.', 'success'])
    );
  });

  it('offers Reopen on a closed self-paced single line, for everyone', async () => {
    store.responses.a1 = [{ completedAt: NOW - 5000 }];
    renderTab([base({ id: 'a1', status: 'inactive', closedAt: NOW - 1000 })]);
    fireEvent.click(screen.getByText('menu:Reopen'));
    expect(
      screen.getByRole('radio', { name: 'Everyone in the class' })
    ).toBeTruthy();
    expect(
      within(screen.getByRole('dialog')).queryByRole('combobox')
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(actions.reopenClass).toHaveBeenCalledWith(null));
  });

  it('counts short answers awaiting a grade from the answer key', async () => {
    store.sessions.a1 = {
      id: 'a1',
      questions: [
        { id: 'q1', type: 'SA', correctAnswer: '', points: 1, timestamp: 5 },
      ],
    };
    store.responses.a1 = [
      {
        completedAt: NOW - 5000,
        answers: [{ questionId: 'q1', answer: 'mitochondria' }],
      },
    ];
    const h = renderTab([
      base({ id: 'a1', status: 'inactive', closedAt: NOW - 1000 }),
    ]);
    const grade = await screen.findByText('Grade (1)');
    fireEvent.click(grade);
    expect(h.onResults).toHaveBeenCalled();
  });

  it('keeps Copy link as the main button of a running share', () => {
    const h = renderTab([base({ id: 's1', mode: 'view-only' })]);
    fireEvent.click(screen.getByText('Copy link'));
    expect(h.onCopyLink).toHaveBeenCalled();
    expect(screen.queryByText('menu:Monitor')).toBeNull();
    expect(menuOf('Cells')).toEqual(['Delete']);
  });

  it('shows a live run limit as its own message', async () => {
    actions.reopenClass.mockRejectedValueOnce(
      new Error('A live video run cannot be reopened. Assign it again.')
    );
    store.responses.a1 = [{ completedAt: NOW - 5000 }];
    renderTab([base({ id: 'a1', status: 'inactive', closedAt: NOW - 1000 })]);
    fireEvent.click(screen.getByText('menu:Reopen'));
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    await waitFor(() =>
      expect(store.toasts).toContainEqual([
        'A live video run cannot be reopened. Assign it again.',
        'info',
      ])
    );
  });

  it('turns in a closed single line with answered work once the save grace passes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    store.responses.a1 = [
      { completedAt: null, answers: [{ questionId: 'q1', answer: 'x' }] },
    ];
    renderTab([base({ id: 'a1', status: 'inactive', closedAt: NOW })]);
    expect(screen.getByText('menu:Reopen')).toBeTruthy();
    await vi.advanceTimersByTimeAsync(200_000);
    expect(turnIn).toHaveBeenCalledWith('a1', 't1', NOW);
  });

  it('counts a live run answer awaiting a grade though it never turns in', async () => {
    store.sessions['live-1'] = {
      id: 'live-1',
      questions: [
        { id: 'q1', type: 'SA', correctAnswer: '', points: 1, timestamp: 5 },
      ],
    };
    store.responses['live-1'] = [
      { completedAt: null, answers: [{ questionId: 'q1', answer: 'cells' }] },
    ];
    renderTab([
      base({
        id: 'live-1',
        sessionMode: 'teacher',
        status: 'inactive',
        closedAt: NOW - 1000,
      }),
    ]);
    expect(await screen.findByText('Grade (1)')).toBeTruthy();
  });
});

describe('VideoActivityAssignedTab old list Monitor', () => {
  it('opens the monitor on the current class from a row for several classes', () => {
    const access = (label: string, state: 'open' | 'closed') => ({
      state,
      openAt: null,
      closeAt: null,
      bellPeriodId: null,
      verified: true,
      label,
      ...(state === 'closed' ? { closedAt: NOW - 1000 } : {}),
    });
    const h = renderTab([
      base({
        id: 'a1',
        periodAccess: {
          p1: access('Period 1', 'closed'),
          p2: access('Period 2', 'open'),
        },
      }),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Monitor' }));
    expect(h.onMonitor).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a1' }),
      'p2'
    );
  });
});
