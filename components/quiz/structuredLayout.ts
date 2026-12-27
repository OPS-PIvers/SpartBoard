import type { QuizPublicQuestion } from '@/types';

export const SIDE_BANK_MIN_ITEMS = 5;

export function hasSideBank(question: QuizPublicQuestion): boolean {
  const count =
    question.type === 'Matching'
      ? (question.matchingLeft?.length ?? 0)
      : question.type === 'Ordering'
        ? (question.orderingItems?.length ?? 0)
        : question.type === 'Categorize'
          ? (question.categoryCards?.length ?? 0)
          : 0;
  return count >= SIDE_BANK_MIN_ITEMS;
}

export const SIDE_BANK_WRAPPER =
  'lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0';
export const SIDE_BANK_PANEL = 'lg:sticky lg:top-4';
