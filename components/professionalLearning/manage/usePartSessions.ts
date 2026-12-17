import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useQuiz } from '@/hooks/useQuiz';
import { useVideoActivity } from '@/hooks/useVideoActivity';
import { buildScoreOnSubmitKey } from '@/utils/quizScoreOnSubmit';
import {
  partsNeedingSessions,
  SESSION_PART_KINDS,
} from '@/config/professionalLearningDelivery';
import type { LearningModule } from '@/config/professionalLearningModules';
import {
  publishPartSessions,
  readPartSessions,
} from '../data/learningDelivery';

/** A published module's activity Parts get their staff sessions from the author's Library (B11). */
export function usePartSessions(): (module: LearningModule) => Promise<void> {
  const uid = useContext(AuthContext)?.user?.uid;
  const { quizzes, loadQuizData } = useQuiz(uid);
  const { activities, loadActivityData } = useVideoActivity(uid);

  return async (module) => {
    if (module.status !== 'published') return;
    if (!module.parts.some((p) => SESSION_PART_KINDS.includes(p.kind))) return;
    const needed = partsNeedingSessions(
      module.parts,
      await readPartSessions(module.id)
    );
    if (needed.length === 0) return;
    const content: Record<string, Record<string, unknown>> = {};
    for (const part of needed) {
      if (part.kind === 'quiz') {
        const meta = quizzes.find((q) => q.id === part.itemId);
        if (!meta) throw new Error('activity-missing');
        const quiz = await loadQuizData(meta.driveFileId);
        content[part.id] = {
          ...quiz,
          id: part.itemId,
          key: buildScoreOnSubmitKey(quiz.questions),
        };
      } else {
        const meta = activities.find((a) => a.id === part.itemId);
        if (!meta) throw new Error('activity-missing');
        const activity = await loadActivityData(meta.driveFileId);
        content[part.id] = { ...activity, id: part.itemId };
      }
    }
    await publishPartSessions(module.id, content);
  };
}
