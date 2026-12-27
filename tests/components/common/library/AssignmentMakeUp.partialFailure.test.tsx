import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const heldMocks = vi.hoisted(() => ({
  scheduleStudents: vi.fn(),
  readPasses: vi.fn(),
  restorePasses: vi.fn(),
}));
vi.mock('@/utils/heldStudentTime', () => heldMocks);
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ featurePermissions: [] }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/hooks/usePeriodAccess', () => ({ nextMeeting: () => null }));
vi.mock('@/components/common/library/assigned/useMakeUpStudents', () => ({
  useMakeUpStudents: () => ({ students: [{ uid: 's1' }], nobody: null }),
}));
vi.mock('@/components/common/library/assigned/MakeUpDialog', () => ({
  MakeUpDialog: (p: {
    onSchedule: (t: Record<string, unknown>) => Promise<void>;
    onCancel: () => void;
  }) => (
    <div>
      <button onClick={() => void p.onSchedule({ s2: { until: 2 } })}>
        schedule other
      </button>
      <button onClick={() => void p.onSchedule({ s1: {} })}>schedule</button>
      <button onClick={p.onCancel}>cancel</button>
    </div>
  ),
}));

import { AssignmentMakeUp } from '@/components/common/library/assigned/AssignmentMakeUp';

const prior = { s1: null };
const setup = (afterSchedule: () => Promise<(() => Promise<void>) | void>) => {
  const onDone = vi.fn();
  render(
    <AssignmentMakeUp
      title="Quiz"
      classLabel="Period 1"
      target={{ kind: 'quiz', rosterId: 'r1' } as never}
      docs={{} as never}
      rosters={[]}
      afterSchedule={afterSchedule}
      close={() => Promise.reject(new Error('stay open'))}
      onDone={onDone}
    />
  );
  return onDone;
};

describe('AssignmentMakeUp partial failures', () => {
  beforeEach(() => {
    Object.values(heldMocks).forEach((m) => m.mockReset());
    heldMocks.readPasses.mockResolvedValue(prior);
    heldMocks.scheduleStudents.mockResolvedValue(undefined);
    heldMocks.restorePasses.mockResolvedValue(undefined);
  });

  it('restores the passes when afterSchedule throws', async () => {
    setup(() => Promise.reject(new Error('resume failed')));
    fireEvent.click(screen.getByText('schedule'));
    await waitFor(() =>
      expect(heldMocks.restorePasses).toHaveBeenCalledWith({}, prior)
    );
  });

  it('runs the undo once on cancel, before restoring the passes', async () => {
    const order: string[] = [];
    const undo = vi.fn(() => {
      order.push('undo');
      return Promise.resolve();
    });
    heldMocks.restorePasses.mockImplementation(() => {
      order.push('restore');
      return Promise.resolve();
    });
    const onDone = setup(() => Promise.resolve(undo));
    fireEvent.click(screen.getByText('schedule'));
    await waitFor(() => expect(heldMocks.scheduleStudents).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(screen.getByText('cancel'));
    fireEvent.click(screen.getByText('cancel'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(false));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(order.slice(0, 2)).toEqual(['undo', 'restore']);
  });

  it('saves the new pick when Schedule is pressed again after a failed close', async () => {
    heldMocks.readPasses.mockImplementation((_docs: unknown, uids: string[]) =>
      Promise.resolve(Object.fromEntries(uids.map((u) => [u, null])))
    );
    setup(() => Promise.resolve());
    fireEvent.click(screen.getByText('schedule'));
    await waitFor(() =>
      expect(heldMocks.scheduleStudents).toHaveBeenCalledTimes(1)
    );
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(screen.getByText('schedule other'));
    await waitFor(() =>
      expect(heldMocks.scheduleStudents).toHaveBeenLastCalledWith(
        {},
        { s2: { until: 2 } },
        undefined
      )
    );
    await waitFor(() =>
      expect(heldMocks.restorePasses).toHaveBeenCalledWith({}, { s1: null })
    );
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(screen.getByText('cancel'));
    await waitFor(() =>
      expect(heldMocks.restorePasses).toHaveBeenLastCalledWith(
        {},
        { s1: null, s2: null }
      )
    );
  });
});
