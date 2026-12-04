import type { QuizPublicQuestion } from '@/types';
import { formatRevealedAnswer } from '@/utils/quizFibAlternates';

/**
 * Format pipe-encoded matching/ordering answers for human display. MC/FIB
 * answers come through as plain strings and pass through untouched.
 *
 * Branch on `type` rather than sniffing the string for `:` — Ordering
 * items can legitimately contain colons (e.g. "9:00 AM", "H:O ratio")
 * that would otherwise be reformatted as "left → right" pairs.
 */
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
