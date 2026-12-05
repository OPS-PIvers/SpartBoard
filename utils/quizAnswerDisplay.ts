import type { QuizPublicQuestion } from '@/types';
import { formatRevealedAnswer } from '@/utils/quizFibAlternates';

// Pipe-encoded Matching, Ordering and choose-all answers as readable text; branches on type since Ordering items can hold colons.
export function formatAnswerForDisplay(
  raw: string,
  type: QuizPublicQuestion['type']
): string {
  if (type === 'Matching') {
    return raw
      .split('|')
      .map((pair) => {
        const sep = pair.indexOf(':');
        if (sep < 0) return pair;
        return `${pair.slice(0, sep)} → ${pair.slice(sep + 1)}`;
      })
      .join(', ');
  }
  if (type === 'Ordering' || type === 'MA') {
    return raw.split('|').join(', ');
  }
  if (type === 'FIB') return formatRevealedAnswer(raw);
  return raw;
}
