import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ClassRoster, Student } from '@/types';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  DEFAULT_PROFICIENCY_SCALE,
  type GradeIndexRow,
} from '@/functions/src/shared/gradebookCore';
import type { GradebookSource } from '@/hooks/useGradebookSource';
import { AuthContext } from '@/context/AuthContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';
import { GradebookProvider } from '../GradebookProvider';
import { DialogContext } from '@/context/DialogContextValue';
import { GradebookStudentView } from './GradebookStudentView';

vi.mock('@/components/analysis/charts/LazyCharts', () => ({
  ScoreTrendChart: () => <div data-testid="trend" />,
  ScoreHistogram: () => null,
}));

vi.mock('@/hooks/gradebook/useTargetLookup', () => ({
  useTargetLookup: () => (id: string) =>
    id === 'plc-lt1'
      ? { id, kind: 'plc', code: 'LT1', label: 'Compare two themes' }
      : undefined,
}));

const NOW = new Date(2026, 9, 1).getTime();
const students: Student[] = [
  { id: 's1', firstName: 'Ana', lastName: 'Ruiz', pin: '1' },
  { id: 's2', firstName: 'Ben', lastName: 'Adams', pin: '2' },
];
const roster: ClassRoster = {
  id: 'r1',
  name: 'Period 1',
  driveFileId: null,
  studentCount: 2,
  createdAt: 0,
  classlinkClassId: 'c1',
  students,
};
const row = (uid: string, points: number | null): GradeIndexRow => ({
  kind: 'quiz',
  sessionId: 'q1',
  studentUid: uid,
  ownerUid: 't',
  editorUids: [],
  rosterIds: ['r1'],
  classIds: ['c1'],
  title: 'Unit quiz',
  rawPct: points === null ? null : points * 10,
  points,
  max: 10,
  state: points === null ? 'not-attempted' : 'scored',
  submittedAt: points === null ? null : NOW - 300_000,
  dueAt: NOW - 200_000,
  openAt: null,
  closeAt: null,
  createdAt: 0,
  attempts: [],
  targetEvidence:
    points === null
      ? []
      : [{ targetId: 'RL.1', kind: 'standard', earned: 3, possible: 4 }],
  published: true,
  assigned: true,
  updatedAt: 1,
});

function setup(
  uid: string,
  auth?: Partial<AuthContextType>,
  rows = [row('u1', 8), row('u2', null)]
) {
  const saveClassState = vi.fn<GradebookSource['saveClassState']>(() =>
    Promise.resolve()
  );
  const source: GradebookSource = {
    status: 'ready',
    rows,
    marks: [],
    columnConfigs: [],
    classState: null,
    settings: DEFAULT_GRADEBOOK_SETTINGS,
    scale: DEFAULT_PROFICIENCY_SCALE,
    periods: [],
    saveMarks: vi.fn(() => Promise.resolve()),
    saveColumn: vi.fn(() => Promise.resolve()),
    saveClassState,
  };
  const view = (
    <GradebookProvider
      uid="t"
      source={source}
      roster={roster}
      rosters={[roster]}
      studentByUid={
        new Map([
          ['u1', students[0]],
          ['u2', students[1]],
        ])
      }
      toast={vi.fn()}
      now={NOW}
    >
      <GradebookStudentView studentUid={uid} />
    </GradebookProvider>
  );
  render(
    auth ? (
      <AuthContext.Provider value={auth as AuthContextType}>
        <DialogContext.Provider
          value={{
            currentDialog: null,
            showAlert: vi.fn(),
            showConfirm: vi.fn(),
            showPrompt: vi.fn(),
          }}
        >
          {view}
        </DialogContext.Provider>
      </AuthContext.Provider>
    ) : (
      view
    )
  );
  return { saveClassState };
}

describe('GradebookStudentView', () => {
  it('names learning targets instead of showing their ids', () => {
    setup('u1', undefined, [
      {
        ...row('u1', 8),
        targetEvidence: [
          { targetId: 'plc-lt1', kind: 'plc', earned: 3, possible: 4 },
          {
            targetId: 'gone-lt2',
            kind: 'personal',
            label: 'Name the narrator',
            earned: 1,
            possible: 4,
          },
        ],
      },
    ]);
    expect(screen.getAllByText(/Compare two themes/).length).toBeTruthy();
    expect(screen.getAllByText(/Name the narrator/).length).toBeTruthy();
    expect(screen.queryByText(/-lt\d/)).toBeNull();
  });

  it('shows the student KPIs, evidence and assignment row', () => {
    setup('u1');
    expect(screen.getByRole('heading', { name: 'Ana Ruiz' })).toBeTruthy();
    expect(screen.getByText('80.0%')).toBeTruthy();
    expect(screen.getByText('Approaching · 75')).toBeTruthy();
    expect(screen.getAllByText('Unit quiz').length).toBeGreaterThan(0);
  });

  it('counts an auto Missing and names it in Needs attention only past the threshold', () => {
    setup('u2');
    expect(screen.getByText('Missing · auto')).toBeTruthy();
    expect(screen.getByText('Nothing needs attention.')).toBeTruthy();
  });

  it('saves the card order and hidden cards for the class', async () => {
    const { saveClassState } = setup('u1');
    fireEvent.click(screen.getByRole('button', { name: 'Customize cards' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Hide' })[1]);
    await waitFor(() => expect(saveClassState).toHaveBeenCalled());
    expect(saveClassState.mock.calls[0][0]).toEqual({
      cardLayouts: {
        student: [
          'performance',
          'habits',
          'standards',
          'compare',
          'insights',
          'assignments',
        ],
        'student-hidden': ['habits'],
      },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Move down' })[0]);
    expect(saveClassState.mock.calls[1][0].cardLayouts?.student?.[0]).toBe(
      'habits'
    );
  });

  it('arrow keys change student only while no popover is open', () => {
    setup('u1', {
      user: { uid: 't' } as AuthContextType['user'],
      canAccessFeature: () => false,
    });
    const replace = vi.spyOn(window.history, 'replaceState');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(replace).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(replace).toHaveBeenCalledTimes(1);
    replace.mockRestore();
  });

  it('previews the student Grades tab when student-gradebook passes', () => {
    setup('u1', { canAccessFeature: () => true });
    fireEvent.click(screen.getByRole('button', { name: 'Preview as student' }));
    expect(screen.getByText('Previewing as Ana Ruiz')).toBeTruthy();
    expect(screen.getByText('8/10')).toBeTruthy();
    expect(screen.queryByText('My classes')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to gradebook' }));
    expect(
      screen.getByRole('button', { name: 'Customize cards' })
    ).toBeTruthy();
  });

  it('previews submitted work the teacher has not published as Awaiting grade', () => {
    setup('u1', { canAccessFeature: () => true }, [
      { ...row('u1', 8), published: false },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Preview as student' }));
    expect(screen.getByText('Awaiting grade')).toBeTruthy();
    expect(screen.queryByText('8/10')).toBeNull();
  });

  it('previews missing work the way the student page words it', () => {
    setup('u2', { canAccessFeature: () => true });
    fireEvent.click(screen.getByRole('button', { name: 'Preview as student' }));
    expect(screen.getByText('Not submitted')).toBeTruthy();
  });

  it('hides Preview as student without the flag or an auth provider', () => {
    setup('u1');
    expect(
      screen.queryByRole('button', { name: 'Preview as student' })
    ).toBeNull();
  });

  it('opens evidence and the score from anywhere on its row', () => {
    setup('u1', {
      user: { uid: 't' } as AuthContextType['user'],
      canAccessFeature: () => false,
    });
    const evidence = screen.getByRole('button', { name: 'Evidence' });
    fireEvent.click(screen.getByText('Approaching · 75'));
    expect(evidence).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(evidence);
    expect(evidence).toHaveAttribute('aria-expanded', 'false');
    const replace = vi.spyOn(window.history, 'replaceState');
    const cell = screen.getByRole('button', { name: 'Edit' }).closest('tr');
    fireEvent.click(cell?.querySelector('td') as HTMLElement);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(replace).not.toHaveBeenCalled();
    replace.mockRestore();
  });
});
