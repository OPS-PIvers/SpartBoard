import type { QuizPublicQuestion } from '@/types';
import { formatRevealedAnswer } from '@/utils/quizFibAlternates';
import { parseCategorizeAnswer } from '@/functions/src/shared/quizCategorize';

export function formatCategorizeAnswer(
  raw: string,
  categoryOrder: readonly string[] = []
): string {
  const groups = new Map<string, string[]>(
    categoryOrder.map((category) => [category.trim(), []])
  );
  for (const { card, category } of parseCategorizeAnswer(raw)) {
    if (!category) continue;
    const cards = groups.get(category);
    if (cards) cards.push(card);
    else groups.set(category, [card]);
  }
  return [...groups]
    .filter(([, cards]) => cards.length > 0)
    .map(([category, cards]) => `${category}: ${cards.join(', ')}`)
    .join('; ');
}

export function samePlacedCards(
  a: string,
  b: string,
  normalize: (s: string) => string
): boolean {
  const placed = (raw: string) =>
    parseCategorizeAnswer(raw)
      .filter((pair) => pair.category !== '')
      .map((pair) => normalize(`${pair.card}:${pair.category}`))
      .sort()
      .join('|');
  return placed(a) === placed(b);
}

export function formatAnswerForDisplay(
  raw: string,
  type: QuizPublicQuestion['type']
): string {
  if (type === 'Categorize') return formatCategorizeAnswer(raw);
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
