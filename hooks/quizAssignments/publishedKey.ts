import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizData } from '@/types';
import {
  calcModifiedNeedsAnswer,
  isCalcQuestion,
  type CalcSpec,
} from '@/functions/src/shared/quizCalculated';
import { buildRevealedExplanations } from '@/utils/quizExplanations';
import { dedupeQuestionsById } from '@/utils/quizMaxPoints';
import { withModificationLevel } from '@/functions/src/shared/quizModificationLevels';
import { stableStringify } from '@/utils/stableStringify';
import {
  buildRevealedAnswers,
  buildRevealedRubricExamples,
} from './publishGrading';
import { QUIZ_ASSIGNMENTS_COLLECTION } from './writers';

export const PUBLISHED_KEY_DOC = 'published';

const LEVELS = [0, 1, 2] as const;

export const publishedKeyRef = (userId: string, assignmentId: string) =>
  doc(
    db,
    'users',
    userId,
    QUIZ_ASSIGNMENTS_COLLECTION,
    assignmentId,
    'key',
    PUBLISHED_KEY_DOC
  );

interface CalcVersion {
  spec: CalcSpec | null;
  fixed: boolean;
}

export function buildPublishedKey(quiz: QuizData): Record<string, unknown> {
  const examples = buildRevealedRubricExamples(quiz);
  const explanations = buildRevealedExplanations(quiz);
  const calc = dedupeQuestionsById(quiz.questions)
    .filter(isCalcQuestion)
    .map((base) => ({
      id: base.id,
      levels: LEVELS.map((level): CalcVersion => {
        const q = withModificationLevel(base, level);
        return {
          spec: q.calc ?? null,
          fixed:
            level > 0 &&
            !!q.calc &&
            calcModifiedNeedsAnswer(q.modifiedText, q.calc, q.text),
        };
      }),
    }));
  return {
    revealedAnswers: buildRevealedAnswers(quiz),
    ...(examples ? { revealedRubricExamples: examples } : {}),
    ...(explanations ? { revealedExplanations: explanations } : {}),
    ...(calc.length > 0 ? { calc } : {}),
  };
}

export async function refreshPublishedKey(
  userId: string,
  assignmentId: string,
  quiz: QuizData
): Promise<void> {
  const ref = publishedKeyRef(userId, assignmentId);
  const next = buildPublishedKey(quiz);
  const current = (await getDoc(ref)).data();
  if (current && stableStringify(current) === stableStringify(next)) return;
  await setDoc(ref, next);
}
