import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useVideoAssignedCounts,
  type MarkedAssignment,
} from './vaAssignedCounts';

const listeners = vi.hoisted(() => new Map<string, (snap: unknown) => void>());
const failures = vi.hoisted(() => new Map<string, (err: Error) => void>());
const opened = vi.hoisted((): string[] => []);
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => {
  const path = (_db: unknown, ...parts: string[]) => parts.join('/');
  return {
    collection: path,
    doc: path,
    getDoc: () =>
      Promise.resolve({
        exists: () => true,
        data: () => ({
          questions: [
            {
              id: 'q1',
              type: 'SA',
              correctAnswer: '',
              points: 1,
              timestamp: 5,
            },
          ],
        }),
      }),
    onSnapshot: (
      ref: string,
      next: (snap: unknown) => void,
      error: (err: Error) => void
    ) => {
      opened.push(ref);
      listeners.set(ref, next);
      failures.set(ref, error);
      return () => {
        listeners.delete(ref);
        failures.delete(ref);
      };
    },
  };
});

const RESPONSES = 'video_activity_sessions/a1/responses';
const GRADES = 'video_activity_sessions/a1/grades';
const assignments = [
  { id: 'a1', status: 'active', sessionMode: 'student' } as MarkedAssignment,
];
const loadedIds = ['a1'];
const counts = () =>
  renderHook(() => useVideoAssignedCounts(assignments, loadedIds, 0));
const emit = (path: string, id: string, data: object) =>
  act(() => listeners.get(path)?.({ docs: [{ id, data: () => data }] }));

beforeEach(() => {
  opened.length = 0;
});

describe('useVideoAssignedCounts listener error', () => {
  it('drops the counts it had', () => {
    const failing = [{ id: 'v1', status: 'active' } as MarkedAssignment];
    const { result } = renderHook(() =>
      useVideoAssignedCounts(failing, ['v1'], 0)
    );
    emit('video_activity_sessions/v1/responses', 'r1', {
      answers: [],
      completedAt: null,
    });
    expect(result.current.v1?.docs).toHaveLength(1);
    act(() =>
      failures.get('video_activity_sessions/v1/responses')?.(
        new Error('denied')
      )
    );
    expect(result.current.v1).toBeUndefined();
  });
});

describe('Video Activity assigned counts opened again soon after', () => {
  it('shows the same counts without opening the listeners again', async () => {
    const first = counts();
    emit(RESPONSES, 's1', {
      studentUid: 's1',
      completedAt: 1,
      answers: [{ questionId: 'q1', answer: 'mitochondria', answeredAt: 1 }],
    });
    await waitFor(() => expect(first.result.current.a1?.needsGrading).toBe(1));
    emit(GRADES, 's1', {
      grading: { q1: { pointsAwarded: 1, gradedBy: 't', gradedAt: 2 } },
      attempt: 0,
      updatedAt: 2,
    });
    await waitFor(() => expect(first.result.current.a1?.needsGrading).toBe(0));
    const before = first.result.current.a1;
    first.unmount();

    const second = counts();
    await waitFor(() => expect(second.result.current.a1).toEqual(before));
    expect(opened).toEqual([RESPONSES, GRADES]);
  });
});
