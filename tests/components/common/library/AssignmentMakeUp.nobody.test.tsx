import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ addToast: vi.fn(), nobody: 'submitted' }));
vi.mock('@/utils/heldStudentTime', () => ({}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ featurePermissions: [] }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: h.addToast }),
}));
vi.mock('@/hooks/usePeriodAccess', () => ({ nextMeeting: () => null }));
vi.mock('@/components/common/library/assigned/useMakeUpStudents', () => ({
  useMakeUpStudents: () => ({ students: [], nobody: h.nobody }),
}));

import { AssignmentMakeUp } from '@/components/common/library/assigned/AssignmentMakeUp';

const show = (scheduleOnly: boolean) => {
  const close = vi.fn().mockResolvedValue(undefined);
  const onDone = vi.fn();
  render(
    <AssignmentMakeUp
      title="Quiz"
      classLabel="Period 1"
      target={{ kind: 'quiz', rosterId: 'r1' } as never}
      docs={{} as never}
      rosters={[]}
      scheduleOnly={scheduleOnly}
      close={close}
      onDone={onDone}
    />
  );
  return { close, onDone };
};

describe('AssignmentMakeUp with nobody to schedule', () => {
  beforeEach(() => h.addToast.mockReset());

  it.each([
    ['submitted', 'Every student submitted.', true],
    ['no-sign-in', 'Only students who sign in can be scheduled.', true],
    [
      'unavailable',
      'Could not load the students in Period 1. Try again.',
      false,
    ],
  ])('Schedule always answers: %s', async (nobody, text, done) => {
    h.nobody = nobody;
    const { close, onDone } = show(true);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(done));
    expect(h.addToast).toHaveBeenCalledTimes(1);
    expect(h.addToast.mock.calls[0][0]).toBe(text);
    expect(close).not.toHaveBeenCalled();
  });

  it('still closes the class when the students did not load, and says so', async () => {
    h.nobody = 'unavailable';
    const { close, onDone } = show(false);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
    expect(close).toHaveBeenCalledTimes(1);
    expect(h.addToast.mock.calls[0][0]).toMatch(/^Period 1 is closed\./);
  });
});
