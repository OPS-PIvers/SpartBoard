import { openAssignedPage } from '@/components/common/library/assigned/assignedPlace';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassRoster, WritingAssignmentRecord } from '@/types';
import { WritingAssignedTab } from './WritingAssignedTab';

type Filter = { field: string; value: unknown };

const heldDocs = vi.hoisted(
  () => new Map<string, { status: string; turnedInAt?: number }>()
);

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
  getDoc: (path: string) =>
    path.endsWith('/unreadable')
      ? Promise.reject(new Error('unreadable'))
      : Promise.resolve({ data: () => heldDocs.get(path) }),
  onSnapshot: () => () => undefined,
  where: (field: string, _op: string, value: unknown): Filter => ({
    field,
    value,
  }),
  query: (_ref: unknown, ...filters: Filter[]) => filters,
  getCountFromServer: (filters: Filter[]) =>
    Promise.resolve({
      data: () => ({
        count: RESPONSES.filter((r) =>
          filters.every(({ field, value }) =>
            [value].flat().includes(r[field as keyof typeof r])
          )
        ).length,
      }),
    }),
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

const renderTab = (
  extra: Partial<React.ComponentProps<typeof WritingAssignedTab>> = {}
) =>
  render(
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

beforeEach(() => {
  window.localStorage.clear();
  heldDocs.clear();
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
    fireEvent.click(screen.getByRole('button', { name: 'All assignments' }));
    const box = screen.getByRole('searchbox');
    expect(box).toHaveAttribute(
      'placeholder',
      'Search assignments or students'
    );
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
