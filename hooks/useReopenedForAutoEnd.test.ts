import { renderHook, waitFor } from '@testing-library/react';
import { onSnapshot } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { PeriodAccess, QuizAssignment } from '@/types';
import { useReopenedForAutoEnd } from './useReopenedForAutoEnd';

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  onSnapshot: vi.fn(),
}));

const LATER = Date.now() + 86_400_000;
const row = (state: PeriodAccess['state']): PeriodAccess => ({
  state,
  openAt: null,
  closeAt: null,
  closedAt: state === 'closed' ? 1 : null,
  bellPeriodId: null,
  verified: true,
  label: 'P1',
});

const run = (id: string, over: Partial<QuizAssignment>) =>
  ({
    id,
    status: 'active',
    reopenedFor: ['kim'],
    periodAccess: { c1: row('closed') },
    passHold: { until: LATER, students: { kim: { from: null, until: LATER } } },
    ...over,
  }) as unknown as QuizAssignment;

const endedFor = async (a: QuizAssignment, expected: boolean) => {
  const end = vi.fn().mockResolvedValue(undefined);
  renderHook(() => useReopenedForAutoEnd([a], end));
  if (expected) await waitFor(() => expect(end).toHaveBeenCalledWith(a.id));
  else {
    await Promise.resolve();
    expect(end).not.toHaveBeenCalled();
  }
};

describe('useReopenedForAutoEnd', () => {
  beforeEach(() => {
    (onSnapshot as Mock).mockImplementation(
      (_q: unknown, next: (s: unknown) => void) => {
        next({ docs: [{ get: () => 'kim' }] });
        return () => undefined;
      }
    );
  });

  it('ends the quiz once every reopened student submitted', async () => {
    await endedFor(run('a1', {}), true);
    await endedFor(run('a2', { periodAccess: { c1: row('paused') } }), true);
  });

  it('leaves it running while a class is open again', async () => {
    await endedFor(
      run('a3', { periodAccess: { c1: row('closed'), c2: row('open') } }),
      false
    );
  });

  it('leaves it running while a make-up student still has time', async () => {
    const until = LATER;
    await endedFor(
      run('a4', {
        passHold: {
          until,
          students: {
            kim: { from: null, until },
            ann: { from: LATER - 1000, until },
          },
        },
      }),
      false
    );
  });
});
