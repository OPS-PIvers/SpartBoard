import { multiAnswerOptions } from '@/utils/quizMultiAnswer';
import type { QuizQuestion } from '@/types';

export function selectLimit(
  question: { type: string; selectCount?: number },
  optionCount: number
): number | null {
  const n = question.selectCount;
  return question.type === 'MA' &&
    typeof n === 'number' &&
    Number.isInteger(n) &&
    n >= 1 &&
    n <= optionCount
    ? n
    : null;
}

export function isSelectFull(
  question: { type: string; selectCount?: number; choices?: string[] },
  picked: number
): boolean {
  const limit = selectLimit(question, question.choices?.length ?? 0);
  return limit !== null && picked >= limit;
}

export function selectCountAfterEdit(
  current: number,
  markedBefore: number,
  markedAfter: number,
  optionCount: number
): number {
  const wanted =
    current === markedBefore ? markedAfter : Math.max(current, markedAfter);
  return Math.min(Math.max(wanted, 1), Math.max(optionCount, 1));
}

export function printedSelectCount(question: QuizQuestion): {
  selectCount?: number;
} {
  if (question.type !== 'MA') return {};
  const limit = selectLimit(question, multiAnswerOptions(question).length);
  return limit === null ? {} : { selectCount: limit };
}
