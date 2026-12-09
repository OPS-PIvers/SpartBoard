// The run seed + import toast used to live in the settings drawer (R1 moved them to the widget body).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ProjectDefinition, WidgetData } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useProjectLibrary } from '@/hooks/useProjectLibrary';
import { runIdFor, useProjectRun } from '@/hooks/useProjectRun';
import { ProjectsWidget } from '@/components/widgets/Projects/Widget';

vi.mock('@/context/useAuth');
vi.mock('@/context/useDashboard');
vi.mock('@/hooks/useProjectLibrary');
vi.mock('@/hooks/useProjectRun');
const savedStandards = vi.hoisted(() => ({
  current: [] as { id: string; kind: 'standard'; label: string }[] | null,
}));
const saveColumnTargets = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/gradebook/useSavedStandards', () => ({
  useSavedStandards: () => ({ targets: savedStandards.current }),
}));
vi.mock('@/hooks/gradebook/useGradebookColumnWrites', () => ({
  saveColumnTargets,
}));
vi.mock(
  '@/components/common/library/assignStepper/AssignStandardsStep',
  () => ({
    AssignStandardsStep: ({
      onChange,
    }: {
      onChange: (
        next: { id: string; kind: 'standard'; label: string }[]
      ) => void;
    }) => (
      <button
        type="button"
        onClick={() =>
          onChange([
            { id: 'std-1', kind: 'standard', label: 'Quote accurately' },
          ])
        }
      >
        Pick standard
      </button>
    ),
  })
);

// Stands in for a library card's "Set up groups" click.
vi.mock('@/components/widgets/Projects/components/ProjectsManager', () => ({
  ProjectsManager: ({
    onSetupGroups,
  }: {
    onSetupGroups: (projectId: string) => void;
  }) => (
    <button type="button" onClick={() => onSetupGroups('project-a')}>
      Set up groups
    </button>
  ),
}));

// Stands in for the board's "Manage groups" menu item.
vi.mock('@/components/widgets/Projects/components/ProjectBoardView', () => ({
  ProjectBoardView: ({ onManageGroups }: { onManageGroups: () => void }) => (
    <button type="button" onClick={onManageGroups}>
      Manage groups
    </button>
  ),
}));

const projectA: ProjectDefinition = {
  id: 'project-a',
  title: 'Ecosystem poster',
  steps: [{ id: 'step-1', title: 'Research' }],
  createdAt: 1,
  updatedAt: 1,
};

const widget = {
  id: 'projects-1',
  type: 'projects',
  x: 0,
  y: 0,
  w: 620,
  h: 560,
  z: 1,
  config: { view: 'manager' },
} as unknown as WidgetData;

const ensureRun = vi.fn().mockResolvedValue(undefined);
const importGroups = vi.fn();
const addToast = vi.fn();
const updateWidget = vi.fn();

const pushedWidget = {
  ...widget,
  config: {
    view: 'manager',
    pendingImport: {
      rosterId: 'roster-1',
      at: 1,
      groups: [
        { name: 'A', studentIds: [] },
        { name: 'B', studentIds: [] },
      ],
    },
  },
} as unknown as WidgetData;

const openSetupAndCommit = async (): Promise<void> => {
  render(<ProjectsWidget widget={widget} />);
  fireEvent.click(screen.getByRole('button', { name: 'Set up groups' }));
  const addGroup = await screen.findByRole('button', { name: /Add group/ });
  fireEvent.click(addGroup);
  fireEvent.click(addGroup);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
};

// A Group Maker push still goes through the import dialog.
const importPushAndCommit = async (): Promise<void> => {
  const pushed = {
    ...widget,
    config: {
      view: 'manager',
      pendingImport: {
        rosterId: 'roster-1',
        at: 1,
        groups: [
          { name: 'A', studentIds: [] },
          { name: 'B', studentIds: [] },
        ],
      },
    },
  } as unknown as WidgetData;
  render(<ProjectsWidget widget={pushed} />);
  fireEvent.click(screen.getByRole('button', { name: 'Set up groups' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add 2 groups' }));
};

describe('Projects — setting up groups', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    savedStandards.current = [];
    saveColumnTargets.mockResolvedValue(undefined);
    (runIdFor as unknown as ReturnType<typeof vi.fn>).mockReturnValue('run-1');
    importGroups.mockResolvedValue({ groupsWritten: 2, membersResolved: 4 });
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: { uid: 'teacher-1' },
      orgId: 'orono',
      canAccessFeature: () => false,
    });
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      updateWidget,
      addToast,
      rosters: [
        {
          id: 'roster-1',
          name: 'Period 1',
          classlinkClassId: 'class-a',
          students: [],
        },
      ],
      viewerRosterId: 'roster-1',
      activeDashboard: { globalStyle: { fontFamily: 'sans' } },
    });
    (useProjectLibrary as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      projects: [projectA],
    });
    (useProjectRun as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      run: null,
      groups: [],
      ensureRun,
      importGroups,
    });
  });

  it('starts a new run for the project being set up', async () => {
    await openSetupAndCommit();
    await waitFor(() => expect(ensureRun).toHaveBeenCalledWith(projectA));
  });

  it('opens the board on the project it just set up', async () => {
    await openSetupAndCommit();
    await waitFor(() =>
      expect(updateWidget).toHaveBeenCalledWith(
        'projects-1',
        {
          config: expect.objectContaining({
            view: 'board',
            projectId: 'project-a',
          }) as object,
        },
        { pickItem: true }
      )
    );
  });

  it('saves the groups built in the group manager', async () => {
    await openSetupAndCommit();
    await waitFor(() => expect(importGroups).toHaveBeenCalled());
    const [entries, deleteIds] = importGroups.mock.calls[0] as [
      { name: string; classId: string }[],
      string[],
    ];
    expect(entries.map((e) => e.name)).toEqual(['Group 1', 'Group 2']);
    expect(entries[0].classId).toBe('class-a');
    expect(deleteIds).toEqual([]);
  });

  it('sends a waiting Group Maker push through the import dialog from the board too', async () => {
    const onBoard = {
      ...widget,
      config: {
        view: 'board',
        projectId: 'project-a',
        pendingImport: {
          rosterId: 'roster-1',
          at: 1,
          groups: [{ name: 'A', studentIds: [] }],
        },
      },
    } as unknown as WidgetData;
    render(<ProjectsWidget widget={onBoard} />);
    fireEvent.click(screen.getByRole('button', { name: 'Manage groups' }));
    expect(
      await screen.findByRole('button', { name: 'Add 1 group' })
    ).toBeInTheDocument();
  });

  it('calls a hand-built roster import a tracker rather than reporting no students', async () => {
    importGroups.mockResolvedValue({ groupsWritten: 11, membersResolved: 0 });
    await importPushAndCommit();

    await waitFor(() => expect(addToast).toHaveBeenCalled());
    const [message, tone] = addToast.mock.calls.at(-1) as [string, string];
    expect(message).toContain('11 groups');
    // "0 students" reads as a failed import; it is a working teacher-only tracker.
    expect(message).not.toContain('0 students');
    expect(message).toContain('you track them yourself');
    expect(tone).toBe('info');
  });

  it('tags the project run with the standards picked in the dialog', async () => {
    render(<ProjectsWidget widget={pushedWidget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Set up groups' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Pick standard' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 groups' }));

    await waitFor(() => expect(saveColumnTargets).toHaveBeenCalled());
    expect(saveColumnTargets).toHaveBeenCalledWith(
      'teacher-1',
      'run-1',
      'projects',
      [{ id: 'std-1', kind: 'standard', label: 'Quote accurately' }]
    );
    expect(ensureRun.mock.invocationCallOrder[0]).toBeLessThan(
      saveColumnTargets.mock.invocationCallOrder[0]
    );
  });

  it('leaves the column alone when the standards did not change', async () => {
    savedStandards.current = [
      { id: 'std-1', kind: 'standard', label: 'Quote accurately' },
    ];
    render(<ProjectsWidget widget={pushedWidget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Set up groups' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Add 2 groups' })
    );

    await waitFor(() => expect(importGroups).toHaveBeenCalled());
    expect(saveColumnTargets).not.toHaveBeenCalled();
  });

  it('keeps the groups and says so when the standards cannot be saved', async () => {
    saveColumnTargets.mockRejectedValue(new Error('denied'));
    render(<ProjectsWidget widget={pushedWidget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Set up groups' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Pick standard' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 groups' }));

    await waitFor(() => expect(importGroups).toHaveBeenCalled());
    expect(addToast).toHaveBeenCalledWith(
      'Standards could not be saved.',
      'error'
    );
  });

  it('offers no Standards field when the saved tags could not be read', async () => {
    savedStandards.current = null;
    render(<ProjectsWidget widget={pushedWidget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Set up groups' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Add 2 groups' })
    );
    expect(screen.queryByRole('button', { name: 'Pick standard' })).toBeNull();
    await waitFor(() => expect(importGroups).toHaveBeenCalled());
    expect(saveColumnTargets).not.toHaveBeenCalled();
  });
});
