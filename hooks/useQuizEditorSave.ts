import type { MutableRefObject } from 'react';
import type {
  Plc,
  QuizBehaviorSettings,
  QuizData,
  QuizMetadata,
} from '@/types';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import { mirrorPlcQuizHeadersBySyncGroup } from '@/hooks/usePlcQuizzes';
import {
  SyncedQuizVersionConflictError,
  type UseQuizResult,
} from '@/hooks/useQuiz';
import { logError } from '@/utils/logError';
import { getQuizBehavior } from '@/utils/quizBehavior';

interface UseQuizEditorSaveArgs {
  editingMeta: QuizMetadata | null;
  plcs: Plc[];
  addToast: DashboardContextValue['addToast'];
  saveQuiz: UseQuizResult['saveQuiz'];
  pullSyncedQuiz: UseQuizResult['pullSyncedQuiz'];
  latestSavedQuiz: MutableRefObject<QuizData | null>;
  setSavingQuizId: (quizId: string | null) => void;
  setEditingQuiz: (quiz: null) => void;
  setEditingMeta: (meta: QuizMetadata | null) => void;
  setLoadedQuizData: (quiz: QuizData) => void;
  setLoadedQuizFileId: (fileId: string | null) => void;
}

export const useQuizEditorSave =
  ({
    editingMeta,
    plcs,
    addToast,
    saveQuiz,
    pullSyncedQuiz,
    latestSavedQuiz,
    setSavingQuizId,
    setEditingQuiz,
    setEditingMeta,
    setLoadedQuizData,
    setLoadedQuizFileId,
  }: UseQuizEditorSaveArgs) =>
  async (updated: QuizData, behavior?: QuizBehaviorSettings): Promise<void> => {
    const isNew = !editingMeta;
    setSavingQuizId(editingMeta?.id ?? null);
    try {
      const saved = await saveQuiz(updated, editingMeta?.driveFileId, behavior);
      setEditingMeta(saved);
      setLoadedQuizFileId(saved.driveFileId ?? null);
      latestSavedQuiz.current = updated;
      if (saved.sync && plcs.length > 0) {
        const published = getQuizBehavior(saved);
        void mirrorPlcQuizHeadersBySyncGroup(
          plcs.map((p) => p.id),
          saved.sync.groupId,
          {
            title: saved.title,
            questionCount: saved.questionCount,
            sessionMode: published.sessionMode,
            sessionOptions: published.sessionOptions,
            attemptLimit: published.attemptLimit,
          }
        );
      }
    } catch (err) {
      if (err instanceof SyncedQuizVersionConflictError) {
        if (editingMeta) {
          try {
            await pullSyncedQuiz(editingMeta);
          } catch (pullErr) {
            logError('Widget.onSave.autoPullAfterConflict', pullErr, {
              quizId: editingMeta.id,
              syncGroupId: editingMeta.sync?.groupId ?? null,
            });
          }
        }
        setEditingQuiz(null);
        setEditingMeta(null);
        addToast(
          'Another teacher published an update to this quiz. We pulled their changes; your unsaved edits were not saved. Reopen the quiz to re-apply.',
          'warning'
        );
        return;
      }
      throw err;
    } finally {
      setSavingQuizId(null);
    }
    setLoadedQuizData(updated);
    if (isNew) addToast('Quiz created!', 'success');
    else if (editingMeta?.sync)
      addToast('Update published to your PLC.', 'success');
  };
