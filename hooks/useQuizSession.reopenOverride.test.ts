import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { useQuizSessionTeacher } from '@/hooks/useQuizSession';
import { auth } from '@/config/firebase';

vi.mock('firebase/firestore');
vi.mock('firebase/auth', () => ({
  signInAnonymously: vi.fn().mockResolvedValue({ user: { uid: 'anon-uid' } }),
  signInWithCustomToken: vi.fn(),
}));

const NESTED = [
  'resultsOverride.revealedAnswers',
  'resultsOverride.revealedExplanations',
  'resultsOverride.revealedRubricExamples',
  'resultsOverride.revealedRubrics',
];

const update = vi.fn();
let listeners: ((snap: unknown) => void)[] = [];

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

async function writtenBy(
  action: 'reopenStudentAttempt' | 'unlockStudentAttempt',
  teacherUid = 'teacher-1'
): Promise<Record<string, unknown>> {
  const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
  act(() => {
    listeners[0]({
      exists: () => true,
      data: () => ({ teacherUid, status: 'active', publicQuestions: [] }),
    });
    listeners[1]({
      docs: [
        {
          id: 's1',
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [],
            resultsOverride: { mode: 'hidden', publishedAt: 1 },
          }),
        },
      ],
    });
  });
  await waitFor(() => expect(result.current.responses).toHaveLength(1));
  await act(async () => {
    await result.current[action]('s1');
  });
  return update.mock.calls[0][1] as Record<string, unknown>;
}

const overrideKeys = (patch: object) =>
  Object.keys(patch)
    .filter((k) => k.startsWith('resultsOverride'))
    .sort();

describe('useQuizSessionTeacher results setting on reopen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listeners = [];
    (auth as unknown as { currentUser: { uid: string } }).currentUser = {
      uid: 'teacher-1',
    };
    mocked(firestore.onSnapshot).mockImplementation(
      (_target: unknown, onNext: (snap: unknown) => void) => {
        listeners.push(onNext);
        return vi.fn();
      }
    );
    mocked(firestore.deleteField).mockReturnValue('delete-field');
    mocked(firestore.getDoc).mockResolvedValue({ exists: () => false });
    mocked(firestore.writeBatch).mockReturnValue({
      update,
      delete: vi.fn(),
      commit: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('drops the whole setting so the student follows the class', async () => {
    const patch = await writtenBy('reopenStudentAttempt');
    expect(overrideKeys(patch)).toEqual(['resultsOverride']);
    expect(patch.resultsOverride).toBe('delete-field');
  });

  it('keeps the setting on an unlock', async () => {
    expect(overrideKeys(await writtenBy('unlockStudentAttempt'))).toEqual(
      NESTED
    );
  });

  it.each(['reopenStudentAttempt', 'unlockStudentAttempt'] as const)(
    'clears added time on %s',
    async (action) => {
      expect((await writtenBy(action)).supportRun).toBe('delete-field');
    }
  );

  it("keeps the setting on another teacher's session, which the rules protect", async () => {
    expect(
      overrideKeys(await writtenBy('reopenStudentAttempt', 'teacher-2'))
    ).toEqual(NESTED);
  });
});
