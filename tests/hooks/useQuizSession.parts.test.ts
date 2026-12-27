import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { auth } from '@/config/firebase';
import { useQuizSessionStudent } from '@/hooks/useQuizSession';

vi.mock('firebase/firestore');
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('@/utils/quizJoinCodes', () => ({
  findQuizSessionsByCode: vi.fn(() =>
    Promise.resolve([
      {
        id: 's1',
        data: {
          id: 's1',
          quizId: 'quiz-1',
          teacherUid: 't1',
          status: 'active',
          sessionMode: 'student',
          publicQuestions: [],
          classIds: ['A'],
        },
      },
    ])
  ),
  addJoinCodePointerToBatch: vi.fn(),
  deleteJoinCodePointerFromBatch: vi.fn(),
}));
vi.mock('firebase/auth', () => ({
  signInAnonymously: vi.fn(),
  signInWithCustomToken: vi.fn(),
}));

let response: Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  (auth as unknown as { currentUser: unknown }).currentUser = {
    uid: 'sso-1',
    isAnonymous: false,
    getIdTokenResult: () => Promise.resolve({ claims: { classIds: ['A'] } }),
  };
  vi.mocked(firestore.doc).mockImplementation(((...parts: unknown[]) => ({
    path: parts.slice(1).join('/'),
  })) as never);
  const snap = (ref: { path: string }) => {
    const found = ref.path.includes('/responses/');
    return { exists: () => found, data: () => (found ? response : undefined) };
  };
  vi.mocked(firestore.getDoc).mockImplementation(((ref: { path: string }) =>
    Promise.resolve(snap(ref))) as never);
  vi.mocked(firestore.onSnapshot).mockImplementation(((
    ref: { path: string },
    next: (s: unknown) => void
  ) => {
    if (ref.path?.includes('/responses/')) next(snap(ref));
    return vi.fn();
  }) as never);
  vi.mocked(firestore.updateDoc).mockResolvedValue(undefined);
});

describe('finishing a part of a quiz', () => {
  const finishPart = async (status: string) => {
    response = { studentUid: 'sso-1', classId: 'A', status, answers: [] };
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123');
    });
    vi.mocked(firestore.updateDoc).mockClear();
    await act(() => result.current.submitPart(1, true));
    return vi.mocked(firestore.updateDoc).mock.calls[0][1] as unknown as Record<
      string,
      unknown
    >;
  };

  it('marks a student who typed nothing as started', async () => {
    expect(await finishPart('joined')).toMatchObject({
      partsDone: 1,
      partHeld: true,
      status: 'in-progress',
    });
  });

  it('leaves the status alone once the student has answered', async () => {
    expect(await finishPart('in-progress')).not.toHaveProperty('status');
  });
});
