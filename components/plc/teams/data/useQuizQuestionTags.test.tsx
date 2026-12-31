import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { SyncedQuizVersionConflictError } from '@/hooks/useQuiz';
import { useQuizQuestionTags } from './useQuizQuestionTags';

const api = vi.hoisted(() => ({
  enabled: true,
  version: 1,
  quizzes: [] as object[],
  saveQuiz: vi.fn(),
  loadQuizData: vi.fn(),
  pullSyncedQuiz: vi.fn(),
  mirror: vi.fn(),
  participant: vi.fn(),
  questions: [] as object[],
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'lead' },
    canAccessFeature: () => api.enabled,
  }),
}));
vi.mock('@/hooks/useQuiz', () => ({
  SyncedQuizVersionConflictError: class extends Error {},
  useQuiz: () => ({
    quizzes: api.quizzes,
    saveQuiz: api.saveQuiz,
    loadQuizData: api.loadQuizData,
    pullSyncedQuiz: api.pullSyncedQuiz,
    isDriveConnected: true,
  }),
}));
vi.mock('@/hooks/useSyncedQuizGroups', () => ({
  pullSyncedQuizContent: () =>
    Promise.resolve({ version: api.version, questions: api.questions }),
  isSyncedQuizGroupParticipant: api.participant,
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/hooks/usePlcQuizzes', () => ({
  mirrorPlcQuizHeadersBySyncGroup: api.mirror,
}));

const tag = { id: 't1', kind: 'plc' as const, label: 'Solve' };
const meta = {
  id: 'quiz',
  driveFileId: 'old-file',
  sync: { groupId: 'g1', lastSyncedVersion: 1 },
};

describe('useQuizQuestionTags', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.enabled = true;
    api.version = 1;
    api.quizzes = [meta];
    api.questions = [{ id: 'q1' }];
    api.participant.mockResolvedValue(true);
    api.loadQuizData.mockResolvedValue({
      id: 'quiz',
      questions: [{ id: 'q1', text: 'newer wording' }],
    });
    api.saveQuiz.mockResolvedValue({
      title: 'Unit 1',
      questionCount: 1,
      sync: meta.sync,
    });
  });

  it('pulls a newer shared edit before saving the tag', async () => {
    api.version = 2;
    api.pullSyncedQuiz.mockResolvedValue({ ...meta, driveFileId: 'new-file' });
    const { result } = renderHook(() => useQuizQuestionTags('plc', 'g1'));
    await waitFor(() => expect(result.current).not.toBeNull());
    await act(async () => {
      await result.current?.save('q1', [tag], []);
    });
    expect(api.loadQuizData).toHaveBeenCalledWith('new-file');
    expect(api.saveQuiz).toHaveBeenCalledWith(
      {
        id: 'quiz',
        questions: [{ id: 'q1', text: 'newer wording', targets: [tag] }],
      },
      'new-file'
    );
    expect(result.current?.tagsOf.get('q1')).toEqual([tag]);
  });

  const ready = async () => {
    const hook = renderHook(({ group }) => useQuizQuestionTags('plc', group), {
      initialProps: { group: 'g1' },
    });
    await waitFor(() => expect(hook.result.current).not.toBeNull());
    return hook;
  };

  it('keeps a target a teammate added while the picker was open', async () => {
    const theirs = { id: 't2', kind: 'plc' as const, label: 'Theirs' };
    const dropped = { id: 't3', kind: 'plc' as const, label: 'Dropped' };
    api.loadQuizData.mockResolvedValue({
      id: 'quiz',
      questions: [{ id: 'q1', targets: [dropped, theirs] }],
    });
    const { result } = await ready();
    await act(async () => {
      await result.current?.save('q1', [tag], [dropped]);
    });
    expect(api.saveQuiz.mock.calls[0][0]).toEqual({
      id: 'quiz',
      questions: [{ id: 'q1', targets: [theirs, tag] }],
    });
  });

  it('publishes nothing when the targets do not change', async () => {
    const theirs = { id: 't2', kind: 'plc' as const, label: 'Theirs' };
    api.loadQuizData.mockResolvedValue({
      id: 'quiz',
      questions: [{ id: 'q1', targets: [theirs] }],
    });
    const { result } = await ready();
    await act(async () => {
      await result.current?.save('q1', [], []);
    });
    expect(api.saveQuiz).not.toHaveBeenCalled();
    expect(api.mirror).not.toHaveBeenCalled();
    expect(result.current?.tagsOf.get('q1')).toEqual([theirs]);
  });

  it('retries once after a version conflict', async () => {
    api.saveQuiz.mockRejectedValueOnce(
      new SyncedQuizVersionConflictError(1, 2)
    );
    const { result } = await ready();
    await act(async () => {
      await result.current?.save('q1', [tag], []);
    });
    expect(api.saveQuiz).toHaveBeenCalledTimes(2);
  });

  it('never saves once the teacher has left the shared quiz', async () => {
    const { result } = await ready();
    api.participant.mockResolvedValue(false);
    await act(async () => {
      await expect(result.current?.save('q1', [tag], [])).rejects.toThrow();
    });
    expect(api.saveQuiz).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });

  it('offers nothing to a teacher who is not a participant', async () => {
    api.participant.mockResolvedValue(false);
    const { result } = renderHook(() => useQuizQuestionTags('plc', 'g1'));
    await act(() => Promise.resolve());
    expect(result.current).toBeNull();
  });

  it('keeps the shown quiz when a save for another one finishes', async () => {
    api.quizzes = [
      meta,
      {
        id: 'two',
        driveFileId: 'two-file',
        sync: { groupId: 'g2', lastSyncedVersion: 1 },
      },
    ];
    let finish: (value: object) => void = () => undefined;
    api.saveQuiz.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const hook = await ready();
    let saving: Promise<void> | undefined;
    act(() => {
      saving = hook.result.current?.save('q1', [tag], []);
    });
    hook.rerender({ group: 'g2' });
    await waitFor(() => expect(hook.result.current?.groupId).toBe('g2'));
    await act(async () => {
      finish({ title: 'Unit 1', questionCount: 1, sync: meta.sync });
      await saving;
    });
    expect(hook.result.current?.groupId).toBe('g2');
  });

  it('offers nothing for a quiz that is not in the library', () => {
    api.quizzes = [];
    const { result } = renderHook(() => useQuizQuestionTags('plc', 'g1'));
    expect(result.current).toBeNull();
  });

  it('offers nothing with the feature off', () => {
    api.enabled = false;
    const { result } = renderHook(() => useQuizQuestionTags('plc', 'g1'));
    expect(result.current).toBeNull();
  });
});
