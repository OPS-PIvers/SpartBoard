import type { QuizQuestion } from '@/types';
import {
  FIB_BLANK_SEP,
  formatBlanks,
  isMultiBlank,
  revealMultiBlank,
} from './quizFibBlanks';

const REVEAL_SEPARATOR = '\n';

export function fibAlternateAnswers(
  q: Pick<QuizQuestion, 'type' | 'correctAnswer' | 'alternateAnswers'>
): string[] {
  if (q.type !== 'FIB') return [];
  const main = q.correctAnswer.trim().toLowerCase();
  const seen = new Set<string>([main]);
  const out: string[] = [];
  for (const raw of q.alternateAnswers ?? []) {
    const a = raw.trim();
    if (!a || seen.has(a.toLowerCase())) continue;
    seen.add(a.toLowerCase());
    out.push(a);
  }
  return out;
}

export function revealValueFor(
  q: Pick<
    QuizQuestion,
    'type' | 'correctAnswer' | 'alternateAnswers' | 'blankAlternates'
  >
): string {
  if (isMultiBlank(q)) return revealMultiBlank(q);
  const alternates = fibAlternateAnswers(q);
  return alternates.length === 0
    ? q.correctAnswer
    : [q.correctAnswer, ...alternates].join(REVEAL_SEPARATOR);
}

export function splitRevealedAnswer(revealed: string): string[] {
  return revealed.split(REVEAL_SEPARATOR);
}

export function formatRevealedAnswer(revealed: string): string {
  if (revealed.includes(FIB_BLANK_SEP))
    return formatBlanks(revealed, formatRevealedAnswer);
  const [main, ...rest] = splitRevealedAnswer(revealed);
  return rest.length === 0
    ? revealed
    : `${main} (also accepted: ${rest.join(', ')})`;
}
