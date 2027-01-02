import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuizSyncActions } from '@/hooks/useQuizSyncActions';
import type { QuizAssignment, QuizMetadata } from '@/types';

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const quiz = { id: 'q1', sync: { groupId: 'g1' } } as QuizMetadata;
const assignment = { id: 'a1', quizId: 'q1' } as QuizAssignment;

describe('useQuizSyncActions (PLC sync from the Quiz library)', () => {
  const addToast = vi.fn();
  const showConfirm = vi.fn();
  const pullSyncedQuiz = vi.fn();
  const detachSyncedQuiz = vi.fn();
  const previewSyncRemovals = vi.fn();
  const syncAssignmentToLatest = vi.fn();
  const refreshPublishedScores = vi.fn();
  const render = (district = false) =>
    renderHook(() =>
      useQuizSyncActions({
        quizzes: [quiz],
        isDistrictCopy: () => district,
        addToast,
        showConfirm,
        pullSyncedQuiz,
        detachSyncedQuiz,
        previewSyncRemovals,
        syncAssignmentToLatest,
        refreshPublishedScores,
      })
    ).result.current;

  beforeEach(() => {
    vi.resetAllMocks();
    previewSyncRemovals.mockResolvedValue({ removed: [], responseCount: 0 });
    syncAssignmentToLatest.mockResolvedValue({
      updated: true,
      version: 2,
      taggedResponseCount: 0,
    });
  });

  it('pulls and detaches with a message either way', async () => {
    await render().onPullSyncedQuiz(quiz);
    expect(addToast).toHaveBeenLastCalledWith(
      'Quiz updated to latest version.',
      'success'
    );
    pullSyncedQuiz.mockRejectedValue('x');
    await render().onPullSyncedQuiz(quiz);
    expect(addToast).toHaveBeenLastCalledWith(
      'Failed to pull synced quiz.',
      'error'
    );
    await render().onDetachSyncedQuiz(quiz);
    expect(addToast).toHaveBeenLastCalledWith('Stopped syncing.', 'success');
    detachSyncedQuiz.mockRejectedValue(new Error('offline'));
    await render().onDetachSyncedQuiz(quiz);
    expect(addToast).toHaveBeenLastCalledWith('offline', 'error');
  });

  it('syncs without asking when no answered question is dropped', async () => {
    await render(true).onSyncAssignment(assignment);
    expect(previewSyncRemovals).toHaveBeenCalledWith('a1', {
      linkedCopy: true,
    });
    expect(showConfirm).not.toHaveBeenCalled();
    expect(addToast).toHaveBeenCalledWith('Assignment synced.', 'success');
  });

  it('asks first when answered questions would go, and can stop', async () => {
    previewSyncRemovals.mockResolvedValue({
      removed: ['x', 'y'],
      responseCount: 1,
    });
    showConfirm.mockResolvedValue(false);
    await render().onSyncAssignment(assignment);
    expect(showConfirm).toHaveBeenCalledWith(
      'The latest version drops 2 questions that 1 student has already answered. Syncing removes those questions from this assignment. Sync anyway?',
      {
        title: 'Questions removed',
        variant: 'warning',
        confirmLabel: 'Sync anyway',
      }
    );
    expect(syncAssignmentToLatest).not.toHaveBeenCalled();
  });

  it('still syncs when the preview fails', async () => {
    previewSyncRemovals.mockRejectedValue(new Error('x'));
    syncAssignmentToLatest.mockResolvedValue({
      updated: true,
      version: 2,
      taggedResponseCount: 2,
    });
    await render().onSyncAssignment(assignment);
    expect(addToast).toHaveBeenCalledWith(
      'Assignment synced. 2 prior responses tagged.',
      'success'
    );
  });

  it('says so when nothing is newer, or when the sync fails', async () => {
    syncAssignmentToLatest.mockResolvedValueOnce({ updated: false });
    await render().onSyncAssignment(assignment);
    expect(addToast).toHaveBeenLastCalledWith(
      'Assignment is already at the latest version.',
      'info'
    );
    syncAssignmentToLatest.mockRejectedValueOnce('x');
    await render().onSyncAssignment(assignment);
    expect(addToast).toHaveBeenLastCalledWith(
      'Failed to sync assignment.',
      'error'
    );
  });
});
