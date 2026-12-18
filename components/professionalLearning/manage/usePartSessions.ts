import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useQuiz } from '@/hooks/useQuiz';
import { useVideoActivity } from '@/hooks/useVideoActivity';
import { useGuidedLearning } from '@/hooks/useGuidedLearning';
import { useFlashcardSets } from '@/hooks/useFlashcardSets';
import { useMiniAppSync } from '@/components/widgets/MiniApp/hooks/useMiniAppSync';
import { buildScoreOnSubmitKey } from '@/utils/quizScoreOnSubmit';
import { loadMiniAppKey } from '@/utils/miniAppResults';
import {
  partsNeedingSessions,
  SESSION_PART_KINDS,
} from '@/config/professionalLearningDelivery';
import type {
  LearningModule,
  ModulePart,
} from '@/config/professionalLearningModules';
import {
  publishPartSessions,
  readPartSessions,
} from '../data/learningDelivery';

const noToast = () => undefined;

const missing = (): never => {
  throw new Error('activity-missing');
};

/** A published module's activity Parts get their staff sessions from the author's Library (B11). */
export function usePartSessions(): (module: LearningModule) => Promise<void> {
  const uid = useContext(AuthContext)?.user?.uid;
  const { quizzes, loadQuizData } = useQuiz(uid);
  const { activities, loadActivityData } = useVideoActivity(uid);
  const { sets: guided, loadSetData } = useGuidedLearning(uid);
  const { sets: cardSets } = useFlashcardSets(uid);
  const { library: miniApps } = useMiniAppSync(noToast);

  const load = async (part: ModulePart): Promise<Record<string, unknown>> => {
    const id = part.itemId;
    switch (part.kind) {
      case 'quiz': {
        const meta = quizzes.find((q) => q.id === id) ?? missing();
        const quiz = await loadQuizData(meta.driveFileId);
        return { ...quiz, key: buildScoreOnSubmitKey(quiz.questions) };
      }
      case 'video-activity': {
        const meta = activities.find((a) => a.id === id) ?? missing();
        return { ...(await loadActivityData(meta.driveFileId)) };
      }
      case 'guided-learning': {
        const meta = guided.find((g) => g.id === id) ?? missing();
        return { ...(await loadSetData(meta.driveFileId)) };
      }
      case 'mini-app': {
        const app = miniApps.find((a) => a.id === id) ?? missing();
        const key =
          app.collectsResults === true && uid
            ? await loadMiniAppKey(uid, app.id)
            : null;
        return { ...app, ...(key ? { key } : {}) };
      }
      case 'flashcards':
        return { ...(cardSets.find((f) => f.id === id) ?? missing()) };
      default:
        return missing();
    }
  };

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
      content[part.id] = { ...(await load(part)), id: part.itemId };
    }
    await publishPartSessions(module.id, content);
  };
}
