import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onSnapshot } from 'firebase/firestore';
import { HubAssignedList } from '@/components/assignmentsHub/HubAssignedList';
import type {
  UnifiedAssignmentRow,
  UnifiedAssignmentSources,
} from '@/components/assignmentsHub/useUnifiedAssignments';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import {
  skippedRefs,
  skippedRosters,
} from '@/components/common/library/__fixtures__/excludedStudentCount';

const openClass = vi.fn(() => Promise.resolve([]));
const classActions = {
  openClass,
  pauseClass: vi.fn(() => Promise.resolve()),
  closeClass: vi.fn(() => Promise.resolve()),
  reopenClass: vi.fn(() => Promise.resolve([])),
  closeAll: vi.fn(() => Promise.resolve()),
  moveToDone: vi.fn(() => Promise.resolve()),
};

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    featurePermissions: [],
    canAccessFeature: () => false,
  }),
}));
const addToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, path: string) => path),
  doc: vi.fn(),
  getDoc: vi.fn(() => Promise.resolve({ data: () => undefined })),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
  runTransaction: vi.fn(),
  FieldPath: vi.fn(),
  onSnapshot: vi.fn(
    (_ref: unknown, next: (snap: { docs: unknown[] }) => void) => {
      next({ docs: [] });
      return () => undefined;
    }
  ),
}));
vi.mock('@/hooks/useQuiz', () => ({
  useQuiz: () => ({ quizzes: [], loadQuizData: vi.fn() }),
}));
vi.mock('@/hooks/useQuestionBanks', () => ({
  useQuestionBanks: () => ({ loadBankData: vi.fn() }),
}));
vi.mock('@/hooks/useQuizClassActions', () => ({
  useQuizClassActions: () => classActions,
}));
const restoreRun = vi.fn(
  (_prev: unknown, _uid: string, _collections: unknown, _lifecycle: unknown) =>
    Promise.resolve()
);
vi.mock('@/hooks/useAssignmentClassActions', () => ({
  useAssignmentClassActions: () => classActions,
  restoreRun: (prev: unknown, uid: string, c: unknown, l: unknown) =>
    restoreRun(prev, uid, c, l),
}));
vi.mock('@/hooks/useSetAssignmentTargets', () => ({
  useSetAssignmentTargets: () => ({ setAssignmentTargets: vi.fn() }),
}));
vi.mock('@/hooks/usePeriodRunner', () => ({
  usePeriodRunner: () => (fn: () => Promise<unknown>) =>
    fn().then(() => undefined),
}));

const quiz = {
  id: 'q1',
  quizId: 'quiz-1',
  quizTitle: 'Fractions Quiz',
  teacherUid: 't1',
  status: 'inactive',
  createdAt: 1,
  closedAt: null,
};
const va = {
  id: 'v1',
  activityTitle: 'Volcano Video',
  teacherUid: 't1',
  status: 'paused',
  createdAt: 2,
};
const pa = (label: string, state: 'open' | 'closed') => ({
  state,
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label,
  rosterId: label,
});
const mini = {
  id: 'm1',
  sessionId: 'm1-session',
  appTitle: 'Rock Sort',
  teacherUid: 't1',
  status: 'active',
  createdAt: 4,
  periodAccess: { P1: pa('P1', 'open'), P2: pa('P2', 'open') },
};
const flash = {
  id: 'f1',
  sessionId: 'f1',
  setTitle: 'Spanish Verbs',
  teacherUid: 't1',
  status: 'active',
  kind: 'study',
  createdAt: 3,
};
const essay = {
  id: 'w1',
  title: 'Argument Essay',
  teacherUid: 't1',
  status: 'active',
  createdAt: 5,
};

const sources = {
  quiz: {
    assignments: [quiz],
    pauseAssignment: vi.fn(),
    resumeAssignment: vi.fn(),
    deactivateAssignment: vi.fn(),
    reopenAssignment: vi.fn(),
  },
  videoActivity: {
    assignments: [va],
    pauseAssignment: vi.fn(),
    resumeAssignment: vi.fn(),
    deactivateAssignment: vi.fn(),
    reactivateAssignment: vi.fn(),
  },
  guidedLearning: { assignments: [], archiveAssignment: vi.fn() },
  miniApp: {
    assignments: [mini],
    endAssignment: vi.fn(),
    reactivateAssignment: vi.fn(),
  },
  flashcards: {
    assignments: [flash],
    endAssignment: vi.fn(),
    reopenAssignment: vi.fn(),
  },
  writing: { records: [essay] },
  activityWall: {
    assignments: [],
    endAssignment: vi.fn(),
    reopenAssignment: vi.fn(),
  },
} as unknown as UnifiedAssignmentSources;

const row = (id: string, kind: UnifiedAssignmentRow['kind']) =>
  ({ id, kind }) as UnifiedAssignmentRow;

const kindLabel = (k: string) => `kind:${k}`;
const menuItems = (): string[] => {
  fireEvent.click(screen.getByRole('button', { name: /more/i }));
  return screen.getAllByRole('menuitem').map((item) => item.textContent ?? '');
};

function renderList(
  rows: UnifiedAssignmentRow[],
  onSelect = vi.fn(),
  selectedId: string | null = null,
  from: UnifiedAssignmentSources = sources
) {
  render(
    <HubAssignedList
      rows={rows}
      sources={from}
      loading={false}
      rosters={[]}
      selectedId={selectedId}
      onSelect={onSelect}
      kindLabel={kindLabel}
    />
  );
  return onSelect;
}

describe('HubAssignedList', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows every kind on the shared rows, Active first and ended work in Finished', () => {
    renderList([
      row('q1', 'quiz'),
      row('v1', 'video-activity'),
      row('f1', 'flashcards'),
    ]);
    expect(screen.getByText('Volcano Video')).toBeInTheDocument();
    expect(screen.getByText('Spanish Verbs')).toBeInTheDocument();
    expect(screen.getByText('kind:video-activity')).toBeInTheDocument();
    expect(screen.getByText('Fractions Quiz')).toBeInTheDocument();
    expect(screen.getByText('kind:quiz')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Finished/ }));
    expect(screen.queryByText('Fractions Quiz')).not.toBeInTheDocument();
  });

  it('keeps only the rows the hub filters left', () => {
    renderList([row('v1', 'video-activity')]);
    expect(screen.getByText('Volcano Video')).toBeInTheDocument();
    expect(screen.queryByText('Spanish Verbs')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Finished/ })
    ).not.toBeInTheDocument();
  });

  it('Resume on a paused Video Activity lets it back in through the shared class actions', async () => {
    renderList([row('v1', 'video-activity')]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
      await Promise.resolve();
    });
    expect(openClass).toHaveBeenCalledWith('');
  });

  it('Flashcards closes through the shared class actions, and the title picks the row', async () => {
    const onSelect = renderList([row('f1', 'flashcards')]);
    expect(menuItems()).toEqual(['Move to Finished']);
    fireEvent.click(screen.getByRole('button', { name: /Details for/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      await Promise.resolve();
    });
    expect(classActions.closeClass).toHaveBeenCalledWith(null);
    fireEvent.click(screen.getByText('Spanish Verbs'));
    expect(onSelect).toHaveBeenCalledWith('f1');
  });

  it('Writing closes through the shared class actions, with Undo putting the record back through its server writer', async () => {
    renderList([row('w1', 'writing')]);
    fireEvent.click(screen.getByRole('button', { name: /Details for/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      await Promise.resolve();
    });
    expect(classActions.closeClass).toHaveBeenCalledWith(null);
    const toast = addToast.mock.calls.at(-1) as unknown as [
      string,
      string,
      { onClick: () => void },
    ];
    await act(async () => {
      toast[2].onClick();
      await Promise.resolve();
    });
    expect(restoreRun).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'w1' }),
      't1',
      expect.objectContaining({
        writer: expect.objectContaining({ restore: expect.any(Function) }),
      }),
      expect.anything()
    );
    expect(classActions.reopenClass).not.toHaveBeenCalled();
  });

  it('marks the selected row', () => {
    renderList([row('v1', 'video-activity')], vi.fn(), 'v1');
    const title = screen.getByText('Volcano Video');
    const rowEl = title.closest('[aria-current]');
    expect(rowEl).not.toBeNull();
    expect(within(rowEl as HTMLElement).getByText('Volcano Video')).toBe(title);
  });

  it('offers Move to Finished on a kind with class actions, through the shared hook', async () => {
    renderList([row('v1', 'video-activity')]);
    fireEvent.click(screen.getByRole('button', { name: /more|actions|menu/i }));
    await act(async () => {
      fireEvent.click(screen.getByText('Move to Finished'));
      await Promise.resolve();
    });
    expect(classActions.moveToDone).toHaveBeenCalled();
  });

  it('a row in several classes closes from its status chip, never Monitor', async () => {
    renderList([row('m1', 'mini-app')]);
    expect(menuItems()).toEqual(['Move to Finished']);
    fireEvent.click(screen.getByRole('button', { name: /^Status of/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'Closed' }));
      await Promise.resolve();
    });
    expect(classActions.closeAll).toHaveBeenCalled();
  });

  it('a Finished quiz offers Reopen with Everyone only, from its status chip', () => {
    renderList([row('q1', 'quiz')]);
    expect(screen.queryByRole('button', { name: /more/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Status of/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Reopen' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByRole('radio')).toHaveLength(1);
  });

  it('a Mini App in several classes shows no per-class counts, since submissions carry no class', () => {
    renderList([row('m1', 'mini-app')]);
    expect(screen.getByText('Rock Sort')).toBeInTheDocument();
    expect(screen.queryByText(/\d+ (of \d+ )?submitted/)).toBeNull();
  });

  it('Monitor asks the hub to show the roster, and the title keeps the row tour anchor', () => {
    const onSelect = renderList([row('v1', 'video-activity')]);
    expect(
      screen
        .getByText('Volcano Video')
        .closest('[data-tour="assignments-hub.row"]')
    ).not.toBeNull();
    fireEvent.click(screen.getByText('Volcano Video'));
    expect(onSelect).toHaveBeenLastCalledWith('v1');
  });
});

describe('HubAssignedList student-work listener error', () => {
  it('drops the counts it had', () => {
    let next = (_snap: { docs: unknown[] }): void => undefined;
    let fail = (_err: Error): void => undefined;
    vi.mocked(onSnapshot).mockImplementationOnce(((
      _ref: unknown,
      onNext: typeof next,
      onError: typeof fail
    ) => {
      next = onNext;
      fail = onError;
      return () => undefined;
    }) as never);
    renderList([row('m1', 'mini-app')], vi.fn(), null, {
      ...sources,
      miniApp: {
        ...sources.miniApp,
        assignments: [{ ...mini, periodAccess: { P1: pa('P1', 'open') } }],
      },
    } as unknown as UnifiedAssignmentSources);
    act(() => next({ docs: [{ id: 'r1', data: () => ({}) }] }));
    expect(screen.getByText(/\d+ (of \d+ )?submitted/)).toBeInTheDocument();
    act(() => fail(new Error('denied')));
    expect(screen.queryByText(/\d+ (of \d+ )?submitted/)).toBeNull();
  });
});

describe('HubAssignedList skipped students', () => {
  it('shows the count on a row that is not a quiz', () => {
    const skipped = {
      ...sources,
      videoActivity: {
        ...sources.videoActivity,
        assignments: [
          {
            ...va,
            rosterIds: ['p3'],
            excludedTargets: [skippedRefs.ada, skippedRefs.cy],
          },
        ],
      },
    } as unknown as UnifiedAssignmentSources;
    render(
      <AuthContext.Provider
        value={{ canAccessFeature: () => true } as unknown as AuthContextType}
      >
        <DashboardContext.Provider
          value={
            { rosters: skippedRosters } as unknown as DashboardContextValue
          }
        >
          <HubAssignedList
            rows={[row('v1', 'video-activity')]}
            sources={skipped}
            loading={false}
            rosters={skippedRosters}
            selectedId={null}
            onSelect={vi.fn()}
            kindLabel={kindLabel}
          />
        </DashboardContext.Provider>
      </AuthContext.Provider>
    );
    expect(screen.getByTestId('excluded-student-count')).toHaveTextContent(
      '1 student skipped'
    );
  });
});
