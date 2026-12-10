import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { QuizConfig, QuizSession } from '@/types';

vi.mock('@/hooks/useClickOutside', () => ({ useClickOutside: vi.fn() }));

import { RosterList } from '@/components/widgets/QuizWidget/components/monitor/RosterList';
import type { NotJoinedStudent } from '@/components/widgets/QuizWidget/components/monitor/rosterNotJoined';

const row: NotJoinedStudent = {
  key: 'uid-9',
  name: 'Casey Kid',
  studentUid: 'uid-9',
  period: 'Period 1',
  periodKey: 'cl-1',
  absent: false,
  rosterId: 'r1',
  studentId: 's9',
  onPaper: false,
};

const session = {
  id: 'session-1',
  status: 'active',
  classIds: ['cl-1'],
} as unknown as QuizSession;

const renderRow = (held: boolean, onStartHeld = vi.fn()) =>
  render(
    <RosterList
      bucket="notStarted"
      students={[]}
      notJoined={[row]}
      onSetAbsent={vi.fn()}
      session={session}
      config={{} as QuizConfig}
      isGamified={false}
      onUpdateConfig={vi.fn()}
      heldForStart={new Set(held ? ['uid-9'] : [])}
      onStartHeld={onStartHeld}
    />
  );

describe('RosterList student held for Start', () => {
  it('opens why the student waits and starts them from the popover', () => {
    const onStartHeld = vi.fn();
    renderRow(true, onStartHeld);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Casey Kid takes tests with Support staff',
      })
    );
    expect(
      screen.getByText('Casey Kid takes tests with Support staff.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Waiting for Start/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start now' }));
    expect(onStartHeld).toHaveBeenCalledWith('uid-9');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows Not joined with no popover for a student who is not held', () => {
    renderRow(false);
    expect(screen.getByText('Not joined')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: 'Casey Kid takes tests with Support staff',
      })
    ).not.toBeInTheDocument();
  });
});
