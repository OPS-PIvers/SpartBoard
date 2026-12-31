import { useCallback, useEffect, useState } from 'react';
import type { QuestionTargetTag, QuizQuestion } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useQuiz, SyncedQuizVersionConflictError } from '@/hooks/useQuiz';
import { mirrorPlcQuizHeadersBySyncGroup } from '@/hooks/usePlcQuizzes';
import { pullSyncedQuizContent } from '@/hooks/useSyncedQuizGroups';
import { isDistrictLinkedCopy } from '@/utils/districtLibraryOrigin';
import { getQuizBehavior } from '@/utils/quizBehavior';
import { logError } from '@/utils/logError';

export interface QuestionTagEditor {
  tagsOf: ReadonlyMap<string, QuestionTargetTag[]>;
  save: (questionId: string, tags: QuestionTargetTag[]) => Promise<void>;
}

const tagMap = (questions: readonly QuizQuestion[]) =>
  new Map(questions.map((q) => [q.id, q.targets ?? []]));

export function useQuizQuestionTags(
  plcId: string,
  quizGroupId: string | null
): QuestionTagEditor | null {
  const { user, canAccessFeature } = useAuth();
  const enabled = canAccessFeature('plc-tag-questions');
  const {
    quizzes,
    saveQuiz,
    loadQuizData,
    pullSyncedQuiz,
    isDriveConnected,
  } = useQuiz(enabled ? user?.uid : undefined);
  const meta =
    enabled && isDriveConnected && quizGroupId
      ? quizzes.find(
          (q) => q.sync?.groupId === quizGroupId && !isDistrictLinkedCopy(q)
        )
      : undefined;
  const editableGroupId = meta?.sync?.groupId ?? null;
  const version = meta?.sync?.lastSyncedVersion;

  const [loaded, setLoaded] = useState<{
    groupId: string;
    tagsOf: Map<string, QuestionTargetTag[]>;
  } | null>(null);

  useEffect(() => {
    if (!editableGroupId) return;
    let cancelled = false;
    pullSyncedQuizContent(editableGroupId)
      .then((content) => {
        if (!cancelled) {
          setLoaded({
            groupId: editableGroupId,
            tagsOf: tagMap(content.questions),
          });
        }
      })
      .catch((err: unknown) => {
        logError('useQuizQuestionTags.load', err, { groupId: editableGroupId });
      });
    return () => {
      cancelled = true;
    };
  }, [editableGroupId, version]);

  const save = useCallback(
    async (questionId: string, tags: QuestionTargetTag[]) => {
      const groupId = meta?.sync?.groupId;
      if (!meta || !groupId) throw new Error('Quiz is not editable.');

      const write = async () => {
        const canonical = await pullSyncedQuizContent(groupId);
        const current =
          canonical.version === meta.sync?.lastSyncedVersion
            ? meta
            : await pullSyncedQuiz(meta);
        const quiz = await loadQuizData(current.driveFileId);
        if (!quiz.questions.some((q) => q.id === questionId)) {
          throw new Error('Question is no longer in the quiz.');
        }
        const questions = quiz.questions.map((q) =>
          q.id === questionId
            ? { ...q, targets: tags.length ? tags : undefined }
            : q
        );
        const saved = await saveQuiz(
          { ...quiz, questions },
          current.driveFileId
        );
        if (saved.sync?.groupId !== groupId) {
          throw new Error('Quiz is no longer shared with the team.');
        }
        return { saved, questions };
      };

      const { saved, questions } = await write().catch((err: unknown) => {
        if (err instanceof SyncedQuizVersionConflictError) return write();
        throw err;
      });
      setLoaded({ groupId, tagsOf: tagMap(questions) });
      const published = getQuizBehavior(saved);
      void mirrorPlcQuizHeadersBySyncGroup([plcId], groupId, {
        title: saved.title,
        questionCount: saved.questionCount,
        sessionMode: published.sessionMode,
        sessionOptions: published.sessionOptions,
        attemptLimit: published.attemptLimit,
      });
    },
    [meta, plcId, saveQuiz, loadQuizData, pullSyncedQuiz]
  );

  if (!editableGroupId || loaded?.groupId !== editableGroupId) return null;
  return { tagsOf: loaded.tagsOf, save };
}
