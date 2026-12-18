import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { QuizConfig, QuizResponse, QuizSession } from '@/types';

vi.mock('@/hooks/useClickOutside', () => ({ useClickOutside: vi.fn() }));

import {
  RosterList,
  type LetInNowMode,
} from '@/components/widgets/QuizWidget/components/monitor/RosterList';
import type { MonitorStudent } from '@/components/widgets/QuizWidget/components/monitor/useMonitorData';

function makeStudent(response: Partial<QuizResponse>): MonitorStudent {
  return {
    response: {
      studentUid: 'uid-1',
      _responseKey: 'uid-1',
      classId: 'class-a',
      answers: [],
      status: 'completed',
      submittedAt: 200,
      completedAttempts: 1,
      tabSwitchWarnings: 0,
      ...response,
    } as unknown as QuizResponse,
    key: 'uid-1',
    name: 'Student, Alex',
    bandScore: null,
    displayScore: null,
    awaitingGrade: false,
    band: null,
    tabWarnings: response.tabSwitchWarnings ?? 0,
    hand: null,
    idle: null,
    duplicate: false,
    onQuestion: 1,
  };
}

function openMenu(
  response: Partial<QuizResponse>,
  session: Partial<QuizSession>,
  onLetInNow:
    ((key: string, mode: LetInNowMode, name: string) => void) | undefined
) {
  render(
    <RosterList
      bucket={response.status === 'in-progress' ? 'inProgress' : 'done'}
      students={[makeStudent(response)]}
      session={
        {
          id: 'session-1',
          quizId: 'quiz-1',
          teacherUid: 'teacher-1',
          classIds: [],
          attemptLimit: 1,
          ...session,
        } as unknown as QuizSession
      }
      config={{} as QuizConfig}
      isGamified={false}
      onUpdateConfig={vi.fn()}
      onReopen={vi.fn()}
      onUnlockAttempt={vi.fn()}
      onLetIn={vi.fn()}
      onLetInNow={onLetInNow}
    />
  );
  const trigger = screen.queryByLabelText('Actions for Student, Alex');
  if (trigger) fireEvent.click(trigger);
}

const closedClass = {
  periodAccess: { 'class-a': { state: 'closed', closedAt: 500 } },
} as unknown as Partial<QuizSession>;

describe('RosterList one Let in now', () => {
  it('offers Unsubmit on submitted work and lets the student past a close', () => {
    const onLetInNow = vi.fn();
    openMenu({}, {}, onLetInNow);
    expect(screen.queryByText('Let in now')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Unsubmit'));
    expect(onLetInNow).toHaveBeenCalledWith('uid-1', 'reopen', 'Student, Alex');
  });

  it('offers Unlock in place of Unlock attempt for a focus lockout', () => {
    const onLetInNow = vi.fn();
    openMenu({ tabSwitchWarnings: 3 }, {}, onLetInNow);
    expect(screen.queryByText('Unlock attempt')).not.toBeInTheDocument();
    expect(screen.queryByText('Unsubmit')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Unlock'));
    expect(onLetInNow).toHaveBeenCalledWith('uid-1', 'unlock', 'Student, Alex');
  });

  it('offers Reopen for a working student whose class closed', () => {
    const onLetInNow = vi.fn();
    openMenu(
      { status: 'in-progress', completedAttempts: 0 },
      closedClass,
      onLetInNow
    );
    fireEvent.click(screen.getByText('Reopen'));
    expect(onLetInNow).toHaveBeenCalledWith('uid-1', 'door', 'Student, Alex');
  });

  it('offers Let in now, not Reopen, for a class never opened', () => {
    openMenu(
      { status: 'in-progress', completedAttempts: 0 },
      { periodAccess: { 'class-a': { state: 'closed' } } } as never,
      vi.fn()
    );
    expect(screen.getByText('Let in now')).toBeInTheDocument();
    expect(screen.queryByText('Reopen')).not.toBeInTheDocument();
  });

  it('offers one Let in now for a paused class, never two', () => {
    const onLetInNow = vi.fn();
    openMenu(
      { status: 'in-progress', completedAttempts: 0 },
      { periodAccess: { 'class-a': { state: 'paused' } } } as never,
      onLetInNow
    );
    expect(screen.getAllByText('Let in now')).toHaveLength(1);
    expect(screen.queryByText('Reopen')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Let in now'));
    expect(onLetInNow).toHaveBeenCalledWith('uid-1', 'door', 'Student, Alex');
  });

  it('offers nothing for a student who can already work', () => {
    openMenu(
      { status: 'in-progress', completedAttempts: 0 },
      { periodAccess: { 'class-a': { state: 'open' } } } as never,
      vi.fn()
    );
    expect(screen.queryByText('Let in now')).not.toBeInTheDocument();
  });

  it('keeps the old items when the preview is off', () => {
    openMenu({ tabSwitchWarnings: 3 }, {}, undefined);
    expect(screen.getByText('Unlock attempt')).toBeInTheDocument();
    expect(screen.queryByText('Reopen')).not.toBeInTheDocument();
  });
});
