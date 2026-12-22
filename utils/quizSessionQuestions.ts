import type { QuizPublicQuestion, QuizQuestion } from '@/types';
import { categorizeAssignBlocker } from '@/utils/activityCompleteness';
import { alignToPreviousOrder } from '@/utils/quizLocalizedArrays';

export function assertAskable(
  questions: QuizQuestion[],
  viewOnly: boolean
): void {
  const blocker = viewOnly ? null : categorizeAssignBlocker(questions);
  if (blocker) throw new Error(`This quiz can't be assigned yet: ${blocker}.`);
}

export function keepOrder(
  fresh: QuizPublicQuestion,
  previous: QuizPublicQuestion | undefined,
  servedLocales: ReadonlySet<string>
): QuizPublicQuestion {
  return servedLocales.size > 0 || fresh.type === 'Categorize'
    ? alignToPreviousOrder(fresh, previous)
    : fresh;
}
