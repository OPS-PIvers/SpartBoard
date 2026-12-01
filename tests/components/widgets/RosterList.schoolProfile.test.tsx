import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { QuizConfig, QuizResponse, QuizSession } from '@/types';

vi.mock('@/hooks/useClickOutside', () => ({ useClickOutside: vi.fn() }));

import { RosterList } from '@/components/widgets/QuizWidget/components/monitor/RosterList';
import type { MonitorStudent } from '@/components/widgets/QuizWidget/components/monitor/useMonitorData';

function makeStudent(response: Partial<QuizResponse>): MonitorStudent {
  return {
    response: {
      studentUid: 'uid-1',
      _responseKey: 'uid-1',
      answers: [],
      status: 'in-progress',
      submittedAt: null,
      completedAttempts: 0,
      tabSwitchWarnings: 0,
      ...response,
    } as unknown as QuizResponse,
    key: 'uid-1',
    name: 'Alex Student',
    bandScore: null,
    displayScore: null,
    awaitingGrade: false,
    band: null,
    tabWarnings: 0,
    hand: null,
    idle: null,
    duplicate: false,
    onQuestion: 1,
  };
}

function show(
  response: Partial<QuizResponse>,
  onAllowAnyBrowser?: (k: string) => void
) {
  render(
    <RosterList
      bucket="inProgress"
      students={[makeStudent(response)]}
      session={
        {
          id: 'session-1',
          quizId: 'quiz-1',
          teacherUid: 'teacher-1',
          classIds: [],
        } as unknown as QuizSession
      }
      config={{} as QuizConfig}
      isGamified={false}
      onUpdateConfig={vi.fn()}
      onAllowAnyBrowser={onAllowAnyBrowser}
    />
  );
  const trigger = screen.queryByLabelText('Actions for Alex Student');
  if (trigger) fireEvent.click(trigger);
}

describe('RosterList school profile', () => {
  it('marks a covered student and lets the teacher allow any browser', () => {
    const onAllow = vi.fn();
    show({ profileBlocked: true }, onAllow);
    expect(screen.getByText('Not in school profile')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Allow any browser'));
    expect(onAllow).toHaveBeenCalledWith('uid-1');
  });

  it('shows neither for a student in their school profile', () => {
    show({}, vi.fn());
    expect(screen.queryByText('Not in school profile')).toBeNull();
    expect(screen.queryByText('Allow any browser')).toBeNull();
  });

  it('drops the mark once the work is submitted', () => {
    show({ profileBlocked: true, status: 'completed' }, vi.fn());
    expect(screen.queryByText('Not in school profile')).toBeNull();
  });
});
