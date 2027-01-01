import '@testing-library/jest-dom';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import type { ClassRoster, MiniAppSession, PeriodAccess } from '@/types';
import type { StudentName } from '@/hooks/useAssignmentPseudonyms';
import { MiniAppSubmissionsMonitor } from './MiniAppSubmissionsMonitor';

const { rosters, classMaps, lookup } = vi.hoisted(() => ({
  lookup: { loading: false, error: null as Error | null },
  rosters: [] as Partial<ClassRoster>[],
  classMaps: new Map<
    string,
    Map<string, { givenName: string; familyName: string }>
  >(),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn(), rosters }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  formatStudentName: (n?: StudentName) =>
    n ? `${n.givenName} ${n.familyName}`.trim() : '',
  useAssignmentPseudonymsMulti: (_id: string | null, ids: string[] | null) => ({
    byAssignmentPseudonym: classMaps.get(ids?.[0] ?? '') ?? new Map(),
    ...(ids ? lookup : { loading: false, error: null }),
  }),
}));
vi.mock('@/hooks/useServerNow', () => ({ useServerNow: () => 1_000 }));

const name = (givenName: string, familyName: string): StudentName => ({
  givenName,
  familyName,
});
const ALL = new Map([
  ['p-ava', name('Ava', 'Martinez')],
  ['p-ben', name('Ben', 'Okafor')],
  ['p-cat', name('Cat', 'Nguyen')],
]);

const session = (over: Partial<MiniAppSession> = {}): MiniAppSession => ({
  id: 's1',
  appId: 'app-1',
  appTitle: 'Fractions',
  appHtml: '',
  teacherUid: 't1',
  assignmentName: 'Fractions',
  status: 'active',
  createdAt: 0,
  ...over,
});

const subs = [
  { id: 'p-ava', submittedAt: 2_000, payload: { score: 4 } },
  { id: 'anon-xyz', submittedAt: 1_000, payload: { score: 2 } },
];

const renderMonitor = (s: MiniAppSession, names = ALL) =>
  render(
    <MiniAppSubmissionsMonitor
      session={s}
      assignmentName="Fractions pizza"
      submissions={subs}
      loading={false}
      error={null}
      names={names}
      namesLoading={false}
      namesError={false}
      orgId="org"
      onClose={vi.fn()}
    />
  );

const pickPeriod3 = () => {
  rosters.splice(
    0,
    rosters.length,
    { id: 'r1', name: 'Period 1', classlinkClassId: 'cl-1' },
    { id: 'r2', name: 'Period 3', classlinkClassId: 'cl-3' }
  );
  classMaps.set('cl-3', new Map([['p-ben', name('Ben', 'Okafor')]]));
  renderMonitor(session({ rosterIds: ['r1', 'r2'] }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Class' }), {
    target: { value: 'Period 3' },
  });
};

beforeEach(() => {
  lookup.loading = false;
  lookup.error = null;
});

describe('MiniAppSubmissionsMonitor', () => {
  it('hides Not started on All classes when a section has no name lookup', () => {
    renderMonitor(session({ classIds: ['cl-1', 'schoology:sec-9'] }));
    expect(screen.queryByRole('button', { name: /Not started/ })).toBeNull();
  });

  it('hides Not started on a per-student assignment', () => {
    renderMonitor(session({ individualTargeting: true }));
    expect(screen.queryByRole('button', { name: /Not started/ })).toBeNull();
    expect(screen.getByRole('button', { name: /2\s*Done/ })).toBeVisible();
  });

  it('shows no counts while a picked class is looked up or when the lookup fails', () => {
    lookup.loading = true;
    pickPeriod3();
    expect(screen.queryByRole('button', { name: /Done/ })).toBeNull();
    cleanup();
    lookup.loading = false;
    lookup.error = new Error('denied');
    pickPeriod3();
    expect(screen.queryByRole('button', { name: /Done/ })).toBeNull();
  });

  it('leaves classes it cannot filter out of the picker', () => {
    rosters.splice(
      0,
      rosters.length,
      { id: 'r1', name: 'Period 1', classlinkClassId: 'cl-1' },
      { id: 'r2', name: 'Period 3', classlinkClassId: 'cl-3' },
      { id: 'r3', name: 'PIN class' }
    );
    renderMonitor(session({ rosterIds: ['r1', 'r2', 'r3'] }));
    expect(screen.queryByRole('option', { name: /PIN class/ })).toBeNull();
  });

  it('counts Not started and Done, and never shows raw ids', () => {
    renderMonitor(session());
    const buckets = screen.getByRole('group', { name: 'Student status' });
    expect(
      within(buckets).getByRole('button', { name: /2\s*Done/ })
    ).toBeVisible();
    expect(
      within(buckets).getByRole('button', { name: /2\s*Not started/ })
    ).toBeVisible();
    expect(screen.getByText('Ava Martinez')).toBeVisible();
    expect(screen.getByText('Student 1')).toBeVisible();
    expect(screen.queryByText('anon-xyz')).toBeNull();
  });

  it('lists who has not started, by last name', () => {
    renderMonitor(session());
    fireEvent.click(screen.getByRole('button', { name: /Not started/ }));
    const names = screen
      .getAllByText(/Okafor|Nguyen/)
      .map((el) => el.textContent);
    expect(names).toEqual(['Cat Nguyen', 'Ben Okafor']);
  });

  it('keeps the submitted data one tap away', () => {
    renderMonitor(session());
    expect(screen.queryByTestId('mini-app-submission-details')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Ava Martinez/ }));
    const details = screen.getByTestId('mini-app-submission-details');
    expect(details).toHaveTextContent('Score4');
    expect(details).not.toHaveTextContent('{');
  });

  it('shows only Done when no class roster is known', () => {
    renderMonitor(session(), new Map());
    expect(screen.queryByRole('button', { name: /Not started/ })).toBeNull();
    expect(screen.getByRole('button', { name: /2\s*Done/ })).toBeVisible();
  });

  it('filters by the picked class', () => {
    rosters.splice(
      0,
      rosters.length,
      { id: 'r1', name: 'Period 1', classlinkClassId: 'cl-1' },
      { id: 'r2', name: 'Period 3', classlinkClassId: 'cl-3' }
    );
    classMaps.set('cl-3', new Map([['p-ben', name('Ben', 'Okafor')]]));
    renderMonitor(session({ rosterIds: ['r1', 'r2'] }));
    const picker = screen.getByRole('combobox', { name: 'Class' });
    expect(
      within(picker).getByRole('option', { name: 'Period 1 · Live' })
    ).toBeInTheDocument();
    fireEvent.change(picker, { target: { value: 'Period 3' } });
    expect(screen.getByRole('button', { name: /0\s*Done/ })).toBeVisible();
    expect(
      screen.getByRole('button', { name: /1\s*Not started/ })
    ).toBeVisible();
  });

  it('looks a class up by the id the session stores for it', () => {
    rosters.splice(
      0,
      rosters.length,
      { id: 'r1', name: 'Period 1', classlinkClassId: 'cl-1' },
      { id: 'r2', name: 'Period 7', classlinkClassId: 'cl-7' }
    );
    classMaps.set('org:cl-7', new Map([['p-ben', name('Ben', 'Okafor')]]));
    renderMonitor(
      session({ rosterIds: ['r1', 'r2'], classIds: ['cl-1', 'org:cl-7'] })
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Class' }), {
      target: { value: 'Period 7' },
    });
    expect(
      screen.getByRole('button', { name: /1\s*Not started/ })
    ).toBeVisible();
  });

  it('uses the period picker for per-period sessions', () => {
    const period = (
      label: string,
      state: PeriodAccess['state']
    ): PeriodAccess => ({
      state,
      openAt: null,
      closeAt: null,
      bellPeriodId: null,
      verified: true,
      label,
    });
    render(
      <MiniAppSubmissionsMonitor
        session={session({
          periodAccess: {
            'cl-1': period('P1', 'open'),
            'cl-3': period('P3', 'closed'),
          },
        })}
        assignmentName="Fractions pizza"
        submissions={subs}
        loading={false}
        error={null}
        names={ALL}
        namesLoading={false}
        namesError={false}
        periodActions={{} as never}
        orgId="org"
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('1 of 2 live')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Class' }), {
      target: { value: 'cl-3' },
    });
    expect(screen.getByRole('button', { name: 'Start' })).toBeVisible();
  });

  it('hides counts for a picked period it cannot filter by name', () => {
    const period = (label: string): PeriodAccess => ({
      state: 'open',
      openAt: null,
      closeAt: null,
      bellPeriodId: null,
      verified: false,
      label,
    });
    render(
      <MiniAppSubmissionsMonitor
        session={session({
          periodAccess: { 'cl-1': period('P1'), 'roster:r9': period('P9') },
        })}
        assignmentName="Fractions pizza"
        submissions={subs}
        loading={false}
        error={null}
        names={ALL}
        namesLoading={false}
        namesError={false}
        periodActions={{} as never}
        orgId="org"
        onClose={vi.fn()}
      />
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Class' }), {
      target: { value: 'roster:r9' },
    });
    expect(screen.queryByRole('button', { name: /Done/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeVisible();
  });

  it('offers Let in now for a not-started student in a paused class, by sign-in uid', () => {
    const onLetIn = vi.fn();
    render(
      <MiniAppSubmissionsMonitor
        session={session({
          periodAccess: {
            'cl-1': {
              state: 'paused',
              openAt: null,
              closeAt: null,
              bellPeriodId: null,
              verified: false,
              label: 'P1',
            },
          },
        })}
        assignmentName="Fractions pizza"
        submissions={subs}
        loading={false}
        error={null}
        names={ALL}
        namesLoading={false}
        namesError={false}
        periodActions={{} as never}
        orgId="org"
        onClose={vi.fn()}
        uidOf={(id) => `uid-${id}`}
        onLetIn={onLetIn}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Not started/ }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for Ben Okafor' })
    );
    fireEvent.click(screen.getByRole('menuitem', { name: /Let in now/ }));
    expect(onLetIn).toHaveBeenCalledWith('uid-p-ben');
  });

  it('opens Question results with counts from each best attempt', () => {
    const scored = session({
      resultsVersion: 2,
      manifest: {
        questions: [
          { id: 'q1', type: 'mc', prompt: 'Half of 8?' },
          { id: 'q2', type: 'mc', prompt: 'Third of 9?' },
        ],
      },
    });
    render(
      <MiniAppSubmissionsMonitor
        session={scored}
        assignmentName="Fractions pizza"
        submissions={[
          {
            ...subs[0],
            best: {
              score: 1,
              maxScore: 2,
              attemptNo: 1,
              gradedBy: 'server',
              items: [
                { id: 'q1', correct: true, by: 'server' },
                { id: 'q2', correct: false, by: 'server' },
              ],
            },
          },
          {
            ...subs[1],
            best: {
              score: 1,
              maxScore: 1,
              attemptNo: 1,
              gradedBy: 'server',
              items: [{ id: 'q1', correct: true, by: 'server' }],
            },
          },
        ]}
        loading={false}
        error={null}
        names={ALL}
        namesLoading={false}
        namesError={false}
        orgId="org"
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Question results/ }));
    expect(screen.getByText('2 answered')).toBeVisible();
    expect(screen.getByText('1 answered')).toBeVisible();
    fireEvent.click(screen.getByText('Third of 9?'));
    expect(screen.getByText(/Question 2 · 1 answered/)).toBeVisible();
    expect(screen.getByText('Missed')).toBeVisible();
  });

  it('hides Question results on older apps', () => {
    renderMonitor(session());
    expect(
      screen.queryByRole('button', { name: /Question results/ })
    ).toBeNull();
  });

  it('opens a submission from the whole row and by Enter', async () => {
    renderMonitor(session());
    const row = screen.getByRole('button', { name: /Ava Martinez/ });
    expect(row.className).toContain('after:inset-0');
    await userEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Enter}');
    expect(row).toHaveAttribute('aria-expanded', 'false');
  });
});
