import type { QuestionTranslation, QuizQuestion } from '@/types';
import { fibBlankCount, splitBlanks } from './quizFibBlanks';

const FIB_BLANK_RE = /_{2,}/g;

export function countFibBlanks(text: string): number {
  return (text ?? '').match(FIB_BLANK_RE)?.length ?? 0;
}

export type FibTranslationIssue = 'missingAnswer' | 'blankCount';

export function fibTranslationIssue(
  question: Pick<QuizQuestion, 'type' | 'text' | 'correctAnswer'>,
  entry: QuestionTranslation | undefined
): FibTranslationIssue | null {
  if (question.type !== 'FIB' || !entry) return null;
  const typed = splitBlanks(entry.answer ?? '');
  if (
    (question.correctAnswer ?? '').trim() !== '' &&
    Array.from(
      { length: fibBlankCount(question) },
      (_, i) => typed[i] ?? ''
    ).some((a) => a.trim() === '')
  )
    return 'missingAnswer';
  if (countFibBlanks(entry.text) !== countFibBlanks(question.text ?? ''))
    return 'blankCount';
  return null;
}
