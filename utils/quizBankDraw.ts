import type { QuizQuestion, QuizSessionBankSlot } from '@/types';
import {
  drawServedQuestionIds,
  isValidDraw,
  orderServedQuestions,
  type RandomIndex,
} from '@/utils/questionBanks';

export function sessionTotalQuestions(
  questionIds: readonly string[],
  slots: readonly QuizSessionBankSlot[]
): number {
  const pooled = new Set(slots.flatMap((s) => s.poolQuestionIds));
  const fixed = questionIds.filter((id) => !pooled.has(id)).length;
  return fixed + slots.reduce((sum, s) => sum + s.count, 0);
}

export interface ChosenDraw {
  ids: string[];
  persisted: boolean;
}

export function chooseServedDraw(
  existing: readonly string[] | undefined,
  publicQuestionIds: readonly string[],
  slots: readonly QuizSessionBankSlot[],
  randomIndex?: RandomIndex
): ChosenDraw {
  if (
    existing &&
    existing.length > 0 &&
    isValidDraw(publicQuestionIds, slots, existing)
  ) {
    return { ids: [...existing], persisted: true };
  }
  return {
    ids: drawServedQuestionIds(publicQuestionIds, slots, randomIndex),
    persisted: false,
  };
}

export function exampleServedQuestions(
  questions: QuizQuestion[],
  slots: readonly QuizSessionBankSlot[]
): QuizQuestion[] {
  if (slots.length === 0) return questions;
  return orderServedQuestions(
    questions,
    drawServedQuestionIds(
      questions.map((q) => q.id),
      slots,
      () => 0
    )
  );
}
