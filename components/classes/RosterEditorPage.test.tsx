import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { RosterEditorModal } from './RosterEditorModal';
import type { ClassRoster } from '@/types';

vi.mock('@/components/common/library/assignStepper/SupportsEditor', () => ({
  SupportsEditor: () => null,
}));

const roster = (id: string, name: string): ClassRoster => ({
  id,
  name,
  driveFileId: null,
  studentCount: 2,
  createdAt: 0,
  origin: 'classlink',
  classlinkClassId: `cl-${id}`,
  students: [
    {
      id: `${id}-a`,
      firstName: 'Ava',
      lastName: 'Fischer',
      pin: '01',
      classLinkSourcedId: 'src-a',
    },
    {
      id: `${id}-b`,
      firstName: 'Liam',
      lastName: 'Kowalczyk',
      pin: '02',
      classLinkSourcedId: 'src-b',
    },
  ],
});

const P1 = roster('r1', 'Period 1');
const P2 = roster('r2', 'Period 2');

const fixture = {
  staff: [
    {
      staffEmail: 'casey.manager@orono.k12.mn.us',
      students: [
        {
          studentSourcedId: 'src-a',
          route: 'teacher' as const,
          approval: 'approved' as const,
          addedByEmail: 't@orono.k12.mn.us',
          addedAt: 0,
        },
        {
          studentSourcedId: 'src-b',
          route: 'admin' as const,
          approval: 'pending' as const,
          addedByEmail: 'a@orono.k12.mn.us',
          addedAt: 0,
        },
      ],
    },
  ],
  names: { 'casey.manager@orono.k12.mn.us': 'Casey Manager' },
};

describe('Edit Class page', () => {
  it('goes back with the header arrow and shows Saved in the header', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <RosterEditorModal
        isOpen
        roster={P1}
        onClose={onClose}
        onSave={vi.fn()}
        variant="page"
        classNav={{ rosters: [P1, P2], onSwitch: vi.fn(), style: 'rail' }}
      />
    );
    expect(screen.queryByRole('button', { name: /^close$/i })).toBeNull();
    expect(screen.getByText('Saved')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: /back to my classes/i })
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('saves the open class before switching to another one', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const onSwitch = vi.fn();
    render(
      <RosterEditorModal
        isOpen
        roster={P1}
        onClose={vi.fn()}
        onSave={onSave}
        variant="page"
        classNav={{ rosters: [P1, P2], onSwitch, style: 'rail' }}
      />
    );
    const nameBox = screen.getByPlaceholderText(/class name/i);
    await user.clear(nameBox);
    await user.type(nameBox, 'Period 1 Algebra');
    await user.click(screen.getByRole('button', { name: /period 2/i }));
    await waitFor(() => expect(onSwitch).toHaveBeenCalledWith('r2'));
    expect(onSave).toHaveBeenCalled();
    expect(onSave.mock.calls.at(-1)?.[0]).toBe('Period 1 Algebra');
    expect(onSave.mock.invocationCallOrder.at(-1)).toBeLessThan(
      onSwitch.mock.invocationCallOrder[0]
    );
  });

  it('shows approved support staff beside a student with a copy button', async () => {
    const user = userEvent.setup();
    render(
      <RosterEditorModal
        isOpen
        roster={P1}
        onClose={vi.fn()}
        onSave={vi.fn()}
        variant="page"
        supportStaffEnabled
        supportStaffFixture={fixture}
      />
    );
    expect(
      screen.queryByRole('button', { name: /support staff for liam/i })
    ).toBeNull();
    await user.click(
      screen.getByRole('button', { name: /support staff for ava fischer/i })
    );
    expect(screen.getByText('Casey Manager')).toBeInTheDocument();
    expect(
      screen.getByText('casey.manager@orono.k12.mn.us')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /copy email/i })
    ).toBeInTheDocument();
  });

  it('keeps the dialog and shows no support staff when the flag is off', () => {
    render(
      <RosterEditorModal
        isOpen
        roster={P1}
        onClose={vi.fn()}
        onSave={vi.fn()}
        supportStaffEnabled
        supportStaffFixture={fixture}
      />
    );
    expect(
      screen.getByRole('button', { name: /^close$/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /support staff for/i })
    ).toBeNull();
  });
});
