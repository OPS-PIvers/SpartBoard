import { useCallback, useEffect, useState } from 'react';
import type { QuestionTargetTag, QuizQuestion } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useQuiz, SyncedQuizVersionConflictError } from '@/hooks/useQuiz';
import { mirrorPlcQuizHeadersBySyncGroup } from '@/hooks/usePlcQuizzes';
import {
  isSyncedQuizGroupParticipant,
  pullSyncedQuizContent,
} from '@/hooks/useSyncedQuizGroups';
import { isDistrictLinkedCopy } from '@/utils/districtLibraryOrigin';
import { getQuizBehavior } from '@/utils/quizBehavior';
import { logError } from '@/utils/logError';

export interface QuestionTagEditor {
  plcId: string;
  groupId: string;
  tagsOf: ReadonlyMap<string, QuestionTargetTag[]>;
  save: (
    questionId: string,
    tags: QuestionTargetTag[],
    openedWith: QuestionTargetTag[]
  ) => Promise<void>;
}

const sameTargets = (
  a: readonly QuestionTargetTag[],
  b: readonly QuestionTargetTag[]
) => {
  const ids = new Set(a.map((t) => t.id));
  return a.length === b.length && b.every((t) => ids.has(t.id));
};

const applyTagEdit = (
  current: readonly QuestionTargetTag[],
  next: readonly QuestionTargetTag[],
  openedWith: readonly QuestionTargetTag[]
): QuestionTargetTag[] => {
  const opened = new Set(openedWith.map((t) => t.id));
  const chosen = new Set(next.map((t) => t.id));
  const kept = current.filter((t) => chosen.has(t.id) || !opened.has(t.id));
  const have = new Set(kept.map((t) => t.id));
  return [...kept, ...next.filter((t) => !opened.has(t.id) && !have.has(t.id))];
};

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

  const uid = user?.uid;
  const [loaded, setLoaded] = useState<{
    groupId: string;
    tagsOf: Map<string, QuestionTargetTag[]>;
  } | null>(null);

  const forget = useCallback((groupId: string) => {
    setLoaded((prev) => (prev?.groupId === groupId ? null : prev));
  }, []);

  useEffect(() => {
    if (!editableGroupId || !uid) return;
    let cancelled = false;
    const load = async () => {
      if (!(await isSyncedQuizGroupParticipant(editableGroupId, uid))) {
        if (!cancelled) forget(editableGroupId);
        return;
      }
      const content = await pullSyncedQuizContent(editableGroupId);
      if (!cancelled) {
        setLoaded({
          groupId: editableGroupId,
          tagsOf: tagMap(content.questions),
        });
      }
    };
    load().catch((err: unknown) => {
      logError('useQuizQuestionTags.load', err, { groupId: editableGroupId });
    });
    return () => {
      cancelled = true;
    };
  }, [editableGroupId, version, uid, forget]);

  const save = useCallback(
    async (
      questionId: string,
      tags: QuestionTargetTag[],
      openedWith: QuestionTargetTag[]
    ) => {
      const groupId = meta?.sync?.groupId;
      if (!meta || !groupId || !uid) throw new Error('Quiz is not editable.');

      const write = async () => {
        if (!(await isSyncedQuizGroupParticipant(groupId, uid))) {
          forget(groupId);
          throw new Error('Quiz is no longer shared with the team.');
        }
        const canonical = await pullSyncedQuizContent(groupId);
        const current =
          canonical.version === meta.sync?.lastSyncedVersion
            ? meta
            : await pullSyncedQuiz(meta);
        const quiz = await loadQuizData(current.driveFileId);
        const question = quiz.questions.find((q) => q.id === questionId);
        if (!question) {
          throw new Error('Question is no longer in the quiz.');
        }
        const before = question.targets ?? [];
        const targets = applyTagEdit(before, tags, openedWith);
        if (sameTargets(before, targets)) {
          return { saved: null, questions: quiz.questions };
        }
        const questions = quiz.questions.map((q) =>
          q.id === questionId
            ? { ...q, targets: targets.length ? targets : undefined }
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
      setLoaded((prev) =>
        prev?.groupId === groupId
          ? { groupId, tagsOf: tagMap(questions) }
          : prev
      );
      if (!saved) return;
      const published = getQuizBehavior(saved);
      void mirrorPlcQuizHeadersBySyncGroup([plcId], groupId, {
        title: saved.title,
        questionCount: saved.questionCount,
        sessionMode: published.sessionMode,
        sessionOptions: published.sessionOptions,
        attemptLimit: published.attemptLimit,
      });
    },
    [meta, uid, plcId, saveQuiz, loadQuizData, pullSyncedQuiz, forget]
  );

  if (!editableGroupId || loaded?.groupId !== editableGroupId) return null;
  return { plcId, groupId: editableGroupId, tagsOf: loaded.tagsOf, save };
}
