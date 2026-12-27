import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassRoster } from '@/types';

const h = vi.hoisted(() => ({
  closeAll: vi.fn(() => Promise.resolve()),
  closeClass: vi.fn(() => Promise.resolve()),
  statuses: [] as [string, string][],
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));
vi.mock('@/config/firebase', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ orgId: 'org', featurePermissions: [] }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/hooks/useAssignmentClassActions', () => ({
  useAssignmentClassActions: () => ({
    closeAll: h.closeAll,
    closeClass: h.closeClass,
  }),
}));
vi.mock('@/hooks/useAssignmentRosterStatus', () => ({
  useAssignmentRosterStatus: () => ({
    loading: false,
    statusByUid: new Map(h.statuses),
  }),
}));
const people = {
  'cl-1': ['a', 'Ann', 'Adams'],
  'cl-2': ['b', 'Bo', 'Baker'],
  'cl-3': ['c', 'Cy', 'Cole'],
} as Record<string, string[]>;
vi.mock('@/hooks/useAssignmentPseudonyms', async (original) => ({
  ...(await original<object>()),
  useAssignmentPseudonymsMulti: (_s: string, classIds: string[]) => ({
    loading: false,
    error: null,
    byStudentUid: new Map(
      classIds.map((c) => [
        `uid-${people[c][0]}`,
        { givenName: people[c][1], familyName: people[c][2] },
      ])
    ),
    byAssignmentPseudonym: new Map(),
    targetRefKeyByStudentUid: new Map(
      classIds.map((c) => [`uid-${people[c][0]}`, `classlink:s${people[c][0]}`])
    ),
    targetRefKeyByAssignmentPseudonym: new Map(),
  }),
}));

import { RunMakeUp } from './RunMakeUp';

const rosters = Object.entries(people).map(([classId, [id, first, last]]) => ({
  id: `r-${classId}`,
  name: classId,
  classlinkClassId: classId,
  students: [
    { id, firstName: first, lastName: last, classLinkSourcedId: `s${id}` },
  ],
})) as unknown as ClassRoster[];
const row = (n: number, state: string, closedAt: number | null = null) => ({
  state,
  label: `Period ${n} Biology`,
  rosterId: `r-cl-${n}`,
  openAt: null,
  closeAt: null,
  closedAt,
});
const show = (periodAccess: object, classKey: string | null = null) =>
  render(
    <RunMakeUp
      kind="video-activity"
      run={
        {
          id: 's1',
          teacherUid: 't1',
          status: 'active',
          periodAccess,
        } as never
      }
      title="Cells"
      classKey={classKey}
      collections={{ sessionCollection: 's', assignmentCollection: 'a' }}
      lifecycle={{} as never}
      rosters={rosters}
      onDone={vi.fn()}
    />
  );

describe('RunMakeUp for every class', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.statuses = [];
  });

  it('names every open class and lists the students of each', async () => {
    show({
      k1: row(1, 'open'),
      k2: row(2, 'paused'),
      k3: row(3, 'closed', 5),
    });
    expect(
      screen.getByRole('dialog', { name: 'Close all classes for Cells' })
    ).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Period 1 Biology' })
    ).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Period 2 Biology' })
    ).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Adams, Ann' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Baker, Bo' })).toBeTruthy();
    expect(screen.queryByText('Period 3 Biology')).toBeNull();
    expect(screen.queryByText('Cole, Cy')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(h.closeAll).toHaveBeenCalledTimes(1));
  });

  it('still names a class whose students all submitted', () => {
    h.statuses = [['uid-a', 'submitted']];
    show({ k1: row(1, 'open'), k2: row(2, 'open') });
    expect(
      screen.getByRole('heading', { name: 'Period 1 Biology' })
    ).toBeTruthy();
    expect(screen.getByText('Every student submitted.')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Baker, Bo' })).toBeTruthy();
  });

  it('names the one class still open', () => {
    show({ k1: row(1, 'closed', 5), k2: row(2, 'open') });
    expect(
      screen.getByRole('dialog', { name: 'Close Period 2 Biology for Cells' })
    ).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Baker, Bo' })).toBeTruthy();
    expect(screen.queryByText('Adams, Ann')).toBeNull();
  });
});
