import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { RosterEditorModal } from './RosterEditorModal';
import { ClassRoster, Student } from '@/types';
import {
  ViewAsContext,
  type ViewAsContextValue,
} from '@/context/ViewAsContextValue';
import {
  DialogContext,
  type DialogContextValue,
} from '@/context/DialogContextValue';

const saveShared = vi.hoisted(() => vi.fn());
vi.mock('firebase/functions', async (original) => ({
  ...(await original<typeof import('firebase/functions')>()),
  httpsCallable: () => saveShared,
}));
vi.mock('@/hooks/useTeacherSharedAccommodations', () => {
  const none = { wide: null, cls: null };
  const sets = {
    c1: { 'src-1': none, 'src-2': none },
    t1: { 'test:old@x.org': none, 'test:new@x.org': none },
  };
  return { useTeacherSharedAccommodations: () => sets };
});
vi.mock('@/context/AuthContextValue', async (original) => {
  const { createContext } = await import('react');
  return {
    ...(await original<typeof import('@/context/AuthContextValue')>()),
    AuthContext: createContext({ user: { uid: 'u1' } }),
  };
});
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: null }),
}));
vi.mock('@/components/studentPhotos/StudentPhotoPicker', () => ({
  StudentPhotoButton: () => null,
  StudentPhotoPickerProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));

vi.mock('@/components/common/library/assignStepper/SupportsEditor', () => ({
  SupportsEditor: () => null,
}));

const saveClassButton = () =>
  screen.queryByRole('button', { name: /^save$/i }) ??
  screen.getByRole('button', { name: /^back to my classes$/i });

async function toggleColumn(
  user: ReturnType<typeof userEvent.setup>,
  name: RegExp
) {
  await user.click(screen.getByRole('button', { name: /^columns$/i }));
  await user.click(screen.getByRole('menuitemcheckbox', { name }));
  await user.keyboard('{Escape}');
}

describe('RosterEditorModal', () => {
  it('renders empty state for a new roster', async () => {
    const user = userEvent.setup();
    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    expect(screen.getByPlaceholderText(/class name/i)).toBeInTheDocument();
    expect(screen.getByText(/no students yet/i)).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText(/^first name$/i)
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^columns$/i }));
    expect(
      screen.getByRole('menuitemcheckbox', { name: /last name/i })
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('menuitemcheckbox', { name: /group restrictions/i })
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('menuitemcheckbox', { name: /quiz pin/i })
    ).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getByRole('menuitemcheckbox', { name: /email/i })
    ).toHaveAttribute('aria-checked', 'false');
  });

  it('does not offer the Accommodations tab for a brand-new roster', () => {
    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    expect(
      screen.queryByRole('tab', { name: /accommodations/i })
    ).not.toBeInTheDocument();
  });

  it('adds a row via "Add Student" and shows dual name fields by default', async () => {
    const user = userEvent.setup();
    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /add student/i }));
    expect(screen.getByPlaceholderText(/^first name$/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/^last name$/i)).toBeInTheDocument();
    await toggleColumn(user, /last name/i);
    expect(screen.getByPlaceholderText(/^full name$/i)).toBeInTheDocument();
  });

  it('calls onSave with single-field full names and closes', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={onClose}
        onSave={onSave}
      />
    );

    await user.type(screen.getByPlaceholderText(/class name/i), 'New Class');

    await toggleColumn(user, /last name/i);

    await user.click(screen.getByRole('button', { name: /add student/i }));
    await user.type(screen.getByPlaceholderText(/^full name$/i), 'Alice Smith');
    await user.click(screen.getByRole('button', { name: /add student/i }));
    const nameInputs = screen.getAllByPlaceholderText(/^full name$/i);
    await user.type(nameInputs[1], 'Bob Jones');

    await user.click(saveClassButton());

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('New Class', [
        expect.objectContaining({ firstName: 'Alice Smith', lastName: '' }),
        expect.objectContaining({ firstName: 'Bob Jones', lastName: '' }),
      ]);
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('says a read-only View as save was not saved instead of blaming Drive', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockRejectedValue(new Error('View-only'));
    const onClose = vi.fn();
    const viewAs = { readOnly: true } as ViewAsContextValue;

    render(
      <ViewAsContext.Provider value={viewAs}>
        <RosterEditorModal
          isOpen={true}
          roster={null}
          onClose={onClose}
          onSave={onSave}
        />
      </ViewAsContext.Provider>
    );

    await user.type(screen.getByPlaceholderText(/class name/i), 'New Class');
    await user.click(saveClassButton());

    expect(
      await screen.findByText(/read-only in view as/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/google drive/i)).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('calls onSave with split first/last names when in dual mode', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [],
      driveFileId: null,
      studentCount: 0,
      createdAt: Date.now(),
    };

    render(
      <RosterEditorModal
        isOpen={true}
        roster={existing}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );

    await user.click(screen.getByRole('button', { name: /add student/i }));

    const firstInputs = screen.getAllByPlaceholderText(/^first name$/i);
    const lastInputs = screen.getAllByPlaceholderText(/^last name$/i);
    await user.type(firstInputs[0], 'Alice');
    await user.type(lastInputs[0], 'Smith');

    await user.click(screen.getByRole('button', { name: /add student/i }));
    const firsts2 = screen.getAllByPlaceholderText(/^first name$/i);
    const lasts2 = screen.getAllByPlaceholderText(/^last name$/i);
    await user.type(firsts2[1], 'Bob');
    await user.type(lasts2[1], 'Jones');

    await user.click(saveClassButton());

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        'Existing Class',
        expect.arrayContaining([
          expect.objectContaining({ firstName: 'Alice', lastName: 'Smith' }),
          expect.objectContaining({ firstName: 'Bob', lastName: 'Jones' }),
        ])
      );
    });
  });

  it('drops the student entry when their only accommodation is cleared', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [
        { id: 's1', firstName: 'Alice', lastName: 'Smith', pin: '01' },
      ],
      defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
      driveFileId: null,
      studentCount: 1,
      createdAt: Date.now(),
    };

    render(
      <RosterEditorModal
        isOpen={true}
        roster={existing}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );

    await user.click(screen.getByRole('tab', { name: /accommodations/i }));
    await user.click(
      screen.getByRole('button', {
        name: 'Edit accommodations for Smith, Alice',
      })
    );
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Time limit' })).getByRole(
        'radio',
        { name: 'Same as class' }
      )
    );
    await user.click(saveClassButton());

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        'Existing Class',
        expect.any(Array),
        undefined,
        {}
      );
    });
  });

  it('writes only the students it changed on top of the latest saved overrides', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [
        { id: 's1', firstName: 'Alice', lastName: 'Smith', pin: '01' },
        { id: 's2', firstName: 'Bo', lastName: 'Jones', pin: '02' },
      ],
      defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
      driveFileId: null,
      studentCount: 2,
      createdAt: Date.now(),
    };
    const props = { isOpen: true, onClose: vi.fn(), onSave };
    const { rerender } = render(
      <RosterEditorModal roster={existing} {...props} />
    );
    rerender(
      <RosterEditorModal
        roster={{
          ...existing,
          defaultOverridesByStudentId: {
            s1: { timeMultiplier: 2 },
            s2: { readAloud: true },
          },
        }}
        {...props}
      />
    );
    await user.click(screen.getByRole('tab', { name: /accommodations/i }));
    await user.click(
      screen.getByRole('button', {
        name: 'Edit accommodations for Smith, Alice',
      })
    );
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Time limit' })).getByRole(
        'radio',
        { name: 'Same as class' }
      )
    );
    await user.click(saveClassButton());
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        'Existing Class',
        expect.any(Array),
        undefined,
        { s2: { readAloud: true } }
      );
    });
  });

  it('keeps a group changed elsewhere when it saves other group edits', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [
        { id: 's1', firstName: 'Alice', lastName: 'Smith', pin: '01' },
        { id: 's2', firstName: 'Bob', lastName: 'Jones', pin: '02' },
      ],
      groups: [{ id: 'g1', name: 'Reading Group A', studentIds: ['s1'] }],
      driveFileId: null,
      studentCount: 2,
      createdAt: Date.now(),
    };
    const props = { isOpen: true, onClose: vi.fn(), onSave };
    const { rerender } = render(
      <RosterEditorModal roster={existing} {...props} />
    );
    rerender(
      <RosterEditorModal
        roster={{
          ...existing,
          groups: [
            { id: 'g1', name: 'Reading Group A', studentIds: ['s1', 's2'] },
          ],
        }}
        {...props}
      />
    );
    await user.click(screen.getByRole('tab', { name: /groups/i }));
    await user.click(screen.getByRole('button', { name: /split class/i }));
    await user.click(screen.getByRole('button', { name: /create groups/i }));
    await user.click(saveClassButton());
    await waitFor(() => expect(onSave).toHaveBeenCalled());

    const groups = onSave.mock.calls[0][2] as ClassRoster['groups'];
    expect(groups?.[0]).toEqual({
      id: 'g1',
      name: 'Reading Group A',
      studentIds: ['s1', 's2'],
    });
    expect(groups).toHaveLength(3);
  });

  it('shows accommodations changed elsewhere once its own save has merged them', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [
        { id: 's1', firstName: 'Alice', lastName: 'Smith', pin: '01' },
        { id: 's2', firstName: 'Bo', lastName: 'Jones', pin: '02' },
      ],
      defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
      driveFileId: null,
      studentCount: 2,
      createdAt: Date.now(),
    };
    const props = { isOpen: true, onClose: vi.fn(), onSave };
    const { rerender } = render(
      <RosterEditorModal roster={existing} {...props} />
    );
    rerender(
      <RosterEditorModal
        roster={{
          ...existing,
          defaultOverridesByStudentId: {
            s1: { timeMultiplier: 2 },
            s2: { readAloud: true },
          },
        }}
        {...props}
      />
    );
    await user.click(screen.getByRole('tab', { name: /accommodations/i }));
    await user.click(
      screen.getByRole('button', {
        name: 'Edit accommodations for Smith, Alice',
      })
    );
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Time limit' })).getByRole(
        'radio',
        { name: 'Same as class' }
      )
    );
    await user.click(saveClassButton());
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(
      await screen.findByRole('tab', { name: /accommodations \(1\)/i })
    ).toBeInTheDocument();
  });

  it('calls onSave exactly once on a plain student edit (no groups touched)', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [],
      groups: [{ id: 'g1', name: 'Group A', studentIds: [] }],
      driveFileId: null,
      studentCount: 0,
      createdAt: Date.now(),
    };

    render(
      <RosterEditorModal
        isOpen={true}
        roster={existing}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );

    await user.click(screen.getByRole('button', { name: /add student/i }));
    const firstInputs = screen.getAllByPlaceholderText(/^first name$/i);
    await user.type(firstInputs[0], 'Alice');

    await user.click(saveClassButton());

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave.mock.calls[0]).toHaveLength(2);
  });

  it('drops a deleted student from the group member count without waiting for a save', async () => {
    const user = userEvent.setup();
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [
        { id: 's1', firstName: 'Alice', lastName: 'Smith', pin: '01' },
        { id: 's2', firstName: 'Bob', lastName: 'Jones', pin: '02' },
      ],
      groups: [{ id: 'g1', name: 'Group A', studentIds: ['s1', 's2'] }],
      driveFileId: null,
      studentCount: 2,
      createdAt: Date.now(),
    };

    render(
      <RosterEditorModal
        isOpen={true}
        roster={existing}
        onClose={vi.fn()}
        onSave={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const removeButtons = screen.getAllByRole('button', {
      name: /remove student/i,
    });
    await user.click(removeButtons[0]);

    await user.click(screen.getByRole('tab', { name: /groups/i }));
    expect(screen.getByText('1 student')).toBeInTheDocument();
  });

  it('splits the class into N named groups covering every student', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: Array.from({ length: 6 }, (_, i) => ({
        id: `s${i}`,
        firstName: `Kid${i}`,
        lastName: 'X',
        pin: String(i).padStart(2, '0'),
      })),
      groups: [],
      driveFileId: null,
      studentCount: 6,
      createdAt: Date.now(),
    };

    render(
      <RosterEditorModal
        isOpen={true}
        roster={existing}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );

    await user.click(screen.getByRole('tab', { name: /groups/i }));
    await user.click(screen.getByRole('button', { name: /split class/i }));

    const nameField = screen.getByLabelText(/group name/i);
    expect((nameField as HTMLInputElement).value).toMatch(/^Teams – /);
    await user.clear(nameField);
    await user.type(nameField, 'Teams');

    const countField = screen.getByLabelText(/^groups$/i);
    await user.clear(countField);
    await user.type(countField, '3');
    await user.click(screen.getByRole('button', { name: /create groups/i }));

    await user.click(saveClassButton());
    await waitFor(() => expect(onSave).toHaveBeenCalled());

    const groups = onSave.mock.calls[0][2] as ClassRoster['groups'];
    expect(groups).toHaveLength(3);
    expect(groups?.map((g) => g.name)).toEqual([
      'Teams (1)',
      'Teams (2)',
      'Teams (3)',
    ]);
    const assigned = groups?.flatMap((g) => g.studentIds) ?? [];
    expect(assigned.slice().sort()).toEqual([
      's0',
      's1',
      's2',
      's3',
      's4',
      's5',
    ]);
  });

  it('offers a single "New Group" CTA on the empty groups tab', async () => {
    const user = userEvent.setup();
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [
        { id: 's1', firstName: 'Alice', lastName: 'Smith', pin: '01' },
        { id: 's2', firstName: 'Bob', lastName: 'Jones', pin: '02' },
      ],
      groups: [],
      driveFileId: null,
      studentCount: 2,
      createdAt: Date.now(),
    };

    render(
      <RosterEditorModal
        isOpen={true}
        roster={existing}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    await user.click(screen.getByRole('tab', { name: /groups/i }));
    expect(screen.getAllByRole('button', { name: /new group/i })).toHaveLength(
      1
    );
    expect(
      screen.getByRole('button', { name: /split class/i })
    ).toBeInTheDocument();
  });

  it('keeps existing groups when splitting', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [
        { id: 's1', firstName: 'Alice', lastName: 'Smith', pin: '01' },
        { id: 's2', firstName: 'Bob', lastName: 'Jones', pin: '02' },
      ],
      groups: [{ id: 'g1', name: 'Reading Group A', studentIds: ['s1'] }],
      driveFileId: null,
      studentCount: 2,
      createdAt: Date.now(),
    };

    render(
      <RosterEditorModal
        isOpen={true}
        roster={existing}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );

    await user.click(screen.getByRole('tab', { name: /groups/i }));
    await user.click(screen.getByRole('button', { name: /split class/i }));
    await user.click(screen.getByRole('button', { name: /create groups/i }));
    await user.click(saveClassButton());
    await waitFor(() => expect(onSave).toHaveBeenCalled());

    const groups = onSave.mock.calls[0][2] as ClassRoster['groups'];
    expect(groups?.[0]).toEqual({
      id: 'g1',
      name: 'Reading Group A',
      studentIds: ['s1'],
    });
    expect(groups).toHaveLength(3);
  });

  it('splits full names when toggling single → dual', async () => {
    const user = userEvent.setup();
    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    await toggleColumn(user, /last name/i);

    await user.click(screen.getByRole('button', { name: /add student/i }));
    await user.type(screen.getByPlaceholderText(/^full name$/i), 'Alice Smith');
    await user.click(screen.getByRole('button', { name: /add student/i }));
    let names = screen.getAllByPlaceholderText(/^full name$/i);
    await user.type(names[1], 'Bob Jones');
    await user.click(screen.getByRole('button', { name: /add student/i }));
    names = screen.getAllByPlaceholderText(/^full name$/i);
    await user.type(names[2], 'Charlie');

    await toggleColumn(user, /last name/i);

    const firsts = screen.getAllByPlaceholderText(/^first name$/i);
    const lasts = screen.getAllByPlaceholderText(/^last name$/i);
    expect(firsts[0]).toHaveValue('Alice');
    expect(lasts[0]).toHaveValue('Smith');
    expect(firsts[1]).toHaveValue('Bob');
    expect(lasts[1]).toHaveValue('Jones');
    expect(firsts[2]).toHaveValue('Charlie');
    expect(lasts[2]).toHaveValue('');
  });

  it('merges names when toggling dual → single', async () => {
    const user = userEvent.setup();
    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /add student/i }));
    await user.type(screen.getByPlaceholderText(/^first name$/i), 'Alice');
    await user.type(screen.getByPlaceholderText(/^last name$/i), 'Smith');

    await user.click(screen.getByRole('button', { name: /add student/i }));
    const firsts = screen.getAllByPlaceholderText(/^first name$/i);
    const lasts = screen.getAllByPlaceholderText(/^last name$/i);
    await user.type(firsts[1], 'Bob');
    await user.type(lasts[1], 'Jones');

    await toggleColumn(user, /last name/i);

    const fullNames = screen.getAllByPlaceholderText(/^full name$/i);
    expect(fullNames[0]).toHaveValue('Alice Smith');
    expect(fullNames[1]).toHaveValue('Bob Jones');
  });

  it('hides the PIN column by default and toggles it from the Columns menu', async () => {
    const user = userEvent.setup();
    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /add student/i }));
    expect(screen.queryByPlaceholderText('01')).not.toBeInTheDocument();

    await toggleColumn(user, /quiz pin/i);
    expect(screen.getByPlaceholderText('01')).toBeInTheDocument();

    await toggleColumn(user, /quiz pin/i);
    expect(screen.queryByPlaceholderText('01')).not.toBeInTheDocument();
  });

  it('persists PINs through save', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );

    await user.type(screen.getByPlaceholderText(/class name/i), 'PIN Class');

    await toggleColumn(user, /quiz pin/i);
    await user.click(screen.getByRole('button', { name: /add student/i }));
    await user.type(screen.getByPlaceholderText(/^first name$/i), 'Alice');
    await user.click(screen.getByRole('button', { name: /add student/i }));
    const nameInputs = screen.getAllByPlaceholderText(/^first name$/i);
    await user.type(nameInputs[1], 'Bob');

    const pinInputs = screen.getAllByPlaceholderText('01');
    await user.type(pinInputs[0], '12');
    await user.type(pinInputs[1], '42');

    await user.click(saveClassButton());

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('PIN Class', [
        expect.objectContaining({ firstName: 'Alice', pin: '12' }),
        expect.objectContaining({ firstName: 'Bob', pin: '42' }),
      ]);
    });
  });

  it('shows duplicate PIN warning', async () => {
    const user = userEvent.setup();
    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    await toggleColumn(user, /quiz pin/i);
    await user.click(screen.getByRole('button', { name: /add student/i }));
    await user.type(screen.getByPlaceholderText(/^first name$/i), 'Alice');
    await user.click(screen.getByRole('button', { name: /add student/i }));
    const names = screen.getAllByPlaceholderText(/^first name$/i);
    await user.type(names[1], 'Bob');

    const pinInputs = screen.getAllByPlaceholderText('01');
    await user.type(pinInputs[0], '42');
    await user.type(pinInputs[1], '42');

    await waitFor(() => {
      expect(screen.getByText(/duplicate pins/i)).toBeInTheDocument();
    });
  });

  it('offers to show the hidden PIN column when PINs repeat', async () => {
    const user = userEvent.setup();
    render(
      <RosterEditorModal
        isOpen={true}
        roster={{
          id: 'r1',
          name: 'Room 112',
          driveFileId: null,
          studentCount: 2,
          createdAt: 0,
          students: [
            { id: 's1', firstName: 'Ava', lastName: 'A', pin: '07' },
            { id: 's2', firstName: 'Ben', lastName: 'B', pin: '07' },
          ],
        }}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    expect(screen.queryByPlaceholderText('01')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /show pins/i }));
    expect(screen.getAllByPlaceholderText('01')).toHaveLength(2);
  });

  it('does not call onSave when name is empty', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );

    const saveBtn = saveClassButton();
    expect(saveBtn).toBeDisabled();
    await user.click(saveBtn);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('removes a row when delete button is clicked', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );

    await user.type(screen.getByPlaceholderText(/class name/i), 'Delete Test');

    await user.click(screen.getByRole('button', { name: /add student/i }));
    await user.type(screen.getByPlaceholderText(/^first name$/i), 'Alice');
    await user.click(screen.getByRole('button', { name: /add student/i }));
    const names = screen.getAllByPlaceholderText(/^first name$/i);
    await user.type(names[1], 'Bob');

    const removeButtons = screen.getAllByRole('button', {
      name: /remove student/i,
    });
    await user.click(removeButtons[0]);

    await user.click(saveClassButton());

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('Delete Test', [
        expect.objectContaining({ firstName: 'Bob' }),
      ]);
    });
  });

  it('keeps the modal open and surfaces an alert when the save rejects', async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, 'error')
      // eslint-disable-next-line @typescript-eslint/no-empty-function
      .mockImplementation(() => {});
    const onClose = vi.fn();
    const onSave = vi
      .fn()
      .mockRejectedValue(new Error('Failed to save roster changes to Drive'));

    render(
      <RosterEditorModal
        isOpen={true}
        roster={null}
        onClose={onClose}
        onSave={onSave}
      />
    );

    await user.type(screen.getByPlaceholderText(/class name/i), 'Doomed');
    await user.click(saveClassButton());

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent(/could not save/i);
    expect(onClose).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  describe('Accommodations set elsewhere', () => {
    const base: ClassRoster = {
      id: 'r1',
      name: 'Existing Class',
      students: [
        { id: 's1', firstName: 'Alice', lastName: 'Smith', pin: '01' },
        { id: 's2', firstName: 'Bo', lastName: 'Diddley', pin: '02' },
      ],
      driveFileId: null,
      studentCount: 2,
      createdAt: Date.now(),
    };
    it('shows a support staff change that arrives while Edit Class is open', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const { rerender } = render(
        <RosterEditorModal
          isOpen
          roster={base}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await user.click(screen.getByRole('tab', { name: /accommodations/i }));
      expect(screen.queryByText(/2x time/)).toBeNull();
      rerender(
        <RosterEditorModal
          isOpen
          roster={{
            ...base,
            defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
          }}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      expect(screen.getByText(/2x time/)).toBeInTheDocument();
      expect(
        screen.getByRole('tab', { name: /accommodations \(1\)/i })
      ).toBeInTheDocument();
    });

    it("keeps the teacher's unsaved edit for one student and takes the arrival for another", async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const roster: ClassRoster = {
        ...base,
        defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
      };
      const { rerender } = render(
        <RosterEditorModal
          isOpen
          roster={roster}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await user.click(screen.getByRole('tab', { name: /accommodations/i }));
      await user.click(
        screen.getByRole('button', {
          name: 'Edit accommodations for Smith, Alice',
        })
      );
      await user.click(
        within(
          screen.getByRole('radiogroup', { name: 'Time limit' })
        ).getByRole('radio', { name: 'Same as class' })
      );
      rerender(
        <RosterEditorModal
          isOpen
          roster={{
            ...roster,
            defaultOverridesByStudentId: {
              s1: { timeMultiplier: 2 },
              s2: { timeMultiplier: 'unlimited' },
            },
          }}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await user.click(saveClassButton());
      await waitFor(() => expect(onSave).toHaveBeenCalled());
      const overrides = onSave.mock.calls.at(-1)?.[3] as Record<
        string,
        unknown
      >;
      expect(overrides).toEqual({ s2: { timeMultiplier: 'unlimited' } });
    });

    it("takes an arriving setting while keeping the teacher's edit to another", async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const roster: ClassRoster = {
        ...base,
        defaultOverridesByStudentId: {
          s1: { timeMultiplier: 2, language: 'es' },
        },
      };
      const { rerender } = render(
        <RosterEditorModal
          isOpen
          roster={roster}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await user.click(screen.getByRole('tab', { name: /accommodations/i }));
      await user.click(
        screen.getByRole('button', {
          name: 'Edit accommodations for Smith, Alice',
        })
      );
      await user.click(
        within(
          screen.getByRole('radiogroup', { name: 'Time limit' })
        ).getByRole('radio', { name: 'Same as class' })
      );
      rerender(
        <RosterEditorModal
          isOpen
          roster={{
            ...roster,
            defaultOverridesByStudentId: {
              s1: { timeMultiplier: 2, language: 'fr' },
            },
          }}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await user.click(saveClassButton());
      await waitFor(() => expect(onSave).toHaveBeenCalled());
      expect(onSave.mock.calls.at(-1)?.[3]).toEqual({ s1: { language: 'fr' } });
    });

    it("does not save an arrival back as the teacher's own change", async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const { rerender } = render(
        <RosterEditorModal
          isOpen
          roster={base}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      rerender(
        <RosterEditorModal
          isOpen
          roster={{
            ...base,
            defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
          }}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await user.type(screen.getByDisplayValue('Existing Class'), 'x');
      await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 4000 });
      expect(onSave.mock.calls.at(-1)).toHaveLength(2);
    });
  });

  describe('Bell period', () => {
    const existing: ClassRoster = {
      id: 'r1',
      name: 'Period 3 Bio',
      students: [],
      driveFileId: null,
      studentCount: 0,
      createdAt: 0,
    };
    const options = [
      { buildingId: 'high', periodId: 'P1', label: 'Period 1' },
      { buildingId: 'high', periodId: 'P3', label: 'Period 3' },
    ];

    it('is hidden when the host passes no options', () => {
      render(
        <RosterEditorModal
          isOpen
          roster={existing}
          onClose={vi.fn()}
          onSave={vi.fn()}
        />
      );
      expect(screen.queryByLabelText(/bell period/i)).not.toBeInTheDocument();
    });

    it('saves a picked period, and writes nothing when untouched', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn();
      const { unmount } = render(
        <RosterEditorModal
          isOpen
          roster={existing}
          onClose={vi.fn()}
          onSave={onSave}
          bellPeriodOptions={options}
        />
      );
      await user.click(saveClassButton());
      expect(onSave).not.toHaveBeenCalled();
      unmount();

      render(
        <RosterEditorModal
          isOpen
          roster={existing}
          onClose={vi.fn()}
          onSave={onSave}
          bellPeriodOptions={options}
        />
      );
      await user.selectOptions(
        screen.getByLabelText(/bell period/i),
        'high|P3'
      );
      await user.click(saveClassButton());
      expect(onSave).toHaveBeenLastCalledWith(
        'Period 3 Bio',
        [],
        undefined,
        undefined,
        { buildingId: 'high', periodId: 'P3' }
      );
    });

    it('clears a saved tag to null and keeps an orphaned one selectable', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn();
      render(
        <RosterEditorModal
          isOpen
          roster={{
            ...existing,
            bellPeriod: { buildingId: 'middle', periodId: 'P7' },
          }}
          onClose={vi.fn()}
          onSave={onSave}
          bellPeriodOptions={options}
        />
      );
      const select = screen.getByLabelText<HTMLSelectElement>(/bell period/i);
      expect(select.value).toBe('middle|P7');
      await user.selectOptions(select, '');
      await user.click(saveClassButton());
      expect(onSave).toHaveBeenLastCalledWith(
        'Period 3 Bio',
        [],
        undefined,
        undefined,
        null
      );
    });
  });

  describe('Autosave', () => {
    const existing: ClassRoster = {
      id: 'r-auto',
      name: 'Period 2',
      driveFileId: null,
      studentCount: 1,
      createdAt: 0,
      students: [{ id: 's1', firstName: 'Ada', lastName: 'Lovelace', pin: '' }],
    };

    it('saves an edit on its own, keeps the modal open and shows Saved', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();
      render(
        <RosterEditorModal
          isOpen
          roster={existing}
          onClose={onClose}
          onSave={onSave}
        />
      );
      expect(screen.queryByRole('button', { name: /^save$/i })).toBeNull();
      expect(screen.getByRole('status')).toHaveTextContent('Saved');
      await user.type(screen.getByDisplayValue('Ada'), 'm');
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1), {
        timeout: 4000,
      });
      const [, students] = onSave.mock.calls[0] as [string, Student[]];
      expect(students[0]).toMatchObject({ firstName: 'Adam', pin: '01' });
      await waitFor(
        () => expect(screen.getByRole('status')).toHaveTextContent('Saved'),
        { timeout: 4000 }
      );
      await toggleColumn(user, /quiz pin/i);
      expect(screen.getByDisplayValue('01')).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('writes pending edits before closing', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();
      render(
        <RosterEditorModal
          isOpen
          roster={existing}
          onClose={onClose}
          onSave={onSave}
        />
      );
      const nameInput = screen.getByDisplayValue('Period 2');
      await user.clear(nameInput);
      await user.type(nameInput, 'Period 4');
      await user.click(
        screen.getByRole('button', { name: /^back to my classes$/i })
      );
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave.mock.calls[0][0]).toBe('Period 4');
    });

    it('stays open with the error when a save fails', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockRejectedValue(new Error('drive down'));
      const onClose = vi.fn();
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      render(
        <RosterEditorModal
          isOpen
          roster={existing}
          onClose={onClose}
          onSave={onSave}
        />
      );
      await user.type(screen.getByDisplayValue('Ada'), 'm');
      await waitFor(
        () => expect(screen.getByText(/couldn.t save/i)).toBeInTheDocument(),
        { timeout: 4000 }
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not save this class/i
      );
      expect(onClose).not.toHaveBeenCalled();
    });

    it('never saves a class whose file failed to load', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();
      render(
        <RosterEditorModal
          isOpen
          roster={{ ...existing, students: [], loadError: 'Drive 429' }}
          onClose={onClose}
          onSave={onSave}
        />
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to load');
      const nameInput = screen.getByDisplayValue('Period 2');
      await user.type(nameInput, 'x');
      await user.click(
        screen.getByRole('button', { name: /^back to my classes$/i })
      );
      expect(onClose).toHaveBeenCalled();
      expect(onSave).not.toHaveBeenCalled();
    });

    it('never autosaves a class that opened unloaded, even after it loads', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();
      const { rerender } = render(
        <RosterEditorModal
          isOpen
          roster={{ ...existing, students: [], loadError: 'Drive 429' }}
          onClose={onClose}
          onSave={onSave}
        />
      );
      rerender(
        <RosterEditorModal
          isOpen
          roster={{
            ...existing,
            students: [
              { id: 's1', firstName: 'Ada', lastName: 'L', pin: '01' },
            ],
          }}
          onClose={onClose}
          onSave={onSave}
        />
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to load');
      await user.type(screen.getByDisplayValue('Period 2'), 'x');
      await user.click(
        screen.getByRole('button', { name: /^back to my classes$/i })
      );
      expect(onClose).toHaveBeenCalled();
      expect(onSave).not.toHaveBeenCalled();
    });

    it('keeps a linked PIN as saved while it is typed, and replaces a short one after', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const linked: ClassRoster = {
        ...existing,
        students: [
          {
            id: 's1',
            firstName: 'Ada',
            lastName: 'Lovelace',
            pin: '654321',
            classLinkSourcedId: 'cl-1',
          },
        ],
      };
      render(
        <RosterEditorModal
          isOpen
          roster={linked}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await toggleColumn(user, /quiz pin/i);
      const pinInput = screen.getByDisplayValue('654321');
      await user.clear(pinInput);
      await user.type(pinInput, '12');
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1), {
        timeout: 4000,
      });
      const [, first] = onSave.mock.calls[0] as [string, Student[]];
      expect(first[0].pin).toBe('654321');
      expect(pinInput).toHaveValue('12');
      await user.tab();
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2), {
        timeout: 4000,
      });
      const [, second] = onSave.mock.calls[1] as [string, Student[]];
      expect(second[0].pin).toMatch(/^\d{6}$/);
      expect(second[0].pin).not.toBe('654321');
    });

    it('saves a PIN typed in a focused field when the modal closes', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();
      render(
        <RosterEditorModal
          isOpen
          roster={{
            ...existing,
            students: [
              { id: 's1', firstName: 'Ada', lastName: 'Lovelace', pin: '07' },
            ],
          }}
          onClose={onClose}
          onSave={onSave}
        />
      );
      await toggleColumn(user, /quiz pin/i);
      const pinInput = screen.getByDisplayValue('07');
      await user.clear(pinInput);
      await user.type(pinInput, '42');
      expect(pinInput).toHaveFocus();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      const last = onSave.mock.calls.at(-1) as [string, Student[]];
      expect(last[1][0].pin).toBe('42');
    });

    it('stops saving and says so when the class changes under the open editor', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();
      const { rerender } = render(
        <RosterEditorModal
          isOpen
          roster={existing}
          onClose={onClose}
          onSave={onSave}
        />
      );
      rerender(
        <RosterEditorModal
          isOpen
          roster={{
            ...existing,
            students: [
              ...existing.students,
              { id: 's2', firstName: 'Bo', lastName: 'Diddley', pin: '02' },
            ],
          }}
          onClose={onClose}
          onSave={onSave}
        />
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        /class changed while it was open/i
      );
      await user.type(screen.getByDisplayValue('Period 2'), 'x');
      await user.click(
        screen.getByRole('button', { name: /^back to my classes$/i })
      );
      expect(onClose).toHaveBeenCalled();
      expect(onSave).not.toHaveBeenCalled();
    });

    it('does not mistake its own save for a change elsewhere', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const { rerender } = render(
        <RosterEditorModal
          isOpen
          roster={existing}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await user.type(screen.getByDisplayValue('Ada'), 'm');
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1), {
        timeout: 4000,
      });
      rerender(
        <RosterEditorModal
          isOpen
          roster={{
            ...existing,
            students: [
              { id: 's1', firstName: 'Adam', lastName: 'Lovelace', pin: '01' },
            ],
          }}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      expect(screen.queryByText(/changed while it was open/i)).toBeNull();
    });

    it('does not resend groups after a grouped student is deleted', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const roster: ClassRoster = {
        ...existing,
        students: [
          { id: 's1', firstName: 'Ada', lastName: 'Lovelace', pin: '01' },
          { id: 's2', firstName: 'Bo', lastName: 'Diddley', pin: '02' },
        ],
        groups: [{ id: 'g', name: 'G', studentIds: ['s2'] }],
      };
      const { rerender } = render(
        <RosterEditorModal
          isOpen
          roster={roster}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await user.click(
        screen.getAllByRole('button', { name: /remove student/i })[1]
      );
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1), {
        timeout: 4000,
      });
      expect(onSave.mock.calls[0][2]).toEqual([
        { id: 'g', name: 'G', studentIds: [] },
      ]);
      rerender(
        <RosterEditorModal
          isOpen
          roster={{
            ...roster,
            students: [roster.students[0]],
            groups: [{ id: 'g', name: 'G', studentIds: [] }],
          }}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      await user.type(screen.getByDisplayValue('Ada'), 'm');
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2), {
        timeout: 4000,
      });
      expect(onSave.mock.calls[1]).toHaveLength(2);
    });
  });
});

describe('RosterEditorModal with changes made elsewhere', () => {
  const existing: ClassRoster = {
    id: 'r1',
    name: 'Existing Class',
    students: [
      { id: 's1', firstName: 'Alice', lastName: 'Smith', pin: '01' },
      { id: 's2', firstName: 'Bo', lastName: 'Jones', pin: '02' },
    ],
    groups: [{ id: 'g1', name: 'Group A', studentIds: ['s1'] }],
    driveFileId: null,
    studentCount: 2,
    createdAt: 1,
  };
  const withNewStudent: ClassRoster = {
    ...existing,
    students: [
      ...existing.students,
      { id: 's3', firstName: 'Cy', lastName: 'Lee', pin: '03' },
    ],
  };
  const withRenamedGroup: ClassRoster = {
    ...existing,
    groups: [{ id: 'g1', name: 'Group B', studentIds: ['s1'] }],
  };

  const setup = () => {
    const showConfirm = vi.fn().mockResolvedValue(false);
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const ui = (roster: ClassRoster) => (
      <DialogContext.Provider
        value={{ showConfirm } as unknown as DialogContextValue}
      >
        <RosterEditorModal
          isOpen
          roster={roster}
          onClose={onClose}
          onSave={onSave}
        />
      </DialogContext.Provider>
    );
    const view = render(ui(existing));
    return {
      showConfirm,
      onSave,
      onClose,
      arrive: (roster: ClassRoster) => view.rerender(ui(roster)),
    };
  };

  const back = () =>
    screen.getByRole('button', { name: /^back to my classes$/i });

  it('shows a group changed elsewhere without writing the class back', async () => {
    const user = userEvent.setup();
    const { arrive, onSave, onClose, showConfirm } = setup();
    await user.click(screen.getByRole('tab', { name: /groups/i }));
    arrive(withRenamedGroup);
    expect(await screen.findByText('Group B')).toBeInTheDocument();
    await user.click(back());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).not.toHaveBeenCalled();
    expect(showConfirm).not.toHaveBeenCalled();
  });

  it('confirms before dropping edits once the class changed elsewhere', async () => {
    const user = userEvent.setup();
    const { arrive, onSave, onClose, showConfirm } = setup();
    arrive(withNewStudent);
    await user.type(screen.getByPlaceholderText(/class name/i), ' 2');
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    await user.click(back());
    await waitFor(() =>
      expect(showConfirm).toHaveBeenCalledWith(
        'Your latest changes could not be saved. Closing now will lose them.',
        expect.objectContaining({ title: 'Close without saving?' })
      )
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('closes without asking when nothing was edited before the class changed', async () => {
    const user = userEvent.setup();
    const { arrive, onClose, showConfirm } = setup();
    arrive({ ...withNewStudent, groups: withRenamedGroup.groups });
    await user.click(back());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(showConfirm).not.toHaveBeenCalled();
  });

  it('keeps an accommodation edit when a failed save is rolled back', async () => {
    const user = userEvent.setup();
    const before: ClassRoster = {
      ...existing,
      defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
    };
    let show: (roster: ClassRoster) => void = () => undefined;
    const onSave = vi.fn(async () => {
      act(() => show({ ...before, defaultOverridesByStudentId: {} }));
      await new Promise((resolve) => setTimeout(resolve, 10));
      act(() => show({ ...before }));
      await new Promise((resolve) => setTimeout(resolve, 10));
      throw new Error('Drive is unavailable');
    });
    const ui = (roster: ClassRoster) => (
      <RosterEditorModal
        isOpen
        roster={roster}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
    const view = render(ui(before));
    show = (roster) => view.rerender(ui(roster));
    await user.click(screen.getByRole('tab', { name: /accommodations/i }));
    await user.click(
      screen.getByRole('button', {
        name: 'Edit accommodations for Smith, Alice',
      })
    );
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Time limit' })).getByRole(
        'radio',
        { name: 'Same as class' }
      )
    );
    await user.click(back());
    expect(
      await screen.findByText(/could not save this class/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: /accommodations \(0\)/i })
    ).toBeInTheDocument();
  });

  it('keeps an edit reverted while its save is still running', async () => {
    const user = userEvent.setup();
    const before: ClassRoster = {
      ...existing,
      defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
    };
    let show: (roster: ClassRoster) => void = () => undefined;
    let finish: () => void = () => undefined;
    const onSave = vi.fn(async () => {
      act(() => show({ ...before, defaultOverridesByStudentId: {} }));
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    const ui = (roster: ClassRoster) => (
      <RosterEditorModal
        isOpen
        roster={roster}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
    const view = render(ui(before));
    show = (roster) => view.rerender(ui(roster));
    await user.click(screen.getByRole('tab', { name: /accommodations/i }));
    await user.click(
      screen.getByRole('button', {
        name: 'Edit accommodations for Smith, Alice',
      })
    );
    const limit = () =>
      within(screen.getByRole('radiogroup', { name: 'Time limit' }));
    const original = limit().getByRole('radio', { checked: true });
    await user.click(limit().getByRole('radio', { name: 'Same as class' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 4000 });
    await user.click(original);
    await act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(
      screen.getByRole('tab', { name: /accommodations \(1\)/i })
    ).toBeInTheDocument();
  });
});

describe('RosterEditorModal support staff sharing', () => {
  const linked: ClassRoster = {
    id: 'r1',
    name: 'Linked Class',
    classlinkClassId: 'c1',
    students: [
      {
        id: 's1',
        firstName: 'Alice',
        lastName: 'Smith',
        pin: '01',
        classLinkSourcedId: 'src-1',
      },
      {
        id: 's2',
        firstName: 'Bo',
        lastName: 'Jones',
        pin: '02',
        classLinkSourcedId: 'src-2',
      },
    ],
    defaultOverridesByStudentId: {
      s1: { timeMultiplier: 2 },
      s2: { timeMultiplier: 2 },
    },
    driveFileId: null,
    studentCount: 2,
    createdAt: 1,
  };

  const setup = (roster: ClassRoster = linked) => {
    const showConfirm = vi.fn().mockResolvedValue(false);
    saveShared.mockReset();
    saveShared.mockResolvedValue({ data: {} });
    const onClose = vi.fn();
    let current = roster;
    let show: (next: ClassRoster) => void = () => undefined;
    const onSave = vi.fn(
      async (
        name: string,
        students: Student[],
        _groups?: ClassRoster['groups'],
        overrides?: ClassRoster['defaultOverridesByStudentId']
      ) => {
        current = {
          ...current,
          name,
          students,
          ...(overrides ? { defaultOverridesByStudentId: overrides } : {}),
        };
        act(() => show(current));
        await Promise.resolve();
      }
    );
    const ui = (next: ClassRoster) => (
      <DialogContext.Provider
        value={{ showConfirm } as unknown as DialogContextValue}
      >
        <RosterEditorModal
          isOpen
          roster={next}
          onClose={onClose}
          onSave={onSave}
        />
      </DialogContext.Provider>
    );
    const view = render(ui(roster));
    show = (next) => view.rerender(ui(next));
    return {
      onSave,
      onClose,
      showConfirm,
      show: (next: ClassRoster) => show(next),
    };
  };

  const back = () =>
    screen.getByRole('button', { name: /^back to my classes$/i });

  const clearTimeLimit = async (
    user: ReturnType<typeof userEvent.setup>,
    name: string
  ) => {
    await user.click(screen.getByRole('tab', { name: /accommodations/i }));
    await user.click(
      screen.getByRole('button', { name: `Edit accommodations for ${name}` })
    );
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Time limit' })).getByRole(
        'radio',
        { name: 'Same as class' }
      )
    );
  };

  const cleared = (studentSourcedId: string) =>
    expect.objectContaining({
      studentSourcedId,
      clear: ['timeMultiplier'],
    }) as unknown;

  it('shares a change after the class list updates during the save', async () => {
    const user = userEvent.setup();
    const { onClose } = setup();
    await clearTimeLimit(user, 'Smith, Alice');
    await user.click(back());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saveShared.mock.calls).toEqual([[cleared('src-1')]]);
  });

  it('pushes no clear for a student removed from the class', async () => {
    const user = userEvent.setup();
    const { onSave, onClose } = setup();
    await user.click(
      screen.getAllByRole('button', { name: /remove student/i })[0]
    );
    await clearTimeLimit(user, 'Jones, Bo');
    await user.click(back());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalled();
    expect(saveShared.mock.calls).toEqual([[cleared('src-2')]]);
  });

  const failFirstShare = async (user: ReturnType<typeof userEvent.setup>) => {
    saveShared.mockRejectedValueOnce(new Error('offline'));
    await clearTimeLimit(user, 'Smith, Alice');
    expect(
      await screen.findByText(/support staff did not save/i, undefined, {
        timeout: 4000,
      })
    ).toBeInTheDocument();
    expect(saveShared).toHaveBeenCalledTimes(1);
  };

  it('sends a failed share again on close without rewriting the class', async () => {
    const user = userEvent.setup();
    const { onSave, onClose, showConfirm, show } = setup();
    await failFirstShare(user);
    show({ ...linked });
    await user.click(back());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(showConfirm).not.toHaveBeenCalled();
    expect(saveShared.mock.calls).toEqual([
      [cleared('src-1')],
      [cleared('src-1')],
    ]);
  });

  it('confirms before closing when the resend fails too', async () => {
    const user = userEvent.setup();
    const { onClose, showConfirm } = setup();
    await failFirstShare(user);
    saveShared.mockRejectedValueOnce(new Error('offline'));
    await user.click(back());
    await waitFor(() =>
      expect(showConfirm).toHaveBeenCalledWith(
        'Your latest changes could not be saved. Closing now will lose them.',
        expect.objectContaining({ title: 'Close without saving?' })
      )
    );
    expect(saveShared).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not resend what support staff changed after a failed share', async () => {
    const user = userEvent.setup();
    const { onClose, show } = setup();
    await failFirstShare(user);
    show({
      ...linked,
      defaultOverridesByStudentId: {
        s1: { timeMultiplier: 2, readAloud: true },
        s2: { timeMultiplier: 2 },
      },
    });
    await user.click(back());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saveShared).toHaveBeenCalledTimes(2);
    expect(saveShared).toHaveBeenLastCalledWith({
      studentSourcedId: 'src-1',
      classlinkClassId: 'c1',
      set: {},
      clear: ['timeMultiplier'],
    });
  });

  it('keys the share on the email being saved', async () => {
    const user = userEvent.setup();
    const { onClose } = setup({
      ...linked,
      classlinkClassId: undefined,
      testClassId: 't1',
      students: [
        {
          id: 's1',
          firstName: 'Alice',
          lastName: 'Smith',
          pin: '01',
          email: 'old@x.org',
        },
      ],
    });
    await toggleColumn(user, /email/i);
    const email = screen.getByDisplayValue('old@x.org');
    await user.clear(email);
    await user.type(email, 'new@x.org');
    await clearTimeLimit(user, 'Smith, Alice');
    await user.click(back());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saveShared).toHaveBeenLastCalledWith(cleared('test:new@x.org'));
  });

  it('merges an accommodation changed elsewhere without a write', async () => {
    const user = userEvent.setup();
    const { onSave, onClose, show } = setup();
    show({
      ...linked,
      defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
    });
    expect(
      await screen.findByRole('tab', { name: /accommodations \(1\)/i })
    ).toBeInTheDocument();
    await user.click(back());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).not.toHaveBeenCalled();
    expect(saveShared).not.toHaveBeenCalled();
  });
});
