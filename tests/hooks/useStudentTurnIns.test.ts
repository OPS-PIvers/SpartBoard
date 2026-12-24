import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';

const readMock = vi.fn();

vi.mock('@/hooks/useStudentAssignments', () => ({
  isClosedUnsubmittableRun: () => false,
  applyResultsOverride: (state: string) => state,
}));
vi.mock('@/utils/studentResponseDoc', () => ({
  OVERRIDE_KINDS: new Set(['quiz']),
  readsTurnIn: (a: { kind: string }) =>
    a.kind === 'quiz' || a.kind === 'writing',
  readStudentResponseDoc: (...args: unknown[]): Promise<unknown> =>
    readMock(...args) as Promise<unknown>,
}));

import { useStudentTurnIns } from '@/hooks/useStudentTurnIns';

const make = (id: string, kind: string = 'quiz'): AssignmentSummary =>
  ({
    compositeId: `${kind}:${id}`,
    kind,
    sessionId: id,
    workKind: 'work',
  }) as unknown as AssignmentSummary;

beforeEach(() => {
  readMock.mockReset();
});

describe('useStudentTurnIns settled', () => {
  it('is false while a read is pending and true once it resolves', async () => {
    let resolve!: (v: Record<string, unknown> | null) => void;
    readMock.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      })
    );
    const list = [make('a')];
    const { result } = renderHook(() => useStudentTurnIns(list, 'uid-1'));
    expect(result.current.settled).toBe(false);
    await act(async () => {
      resolve(null);
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.settled).toBe(true));
  });

  it('settles when a read fails', async () => {
    readMock.mockRejectedValue(new Error('offline'));
    const list = [make('a')];
    const { result } = renderHook(() => useStudentTurnIns(list, 'uid-1'));
    expect(result.current.settled).toBe(false);
    await waitFor(() => expect(result.current.settled).toBe(true));
  });

  it('is not blocked by a kind with no response doc', () => {
    const list = [make('r', 'activity-wall')];
    const { result } = renderHook(() => useStudentTurnIns(list, 'uid-1'));
    expect(result.current.settled).toBe(true);
    expect(readMock).not.toHaveBeenCalled();
  });

  it('is settled with no pseudonym uid', () => {
    const list = [make('a')];
    const { result } = renderHook(() => useStudentTurnIns(list, null));
    expect(result.current.settled).toBe(true);
    expect(readMock).not.toHaveBeenCalled();
  });
});

describe('useStudentTurnIns writing', () => {
  it('marks returned writing apart from writing that is only turned in', async () => {
    readMock.mockImplementation((a: { sessionId: string }) =>
      Promise.resolve({
        status: a.sessionId === 'w1' ? 'returned' : 'turned-in',
      })
    );
    const list = [make('w1', 'writing'), make('w2', 'writing')];
    const { result } = renderHook(() => useStudentTurnIns(list, 'uid-1'));
    await waitFor(() =>
      expect(Object.keys(result.current.checks)).toHaveLength(2)
    );
    expect(result.current.checks['writing:w1']).toMatchObject({
      turnIn: 'turned-in',
      returned: true,
    });
    expect(result.current.checks['writing:w2']).toMatchObject({
      turnIn: 'turned-in',
      returned: false,
    });
  });
});

describe('useStudentTurnIns attempts', () => {
  it('knows when a new attempt was started and left open', async () => {
    const docs: Record<string, Record<string, unknown>> = {
      q1: { status: 'joined', completedAttempts: 1 },
      q2: { status: 'completed', completedAttempts: 1 },
    };
    readMock.mockImplementation((a: { sessionId: string }) =>
      Promise.resolve(docs[a.sessionId])
    );
    const list = [make('q1'), make('q2')].map((a) => ({
      ...a,
      attemptLimit: 2,
    }));
    const { result } = renderHook(() => useStudentTurnIns(list, 'uid-1'));
    await waitFor(() =>
      expect(Object.keys(result.current.checks)).toHaveLength(2)
    );
    expect(result.current.checks['quiz:q1']).toMatchObject({
      turnIn: 'turned-in',
      attemptsUsed: 1,
      attemptOpen: true,
    });
    expect(result.current.checks['quiz:q2'].attemptOpen).toBeUndefined();
  });
});

describe('useStudentTurnIns any browser', () => {
  it('reads the pass a teacher gave from the monitor', async () => {
    readMock.mockResolvedValue({ status: 'joined', allowAnyBrowser: true });
    const list = [make('q1')];
    const { result } = renderHook(() => useStudentTurnIns(list, 'uid-1'));
    await waitFor(() =>
      expect(result.current.checks['quiz:q1']?.anyBrowser).toBe(true)
    );
  });
});

describe('useStudentTurnIns reopened', () => {
  it('keeps any unfinished teacher Unlock or Reopen open, and not a finished one', async () => {
    const docs: Record<string, Record<string, unknown>> = {
      q1: { status: 'in-progress', unlocked: true },
      q2: { status: 'in-progress', unlocked: true, unlockKind: 'reopen' },
      q3: { status: 'completed', unlocked: true },
      q4: { status: 'in-progress' },
    };
    readMock.mockImplementation((a: { sessionId: string }) =>
      Promise.resolve(docs[a.sessionId])
    );
    const list = [make('q1'), make('q2'), make('q3'), make('q4')];
    const { result } = renderHook(() => useStudentTurnIns(list, 'uid-1'));
    await waitFor(() =>
      expect(Object.keys(result.current.checks)).toHaveLength(4)
    );
    const reopened = (id: string) => result.current.checks[id]?.reopened;
    expect(reopened('quiz:q1')).toBe(true);
    expect(reopened('quiz:q2')).toBe(true);
    expect(reopened('quiz:q3')).toBe(false);
    expect(reopened('quiz:q4')).toBe(false);
  });
});
