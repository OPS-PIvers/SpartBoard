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
  teacherUid = 'teacher-1',
  extra: Record<string, unknown> = {},
  sessionExtra: Record<string, unknown> = {},
  loadedOverrides?: Parameters<typeof useQuizSessionTeacher>[1]
): Promise<Record<string, unknown>> {
  const { result } = renderHook(() =>
    useQuizSessionTeacher('sess-1', loadedOverrides)
  );
  act(() => {
    listeners[0]({
      exists: () => true,
      data: () => ({
        teacherUid,
        status: 'active',
        publicQuestions: [],
        ...sessionExtra,
      }),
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
            ...extra,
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

  it.each([
    ['reopenStudentAttempt', { extraMs: 300_000 }],
    ['unlockStudentAttempt', { extraMs: 1_200_000 }],
    ['reopenStudentAttempt', { extraMs: 0, pausedAt: 5 }],
  ] as const)(
    '%s restarts the clock when it clears held time',
    async (action, supportRun) => {
      const patch = await writtenBy(action, 'teacher-1', {
        attemptStartedAt: 1,
        supportRun,
      });
      expect(patch.supportRun).toBe('delete-field');
      expect(patch.timeUp).toBe('delete-field');
      expect(patch).toHaveProperty('attemptStartedAt');
    }
  );

  it('keeps the running clock when no time was held', async () => {
    const patch = await writtenBy('unlockStudentAttempt', 'teacher-1', {
      attemptStartedAt: 1,
    });
    expect(patch).not.toHaveProperty('attemptStartedAt');
    expect(patch).not.toHaveProperty('timeUp');
  });

  const timed = { assignmentId: 'sess-1', timeLimitMinutes: 30 };
  const startedMinutesAgo = (minutes: number) => ({
    attemptStartedAt: Date.now() - minutes * 60_000,
  });
  const assignmentWith = (timeMultiplier: unknown) => {
    mocked(firestore.getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ overridesByStudentUid: { s1: { timeMultiplier } } }),
    });
  };

  it.each([
    [undefined, 35, true],
    [1.5, 35, false],
    [1.5, 46, true],
    [2, 59, false],
    [2, 61, true],
    ['unlimited', 600, false],
  ] as const)(
    'with %s time at minute %i of 30, restarting the clock is %s',
    async (multiplier, minutes, restarts) => {
      assignmentWith(multiplier);
      const patch = await writtenBy(
        'reopenStudentAttempt',
        'teacher-1',
        startedMinutesAgo(minutes),
        timed
      );
      expect('attemptStartedAt' in patch).toBe(restarts);
      expect(firestore.doc).toHaveBeenCalledWith(
        expect.anything(),
        'users',
        'teacher-1',
        'quiz_assignments',
        'sess-1'
      );
    }
  );

  it('does not count a pause that is still open', async () => {
    const patch = await writtenBy(
      'reopenStudentAttempt',
      'teacher-1',
      startedMinutesAgo(40),
      { ...timed, status: 'paused', pausedAt: Date.now() - 30 * 60_000 }
    );
    expect(patch).not.toHaveProperty('attemptStartedAt');
  });

  it.each([
    [25, true],
    [5, false],
  ] as const)(
    'counts the time since a let-in %i minutes ago during a Class pause',
    async (minutesAgo, restarts) => {
      const at = Date.now() - minutesAgo * 60_000;
      const until = Date.now() + 30 * 60_000;
      const patch = await writtenBy(
        'reopenStudentAttempt',
        'teacher-1',
        { ...startedMinutesAgo(45), classId: 'c1' },
        {
          ...timed,
          periodAccess: {
            c1: { state: 'closed', pausedAt: Date.now() - 35 * 60_000 },
          },
          studentAccess: { s1: until },
          studentLetIn: { s1: { at, until } },
        }
      );
      expect('attemptStartedAt' in patch).toBe(restarts);
    }
  );

  it("uses the loaded overrides on another teacher's session", async () => {
    const patch = await writtenBy(
      'reopenStudentAttempt',
      'teacher-2',
      startedMinutesAgo(35),
      timed,
      { s1: { timeMultiplier: 1.5 } }
    );
    expect(patch).not.toHaveProperty('attemptStartedAt');
    expect(firestore.doc).not.toHaveBeenCalledWith(
      expect.anything(),
      'users',
      'teacher-2',
      'quiz_assignments',
      'sess-1'
    );
  });

  it.each([{ timeUp: true }, { supportRun: { extraMs: 300_000 } }])(
    'skips the assignment read when %o already restarts the clock',
    async (held) => {
      const patch = await writtenBy(
        'reopenStudentAttempt',
        'teacher-1',
        { ...startedMinutesAgo(1), ...held },
        timed
      );
      expect(patch).toHaveProperty('attemptStartedAt');
      expect(firestore.doc).not.toHaveBeenCalledWith(
        expect.anything(),
        'users',
        'teacher-1',
        'quiz_assignments',
        'sess-1'
      );
    }
  );

  it("keeps the setting on another teacher's session, which the rules protect", async () => {
    expect(
      overrideKeys(await writtenBy('reopenStudentAttempt', 'teacher-2'))
    ).toEqual(NESTED);
  });
});

describe('reopening on a session that keeps student times on their own docs', () => {
  const MIN = 60_000;

  it('counts the time a Let in on the doc gave them', async () => {
    vi.clearAllMocks();
    listeners = [];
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
    const ago = (minutes: number) => Date.now() - minutes * MIN;
    const until = ago(5);
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    act(() => {
      listeners[0]({
        exists: () => true,
        data: () => ({
          teacherUid: 'teacher-1',
          status: 'active',
          publicQuestions: [],
          studentTimesHidden: true,
          timeLimitMinutes: 30,
          periodAccess: {
            c1: { state: 'closed', closedAt: ago(45), pausedAt: ago(45) },
          },
        }),
      });
      listeners[1]({
        docs: [
          {
            id: 's1',
            data: () => ({
              studentUid: 's1',
              classId: 'c1',
              status: 'completed',
              answers: [],
              attemptStartedAt: ago(50),
            }),
          },
        ],
      });
    });
    act(() =>
      listeners[2]({
        docs: [
          {
            id: 's1',
            data: () => ({
              studentAccess: { s1: until },
              studentLetIn: { s1: { at: ago(40), until } },
            }),
          },
        ],
      })
    );
    await waitFor(() => expect(result.current.responses).toHaveLength(1));
    await act(async () => {
      await result.current.reopenStudentAttempt('s1');
    });
    expect(update.mock.calls[0][1]).toHaveProperty('attemptStartedAt');
  });
});
