import { act, fireEvent, render, screen } from '@testing-library/react';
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
  const source = {
    run: { live: () => Promise.resolve(live), act: act_ },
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
  return { run: act_, onRan };
};

describe('CaseloadWorkView with run controls', () => {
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
});
