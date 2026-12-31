import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useQuizQuestionTags } from './useQuizQuestionTags';

const api = vi.hoisted(() => ({
  enabled: true,
  version: 1,
  quizzes: [] as object[],
  saveQuiz: vi.fn(),
  loadQuizData: vi.fn(),
  pullSyncedQuiz: vi.fn(),
  mirror: vi.fn(),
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
    Promise.resolve({ version: api.version, questions: [{ id: 'q1' }] }),
}));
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
      await result.current?.save('q1', [tag]);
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
