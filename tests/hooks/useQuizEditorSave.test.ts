import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuizEditorSave } from '@/hooks/useQuizEditorSave';
import { SyncedQuizVersionConflictError } from '@/hooks/useQuiz';
import { mirrorPlcQuizHeadersBySyncGroup } from '@/hooks/usePlcQuizzes';
import type { Plc, QuizData, QuizMetadata } from '@/types';

vi.mock('@/hooks/useQuiz', () => ({
  SyncedQuizVersionConflictError: class extends Error {},
}));
vi.mock('@/hooks/usePlcQuizzes', () => ({
  mirrorPlcQuizHeadersBySyncGroup: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const quiz = { id: 'q1', title: 'Cells', questions: [] } as unknown as QuizData;
const saved = {
  id: 'q1',
  title: 'Cells',
  driveFileId: 'drive-q1',
  questionCount: 3,
} as QuizMetadata;
const synced = { ...saved, sync: { groupId: 'g1' } } as QuizMetadata;

describe('useQuizEditorSave (saving from the Quiz editor)', () => {
  const calls = {
    addToast: vi.fn(),
    saveQuiz: vi.fn(),
    pullSyncedQuiz: vi.fn(),
    setSavingQuizId: vi.fn(),
    setEditingQuiz: vi.fn(),
    setEditingMeta: vi.fn(),
    setLoadedQuizData: vi.fn(),
    setLoadedQuizFileId: vi.fn(),
  };
  const latestSavedQuiz = { current: null as QuizData | null };
  const save = (editingMeta: QuizMetadata | null) =>
    renderHook(() =>
      useQuizEditorSave({
        ...calls,
        editingMeta,
        latestSavedQuiz,
        plcs: [{ id: 'p1' }] as Plc[],
      })
    ).result.current(quiz);

  beforeEach(() => {
    vi.clearAllMocks();
    latestSavedQuiz.current = null;
    calls.saveQuiz.mockResolvedValue(saved);
    calls.pullSyncedQuiz.mockResolvedValue(undefined);
  });

  it('creates a new quiz and keeps it loaded', async () => {
    await save(null);
    expect(calls.saveQuiz).toHaveBeenCalledWith(quiz, undefined, undefined);
    expect(calls.setEditingMeta).toHaveBeenCalledWith(saved);
    expect(calls.setLoadedQuizFileId).toHaveBeenCalledWith('drive-q1');
    expect(calls.setLoadedQuizData).toHaveBeenCalledWith(quiz);
    expect(latestSavedQuiz.current).toBe(quiz);
    expect(calls.setSavingQuizId.mock.calls).toEqual([[null], [null]]);
    expect(calls.addToast).toHaveBeenCalledWith('Quiz created!', 'success');
  });

  it('saves an unshared quiz without a message', async () => {
    await save(saved);
    expect(calls.setSavingQuizId.mock.calls).toEqual([['q1'], [null]]);
    expect(calls.addToast).not.toHaveBeenCalled();
    expect(mirrorPlcQuizHeadersBySyncGroup).not.toHaveBeenCalled();
  });

  it('updates the PLC copy header for a shared quiz', async () => {
    calls.saveQuiz.mockResolvedValue(synced);
    await save(synced);
    expect(mirrorPlcQuizHeadersBySyncGroup).toHaveBeenCalledWith(
      ['p1'],
      'g1',
      expect.objectContaining({ title: 'Cells', questionCount: 3 })
    );
    expect(calls.addToast).toHaveBeenCalledWith(
      'Update published to your PLC.',
      'success'
    );
  });

  it('pulls a teammate’s newer version and closes the editor', async () => {
    calls.saveQuiz.mockRejectedValue(
      new (SyncedQuizVersionConflictError as unknown as new () => Error)()
    );
    calls.pullSyncedQuiz.mockRejectedValue(new Error('offline'));
    await save(synced);
    expect(calls.pullSyncedQuiz).toHaveBeenCalledWith(synced);
    expect(calls.setEditingQuiz).toHaveBeenCalledWith(null);
    expect(calls.setEditingMeta).toHaveBeenCalledWith(null);
    expect(calls.setSavingQuizId).toHaveBeenLastCalledWith(null);
    expect(calls.setLoadedQuizData).not.toHaveBeenCalled();
    expect(calls.addToast).toHaveBeenCalledWith(
      expect.stringContaining('your unsaved edits were not saved'),
      'warning'
    );
  });

  it('hands any other failure back to the editor', async () => {
    calls.saveQuiz.mockRejectedValue(new Error('offline'));
    await expect(save(saved)).rejects.toThrow('offline');
    expect(calls.setSavingQuizId).toHaveBeenLastCalledWith(null);
    expect(calls.setLoadedQuizData).not.toHaveBeenCalled();
  });
});
