import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ functions: {}, db: {} }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { email: 'pat@x.org' } }),
}));

import type {
  CaseloadRunLive,
  CaseloadSource,
  CaseloadStudent,
} from '@/utils/supportStaff/caseload';
import { CaseloadWorkView } from './CaseloadWorkView';

const STUDENT: CaseloadStudent = {
  sourcedId: 's1',
  givenName: 'Avery',
  familyName: 'Bremer',
};

const liveWith = (over: Record<string, unknown>, status: string) =>
  ({
    kind: 'quiz',
    row: {
      sourcedId: 's1',
      status,
      answered: null,
      percent: null,
      awaitingGrade: false,
    },
    response: null,
    questions: [],
    ended: false,
    locked: false,
    paused: false,
    timed: false,
    deadline: null,
    handRaised: false,
    waitingForStart: false,
    ...over,
  }) as unknown as CaseloadRunLive;

const renderView = async (live: CaseloadRunLive, onRan = vi.fn()) => {
  const act_ = vi.fn(() => Promise.resolve());
  const questions = vi.fn(() => Promise.reject(new Error('stop')));
  const source = {
    run: { live: () => Promise.resolve(live), act: act_ },
    studentVersions: { questions },
  } as unknown as CaseloadSource;
  await act(async () => {
    render(
      <CaseloadWorkView
        source={source}
        input={{
          teacherUid: 't1',
          rosterId: 'r1',
          kind: 'quiz',
          sessionId: 'q1',
        }}
        students={[STUDENT]}
        classlinkClassId="c1"
        only="s1"
        onRan={onRan}
      />
    );
    await Promise.resolve();
  });
  return { run: act_, onRan, questions };
};

describe('CaseloadWorkView with run controls', () => {
  it.each([
    ['a quiz the student has not started', {}, 'notStarted', 1],
    [
      'a quiz waiting for Support staff to start it',
      { waitingForStart: true },
      'notStarted',
      1,
    ],
    ['a quiz in progress', {}, 'inProgress', 0],
    ['a writing assignment', { kind: 'writing' }, 'notStarted', 0],
  ])('offers Modify questions only on %s', async (_what, over, status, n) => {
    await renderView(liveWith(over, status));
    expect(
      screen.queryAllByRole('button', { name: 'Modify questions' })
    ).toHaveLength(n);
  });

  it('opens the questions for the right student', async () => {
    const { questions } = await renderView(liveWith({}, 'notStarted'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Modify questions' }));
      await Promise.resolve();
    });
    expect(questions).toHaveBeenCalledWith({
      teacherUid: 't1',
      classlinkClassId: 'c1',
      sessionId: 'q1',
      studentSourcedId: 's1',
    });
  });

  it('tells the page to refresh its status after Resume', async () => {
    const { run, onRan } = await renderView(
      liveWith({ paused: true }, 'inProgress')
    );
    fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
    expect(onRan).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Resume' }));
      await Promise.resolve();
    });
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'q1' }),
      'resume',
      undefined
    );
    expect(onRan).toHaveBeenCalledTimes(1);
  });

  it('stretches the answers toggle over a submitted row in the class list', async () => {
    const source = {
      loadWork: () =>
        Promise.resolve({
          kind: 'quiz',
          sessionId: 'q1',
          title: 'Unit quiz',
          dueAt: null,
          answersShown: false,
          questions: null,
          rows: [
            {
              sourcedId: 's1',
              status: 'done',
              percent: 80,
              awaitingGrade: true,
              submittedAt: null,
              answered: null,
              response: null,
            },
          ],
        }),
    } as unknown as CaseloadSource;
    await act(async () => {
      render(
        <CaseloadWorkView
          source={source}
          input={{
            teacherUid: 't1',
            rosterId: 'r1',
            kind: 'quiz',
            sessionId: 'q1',
          }}
          students={[STUDENT]}
          classlinkClassId="c1"
        />
      );
      await Promise.resolve();
    });
    const toggle = screen.getByRole('button', { name: /^Show answers for/ });
    expect(toggle.className).toContain('after:inset-0');
    toggle.focus();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(screen.getByTitle(/Ungraded written answers/));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });
});
