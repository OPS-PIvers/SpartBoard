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
  it('keeps the row neutral and puts the reason on the menu Start', () => {
    const onStartHeld = vi.fn();
    renderRow(true, onStartHeld);
    expect(screen.getByText('Not joined')).toBeInTheDocument();
    expect(
      screen.queryByText('Student assesses with Support staff')
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Actions for Casey Kid'));
    expect(
      screen.getByText('Student assesses with Support staff')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /Start now/ }));
    expect(onStartHeld).toHaveBeenCalledWith('uid-9');
  });

  it('has no Start for a student who is not held', () => {
    renderRow(false);
    const menu = screen.queryByLabelText('Actions for Casey Kid');
    if (menu) fireEvent.click(menu);
    expect(
      screen.queryByRole('menuitem', { name: /Start now/ })
    ).not.toBeInTheDocument();
  });
});
