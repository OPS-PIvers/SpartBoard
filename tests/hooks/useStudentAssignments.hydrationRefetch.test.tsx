import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { useStudentAssignments } from '@/hooks/useStudentAssignments';

vi.mock('firebase/firestore', async () => {
  const actual =
    await vi.importActual<typeof import('firebase/firestore')>(
      'firebase/firestore'
    );
  return {
    ...actual,
    collection: vi.fn((_db: unknown, ...segments: string[]) => ({
      __name: segments.join('/'),
    })),
    query: vi.fn((ref: unknown) => ({ ...(ref as object) })),
    where: vi.fn(() => ({})),
    orderBy: vi.fn(() => ({})),
    limit: vi.fn(() => ({})),
    onSnapshot: vi.fn(),
    doc: vi.fn((_db: unknown, collectionName: string, id: string) => ({
      __docPath: `${collectionName}/${id}`,
    })),
    getDoc: vi.fn(),
  };
});

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));

type Cb = (snap: {
  docs: { id: string; data: () => Record<string, unknown> }[];
}) => void;

describe('useStudentAssignments — pointer hydration refetch', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not re-fetch a pending pointer session when an unrelated channel snapshot arrives', async () => {
    const listeners: { name: string; cb: Cb }[] = [];
    vi.mocked(firestore.onSnapshot).mockImplementation(((
      ref: unknown,
      cb: Cb
    ) => {
      const name = (ref as { __name?: string }).__name ?? '';
      listeners.push({ name, cb });
      cb({
        docs:
          name === 'student_assignments/student-a/items'
            ? [
                {
                  id: 'gl-hidden',
                  data: () => ({
                    kind: 'guided-learning',
                    sessionId: 'gl-hidden',
                    teacherUid: 't1',
                    classId: 'c1',
                    createdAt: 100,
                    updatedAt: 100,
                  }),
                },
              ]
            : [],
      });
      return () => undefined;
    }) as unknown as typeof firestore.onSnapshot);

    type GetResult = Awaited<ReturnType<typeof firestore.getDoc>>;
    let resolveGet: (v: GetResult) => void = () => undefined;
    vi.mocked(firestore.getDoc).mockImplementation(
      () =>
        new Promise<GetResult>((res) => {
          resolveGet = res;
        })
    );

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );
    await waitFor(() => expect(firestore.getDoc).toHaveBeenCalledTimes(1));

    // An unrelated quiz session arrives while the hydration fetch is in flight.
    const quiz = listeners.find((l) => l.name === 'quiz_sessions');
    expect(quiz).toBeDefined();
    act(() => {
      quiz?.cb({
        docs: [
          {
            id: 'q1',
            data: () => ({
              quizTitle: 'Q',
              classIds: ['c1'],
              status: 'active',
              createdAt: 1,
            }),
          },
        ],
      });
    });

    expect(firestore.getDoc).toHaveBeenCalledTimes(1);

    act(() => {
      resolveGet({
        exists: () => true,
        data: () => ({ title: 'Hidden GL', classIds: ['c1'] }),
      } as unknown as GetResult);
    });
    await waitFor(() =>
      expect(
        result.current.assignments.some((a) => a.sessionId === 'gl-hidden')
      ).toBe(true)
    );
  });
});
