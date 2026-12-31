import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ClassRoster, Student } from '@/types';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  DEFAULT_PROFICIENCY_SCALE,
  type GradeIndexRow,
} from '@/functions/src/shared/gradebookCore';
import type { GradebookSource } from '@/hooks/useGradebookSource';
import { GradebookProvider } from './GradebookProvider';
import { GradebookGrid } from './GradebookGrid';
import { GradebookSubBar } from './GradebookSubBar';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessFeature: () => false,
    canAccessWidget: () => true,
  }),
}));

vi.mock('./popovers/GradebookPushScoresButton', () => ({
  GradebookPushScoresButton: () => null,
}));
vi.mock('./targets/ColumnStandardsSelect', () => ({
  ColumnStandardsSelect: () => null,
}));
vi.mock('./GradebookResultsModal', () => ({
  GradebookResultsModal: ({
    title,
    gradeStudentUid,
  }: {
    title: string;
    gradeStudentUid?: string;
  }) => (
    <div role="dialog" aria-label={`${title} results`}>
      Grading {gradeStudentUid ?? 'nobody'}
    </div>
  ),
}));

Element.prototype.scrollIntoView = vi.fn();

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
  targetEvidence: [],
  published: true,
  assigned: true,
  updatedAt: 1,
});

const sessionRow = (students: string[]): GradeIndexRow => ({
  ...row('', null),
  assigned: false,
  missedAt: NOW - 1,
  assignees: {
    individual: false,
    limitedClassIds: [],
    complete: true,
    paper: false,
    classes: {
      c1: { rosterId: 'r1', dueAt: NOW - 200_000, closeAt: null, students },
    },
    students: {},
  },
});

const spareCellsPerRow = () =>
  screen
    .getAllByRole('row')
    .map((tr) => [
      tr.children.length,
      tr.lastElementChild?.hasAttribute('data-gb-spare'),
    ]);

function setup(withSubBar = false, rows = [row('u1', 8), row('u2', null)]) {
  const saveMarks = vi.fn<GradebookSource['saveMarks']>(() =>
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
    saveMarks,
    saveColumn: vi.fn(() => Promise.resolve()),
    saveClassState: vi.fn(() => Promise.resolve()),
  };
  const toast = vi.fn();
  render(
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
      toast={toast}
      now={NOW}
    >
      {withSubBar && <GradebookSubBar onGrid />}
      <GradebookGrid />
    </GradebookProvider>
  );
  return { saveMarks, toast };
}

describe('GradebookGrid', () => {
  it('ends every row with one spare cell, so the few columns stay together', () => {
    setup();
    expect(spareCellsPerRow()).toEqual(
      ['header', 'Ben', 'Ana', 'average'].map(() => [4, true])
    );
  });

  it('stripes a not-assigned cell in a color that shows on a gray row', () => {
    setup(false, [row('u1', 8), { ...row('u2', null), assigned: false }]);
    const cell = screen.getByTitle('Not assigned');
    expect(cell.className).toContain('repeating-linear-gradient');
    expect(cell.className).not.toContain('slate-100');
  });

  it('shows a video title without the time it was assigned', () => {
    setup(false, [
      {
        ...row('u1', 8),
        kind: 'video-activity',
        title: 'Phase Changes - Dec 24, 7:14 AM',
      },
    ]);
    const header = screen.getByRole('columnheader', { name: /Phase Changes/ });
    expect(within(header).getByText('Phase Changes')).toBeTruthy();
    expect(header).not.toHaveTextContent('7:14');
  });

  it('lines Class average up with the student names and never clips a long word', () => {
    setup();
    const pad = (name: RegExp) =>
      /(?:^|\s)(px-\S+)/.exec(
        screen.getByRole('rowheader', { name }).className
      )?.[1];
    expect(pad(/Class average/)).toBe(pad(/Ruiz, Ana/));
    expect(screen.getByText('Unit quiz')).toHaveClass('break-words');
  });

  it('sorts by last name, shows auto Missing as a zero and counts it', () => {
    setup();
    const names = screen.getAllByRole('rowheader').map((th) => th.textContent);
    expect(names[0]).toContain('Adams, Ben');
    expect(names[0]).toContain('1 missing');
    expect(names[1]).toContain('Ruiz, Ana');
    expect(screen.getByLabelText('Adams, Ben, Unit quiz: 0%')).toBeTruthy();
    expect(screen.getByLabelText('Ruiz, Ana, Unit quiz: 80%')).toBeTruthy();
  });

  it('shows Missing for a student who never opened the work', () => {
    setup(false, [row('u1', 8), sessionRow(['u1', 'u2'])]);
    expect(screen.getByLabelText('Adams, Ben, Unit quiz: 0%')).toBeTruthy();
    expect(screen.getByLabelText('Ruiz, Ana, Unit quiz: 80%')).toBeTruthy();
  });

  it('shows Not assigned for a student who joined after it was assigned', () => {
    setup(false, [row('u1', 8), sessionRow(['u1'])]);
    expect(screen.getByTitle('Not assigned')).toBeTruthy();
  });

  it('keeps sorting by last name when names switch to First Last', () => {
    setup(true);
    fireEvent.click(screen.getByRole('button', { name: /^View/ }));
    fireEvent.change(screen.getByLabelText('Names'), {
      target: { value: 'first-last' },
    });
    const names = screen.getAllByRole('rowheader').map((th) => th.textContent);
    expect(names[0]).toContain('Ben Adams');
    expect(names[1]).toContain('Ana Ruiz');
  });

  it('opens Results from the column header', async () => {
    setup();
    fireEvent.click(
      within(screen.getByRole('columnheader', { name: /Unit quiz/ })).getByRole(
        'button'
      )
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Results' }));
    expect(
      await screen.findByRole('dialog', { name: 'Unit quiz results' })
    ).toHaveTextContent('Grading nobody');
  });

  it('opens the grader at the student from Needs grading', async () => {
    setup(false, [
      row('u1', 8),
      { ...row('u2', null), state: 'awaiting-grade', submittedAt: NOW - 1 },
    ]);
    fireEvent.click(screen.getByLabelText(/^Adams, Ben, Unit quiz/));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Needs grading' })
    );
    expect(
      await screen.findByRole('dialog', { name: 'Unit quiz results' })
    ).toHaveTextContent('Grading u2');
  });

  it('toggles a flag from the keyboard with history, then undoes it', async () => {
    const { saveMarks, toast } = setup();
    const cell = screen.getByLabelText('Ruiz, Ana, Unit quiz: 80%');
    act(() => cell.focus());
    fireEvent.keyDown(cell, { key: 'l' });
    await waitFor(() => expect(saveMarks).toHaveBeenCalled());
    expect(saveMarks).toHaveBeenCalledTimes(1);
    const [saves, batchId] = saveMarks.mock.calls[0];
    expect(batchId).toBeNull();
    expect(saves[0].mark).toMatchObject({
      sessionId: 'q1',
      studentUid: 'u1',
      ownerUid: 't',
      rosterIds: ['r1'],
      flags: ['late'],
    });
    expect(saves[0].history).toEqual([
      expect.objectContaining({
        field: 'flags',
        before: { flags: [] },
        after: { flags: ['late'] },
      }),
    ]);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith(
      'Marked Late for Ana',
      expect.any(Function)
    );

    await act(async () => {
      await (toast.mock.calls[0][1] as () => Promise<void>)();
    });
    expect(saveMarks).toHaveBeenCalledTimes(2);
    expect(saveMarks.mock.calls[1][0][0].mark.flags).toEqual([]);
  });

  it('clears an automatic flag by suppressing it', async () => {
    const { saveMarks } = setup();
    const cell = screen.getByLabelText('Adams, Ben, Unit quiz: 0%');
    act(() => cell.focus());
    fireEvent.keyDown(cell, { key: 'M' });
    await waitFor(() => expect(saveMarks).toHaveBeenCalled());
    expect(saveMarks.mock.calls[0][0][0].mark).toMatchObject({
      flags: [],
      suppressedAuto: ['missing'],
    });
  });
});
