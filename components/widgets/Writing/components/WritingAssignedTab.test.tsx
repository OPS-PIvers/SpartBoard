import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WritingAssignmentRecord } from '@/types';
import { WritingAssignedTab } from './WritingAssignedTab';

type Filter = { field: string; value: unknown };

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
  doc: () => ({}),
  getDoc: () => Promise.resolve({ data: () => undefined }),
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
      split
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
});

describe('WritingAssignedTab counts', () => {
  it('counts students who started and have not submitted as working', async () => {
    renderTab();
    expect(await screen.findByText('2 working')).toBeInTheDocument();
    expect(screen.getByText('1 working')).toBeInTheDocument();
    expect(screen.getByText('1 submitted')).toBeInTheDocument();
  });
});
