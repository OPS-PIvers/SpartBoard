import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PeriodAccess, QuizAssignment, QuizResponse } from '@/types';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { QuizAssignedTab } from '@/components/widgets/QuizWidget/components/QuizAssignedTab';
import { AssignedResponsesFixture } from '@/components/widgets/QuizWidget/components/assignedResponsesFixture';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import {
  skippedRefs,
  skippedRosters,
} from '@/components/common/library/__fixtures__/excludedStudentCount';

const classActions = {
  openClass: vi.fn(() => Promise.resolve([])),
  pauseClass: vi.fn(() => Promise.resolve()),
  closeClass: vi.fn(() => Promise.resolve()),
  reopenClass: vi.fn(() => Promise.resolve([])),
  closeAll: vi.fn(() => Promise.resolve()),
  moveToDone: vi.fn(() => Promise.resolve()),
};

const auth = vi.hoisted(() => ({
  joinPermission: undefined as
    | { featureId: 'anonymous-join'; enabled: boolean; buildings?: string[] }
    | undefined,
  selectedBuildings: [] as string[],
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    featurePermissions: [],
    canAccessFeature: () => true,
    globalPermissions: auth.joinPermission ? [auth.joinPermission] : [],
    selectedBuildings: auth.selectedBuildings,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
  FieldPath: vi.fn(),
  onSnapshot: vi.fn(() => () => undefined),
  getCountFromServer: vi.fn(() =>
    Promise.resolve({ data: () => ({ count: 0 }) })
  ),
}));
vi.mock('@/hooks/useQuizClassActions', () => ({
  useQuizClassActions: () => classActions,
}));
vi.mock('@/hooks/usePeriodRunner', () => ({
  usePeriodRunner: () => (fn: () => Promise<unknown>) =>
    fn().then(() => undefined),
}));

const NOW = Date.now();
const pa = (label: string, over: Partial<PeriodAccess> = {}): PeriodAccess => ({
  state: 'closed',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label,
  rosterId: label,
  ...over,
});
const quiz = (over: Partial<QuizAssignment>): QuizAssignment =>
  ({
    id: 'a1',
    quizId: 'quiz-1',
    quizTitle: 'Fractions',
    teacherUid: 't1',
    status: 'active',
    sessionMode: 'student',
    createdAt: NOW - 86_400_000,
    updatedAt: NOW,
    ...over,
  }) as QuizAssignment;

const item = (id: string, label: string, destructive = false) => ({
  id,
  label,
  onClick: vi.fn(),
  ...(destructive ? { destructive } : {}),
});

function legacyMenu(a: QuizAssignment, pickStudents: () => void) {
  const out: LibraryMenuAction[] = [];
  if (a.status !== 'inactive') {
    out.push(item('monitor', 'Monitor'), item('student-view', 'Student view'));
    out.push(item('results', 'Results'), item('settings', 'Settings'));
    out.push(item('share', 'Share'), item('pause', 'Pause'));
    out.push(item('deactivate', 'End', true), item('delete', 'Delete', true));
    out.push({
      ...item('reopen', 'Reopen'),
      submenu: [
        item('reopen-all', 'All students'),
        {
          ...item('reopen-students', 'Select students'),
          onClick: pickStudents,
        },
      ],
    });
  } else {
    out.push(item('import-written', 'Import written answers'));
    out.push(item('monitor', 'Monitor'), item('settings', 'Settings'));
    out.push(item('share', 'Share'));
    out.push(
      item(
        'publish-scores',
        a.scoreVisibility ? 'Update published scores' : 'Publish scores'
      )
    );
    if (a.scoreVisibility)
      out.push({
        ...item('unpublish-scores', 'Unpublish scores'),
        onClick: unpublish,
      });
    out.push({
      ...item('reopen', 'Reopen'),
      submenu: [
        item('reopen-all', 'All students'),
        {
          ...item('reopen-students', 'Select students'),
          onClick: pickStudents,
        },
      ],
    });
    out.push(item('delete', 'Delete', true));
  }
  out.push(item('share-plc-results', 'Share results with PLC'));
  return out;
}

const pickStudents = vi.fn();
const unpublish = vi.fn();
function renderTab(
  assignments: QuizAssignment[],
  responses: Record<string, QuizResponse[]> = {}
) {
  render(
    <AssignedResponsesFixture.Provider value={responses}>
      <QuizAssignedTab
        assignments={assignments}
        loading={false}
        quizzes={[]}
        rosters={[]}
        lifecycle={{
          pauseAssignment: vi.fn(),
          resumeAssignment: vi.fn(),
          deactivateAssignment: vi.fn(),
          reopenAssignment: vi.fn(),
        }}
        emptyTitle="Nothing active"
        emptySub="Assign a quiz from the Library."
        onMonitor={vi.fn()}
        onResults={vi.fn()}
        legacyPrimary={() => null}
        menu={(a) => legacyMenu(a, pickStudents)}
      />
    </AssignedResponsesFixture.Provider>
  );
}

const menuItems = (): string[] => {
  fireEvent.click(screen.getByRole('button', { name: /more/i }));
  return screen.getAllByRole('menuitem').map((m) => m.textContent ?? '');
};

const chipItems = (chip: RegExp): string[] => {
  fireEvent.click(screen.getByRole('button', { name: chip }));
  const items = screen
    .getAllByRole('menuitemradio')
    .map((m) => m.textContent ?? '');
  fireEvent.keyDown(document, { key: 'Escape' });
  return items;
};
const openStatus = () =>
  fireEvent.click(screen.getByRole('button', { name: /^Status of/ }));

const done = { status: 'completed' } as QuizResponse;

beforeEach(() => vi.clearAllMocks());

describe('Quiz Assigned row menu', () => {
  it('not opened yet: links and settings, no Monitor, Results or sharing', () => {
    renderTab([quiz({ periodAccess: { p1: pa('P1'), p2: pa('P2') } })], {
      a1: [],
    });
    expect(menuItems()).toEqual([
      'Student view',
      'Settings',
      'Move to Finished',
      'Delete',
    ]);
    expect(chipItems(/^Status of/)).toEqual(['Ready', 'Closed']);
  });

  it('hides Share results with PLC until there is a response', () => {
    const a = quiz({ periodAccess: { p1: pa('P1', { state: 'open' }) } });
    renderTab([a], { a1: [] });
    expect(menuItems()).not.toContain('Share results with PLC');
  });

  it('a class open: Monitor stays on the row, status moves to the chip', () => {
    const a = quiz({
      periodAccess: {
        p1: pa('P1', { state: 'open' }),
        p2: pa('P2', { closedAt: NOW - 1000 }),
      },
    });
    renderTab([a], { a1: [done] });
    expect(screen.getByRole('button', { name: 'Monitor' })).toBeTruthy();
    expect(menuItems()).toEqual([
      'Student view',
      'Settings',
      'Share results with PLC',
      'Reopen',
      'Schedule for later',
      'Move to Finished',
      'Delete',
    ]);
    expect(chipItems(/^Status of/)).toEqual(['Open', 'Paused', 'Closed']);
  });

  it('all closed and Active: no settings; Publish and Reopen live in the chips', () => {
    const a = quiz({
      status: 'inactive',
      periodAccess: {
        p1: pa('P1', { closedAt: NOW - 1000 }),
        p2: pa('P2', { closedAt: NOW - 1000 }),
      },
    });
    renderTab([a], { a1: [done] });
    expect(menuItems()).toEqual([
      'Import written answers',
      'Share results with PLC',
      'Schedule for later',
      'Move to Finished',
      'Delete',
    ]);
    expect(chipItems(/^Status of/)).toEqual(['Reopen', 'Closed']);
    expect(chipItems(/^Scores for/)).toEqual(['Not published', 'Published']);
  });

  it('Finished with scores published: the scores chip offers Publish settings and Not published', () => {
    renderTab([
      quiz({
        status: 'inactive',
        scoreVisibility: 'score-only',
        periodAccess: { p1: pa('P1', { closedAt: NOW - 1000 }) },
      }),
    ]);
    expect(menuItems()).toEqual(['Share results with PLC', 'Delete']);
    fireEvent.click(screen.getByRole('button', { name: /^Scores for/ }));
    expect(
      screen.getByRole('menuitem', { name: 'Publish settings' })
    ).toBeTruthy();
    expect(
      screen
        .getByRole('menuitemradio', { name: 'Published' })
        .getAttribute('aria-checked')
    ).toBe('true');
    fireEvent.click(
      screen.getByRole('menuitemradio', { name: 'Not published' })
    );
    expect(unpublish).toHaveBeenCalled();
  });

  it('a running paper quiz keeps Close in the menu, since its panel has no class controls', () => {
    renderTab([quiz({ paper: true })], { a1: [] });
    expect(menuItems()[0]).toBe('Close');
  });

  it('a running view-only share keeps only Delete', () => {
    renderTab([quiz({ mode: 'view-only' })]);
    expect(menuItems()).toEqual(['Delete']);
  });

  it('Reopen names the class and reopens it for everyone', async () => {
    const a = quiz({
      status: 'inactive',
      periodAccess: {
        p1: pa('P1', { closedAt: NOW - 1000 }),
        p2: pa('P2', { closedAt: NOW - 1000 }),
      },
    });
    renderTab([a], { a1: [done] });
    openStatus();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Reopen' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Class' }), {
      target: { value: 'p2' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));
      await Promise.resolve();
    });
    expect(classActions.reopenClass).toHaveBeenCalledWith('p2');
  });

  it('Reopen for chosen students opens the existing student picker', () => {
    const a = quiz({
      status: 'inactive',
      periodAccess: { p1: pa('P1', { closedAt: NOW - 1000 }) },
    });
    renderTab([a], { a1: [done] });
    openStatus();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Reopen' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('radio', { name: 'Selected students only' })
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));
    expect(pickStudents).toHaveBeenCalled();
    expect(classActions.reopenClass).not.toHaveBeenCalled();
  });
});

describe('QuizAssignedTab join code', () => {
  beforeEach(() => {
    auth.joinPermission = undefined;
    auth.selectedBuildings = [];
  });
  const live = () =>
    quiz({
      code: 'I3T13F',
      classIds: ['p1'],
      periodAccess: { p1: pa('Period 1', { state: 'open' }) },
    });

  it('shows the code with no building limit', () => {
    renderTab([live()]);
    fireEvent.click(screen.getByLabelText('Details for Fractions'));
    expect(screen.getByText(/Assigned/)).toBeTruthy();
    expect(screen.getByText(/I3T13F/)).toBeTruthy();
  });

  it('hides the code outside the allowed buildings, admins included', () => {
    auth.joinPermission = {
      featureId: 'anonymous-join',
      enabled: true,
      buildings: ['schumann'],
    };
    auth.selectedBuildings = ['high'];
    renderTab([live()]);
    fireEvent.click(screen.getByLabelText('Details for Fractions'));
    expect(screen.getByText(/Assigned/)).toBeTruthy();
    expect(screen.queryByText(/I3T13F/)).toBeNull();
  });

  it('shows the code inside an allowed building', () => {
    auth.joinPermission = {
      featureId: 'anonymous-join',
      enabled: true,
      buildings: ['schumann'],
    };
    auth.selectedBuildings = ['schumann'];
    renderTab([live()]);
    fireEvent.click(screen.getByLabelText('Details for Fractions'));
    expect(screen.getByText(/Assigned/)).toBeTruthy();
    expect(screen.getByText(/I3T13F/)).toBeTruthy();
  });
  it('offers chosen students when every class is closed but the quiz has not ended', () => {
    const a = quiz({
      status: 'active',
      periodAccess: {
        p1: pa('P1', { closedAt: NOW - 1000 }),
        p2: pa('P2', { closedAt: NOW - 1000 }),
      },
    });
    renderTab([a], { a1: [done] });
    openStatus();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Reopen' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('radio', { name: 'Selected students only' })
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));
    expect(pickStudents).toHaveBeenCalled();
  });

  it('keeps Reopen to the class while another class is still open', () => {
    const a = quiz({
      status: 'active',
      periodAccess: {
        p1: pa('P1', { closedAt: NOW - 1000 }),
        p2: pa('P2', { state: 'open', openedAt: NOW - 1000 }),
      },
    });
    renderTab([a], { a1: [done] });
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reopen' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).queryByRole('radio', { name: 'Selected students only' })
    ).toBeNull();
  });
});

describe('Quiz Assigned class row', () => {
  it('opens the monitor on the class of the row it was selected on', () => {
    const onMonitor = vi.fn();
    render(
      <AssignedResponsesFixture.Provider value={{ a1: [] }}>
        <QuizAssignedTab
          assignments={[
            quiz({
              periodAccess: {
                p1: pa('P1', { state: 'open' }),
                p2: pa('P2', { state: 'open' }),
              },
            }),
          ]}
          loading={false}
          quizzes={[]}
          rosters={[]}
          lifecycle={{
            pauseAssignment: vi.fn(),
            resumeAssignment: vi.fn(),
            deactivateAssignment: vi.fn(),
            reopenAssignment: vi.fn(),
          }}
          emptyTitle="Nothing active"
          emptySub="Assign a quiz from the Library."
          onMonitor={onMonitor}
          onResults={vi.fn()}
          legacyPrimary={() => null}
          menu={() => []}
          page
        />
      </AssignedResponsesFixture.Provider>
    );
    fireEvent.click(screen.getByRole('button', { name: /^Fractions/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Monitor, P2' }));
    expect(onMonitor).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a1' }),
      'p2'
    );
  });
});

describe('Quiz Assigned row skipped students', () => {
  it('shows the count of skipped students still on the class lists', () => {
    render(
      <AuthContext.Provider
        value={{ canAccessFeature: () => true } as unknown as AuthContextType}
      >
        <DashboardContext.Provider
          value={
            { rosters: skippedRosters } as unknown as DashboardContextValue
          }
        >
          <AssignedResponsesFixture.Provider value={{ a1: [] }}>
            <QuizAssignedTab
              assignments={[
                quiz({
                  rosterIds: ['p3'],
                  excludedTargets: [skippedRefs.ada, skippedRefs.cy],
                }),
              ]}
              loading={false}
              quizzes={[]}
              rosters={skippedRosters}
              lifecycle={{
                pauseAssignment: vi.fn(),
                resumeAssignment: vi.fn(),
                deactivateAssignment: vi.fn(),
                reopenAssignment: vi.fn(),
              }}
              emptyTitle="Nothing active"
              emptySub="Assign a quiz from the Library."
              onMonitor={vi.fn()}
              onResults={vi.fn()}
              legacyPrimary={() => null}
              menu={() => []}
            />
          </AssignedResponsesFixture.Provider>
        </DashboardContext.Provider>
      </AuthContext.Provider>
    );
    expect(screen.getByTestId('excluded-student-count')).toHaveTextContent(
      '1 student skipped'
    );
  });
});

describe('Quiz Assigned old list row', () => {
  it('opens the monitor on the current class from a row for several classes', () => {
    const onMonitor = vi.fn();
    render(
      <AssignedResponsesFixture.Provider value={{ a1: [] }}>
        <QuizAssignedTab
          assignments={[
            quiz({
              periodAccess: {
                p1: pa('Period 1', { closedAt: NOW - 1000 }),
                p2: pa('Period 2', { state: 'open' }),
              },
            }),
          ]}
          loading={false}
          quizzes={[]}
          rosters={[]}
          lifecycle={{
            pauseAssignment: vi.fn(),
            resumeAssignment: vi.fn(),
            deactivateAssignment: vi.fn(),
            reopenAssignment: vi.fn(),
          }}
          emptyTitle="Nothing active"
          emptySub="Assign a quiz from the Library."
          onMonitor={onMonitor}
          onResults={vi.fn()}
          legacyPrimary={() => null}
          menu={() => []}
        />
      </AssignedResponsesFixture.Provider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Monitor' }));
    expect(onMonitor).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a1' }),
      'p2'
    );
  });
});
