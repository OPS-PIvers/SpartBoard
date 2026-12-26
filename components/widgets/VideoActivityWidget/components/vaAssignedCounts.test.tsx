import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { VideoActivityAssignment } from '@/types';
import { useVideoAssignedCounts } from './vaAssignedCounts';

const listener = vi.hoisted(() => ({
  next: (_snap: { docs: unknown[] }): void => undefined,
  error: (_err: Error): void => undefined,
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  onSnapshot: (
    _ref: unknown,
    next: typeof listener.next,
    error: typeof listener.error
  ) => {
    listener.next = next;
    listener.error = error;
    return () => undefined;
  },
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/hooks/useVideoActivityGradedResponses', () => ({
  useVideoActivityGradesById: () => ({}),
}));

const assignments = [{ id: 'v1', status: 'active' } as VideoActivityAssignment];
const loadedIds = ['v1'];

describe('useVideoAssignedCounts listener error', () => {
  it('drops the counts it had', () => {
    const { result } = renderHook(() =>
      useVideoAssignedCounts(assignments, loadedIds, 0)
    );
    act(() =>
      listener.next({
        docs: [{ id: 'r1', data: () => ({ answers: [], completedAt: null }) }],
      })
    );
    expect(result.current.v1?.docs).toHaveLength(1);
    act(() => listener.error(new Error('denied')));
    expect(result.current.v1).toBeUndefined();
  });
});
