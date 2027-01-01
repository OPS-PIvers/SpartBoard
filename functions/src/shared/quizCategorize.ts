export const MIN_CATEGORIES = 2;
export const MAX_CATEGORIES = 4;

export interface CategorizePair {
  card: string;
  category: string;
}

export function parseCategorizeAnswer(raw: string): CategorizePair[] {
  return (raw ?? '')
    .split('|')
    .map((part) => {
      const sep = part.indexOf(':');
      return sep < 0
        ? { card: part.trim(), category: '' }
        : {
            card: part.slice(0, sep).trim(),
            category: part.slice(sep + 1).trim(),
          };
    })
    .filter((pair) => pair.card !== '');
}

export function joinCategorizeAnswer(pairs: readonly CategorizePair[]): string {
  return pairs.map((pair) => `${pair.card}:${pair.category}`).join('|');
}

export function placedCategorizeAnswer(
  pairs: readonly CategorizePair[]
): string {
  return joinCategorizeAnswer(pairs.filter((pair) => pair.category !== ''));
}

export function categoriesOf(question: {
  categories?: unknown;
  correctAnswer?: unknown;
}): string[] {
  const listed = Array.isArray(question.categories)
    ? question.categories.filter(
        (c): c is string => typeof c === 'string' && c.trim() !== ''
      )
    : [];
  if (listed.length > 0) return listed;
  const key =
    typeof question.correctAnswer === 'string' ? question.correctAnswer : '';
  return [
    ...new Set(
      parseCategorizeAnswer(key)
        .map((pair) => pair.category)
        .filter(Boolean)
    ),
  ];
}

export interface CategorizeScore {
  right: number;
  extras: number;
  total: number;
  exact: boolean;
  fraction: number;
}

export function scoreCategorize(
  key: string,
  given: string,
  normalize: (s: string) => string
): CategorizeScore {
  const expected = new Map<string, string>();
  for (const { card, category } of parseCategorizeAnswer(key)) {
    if (category) expected.set(normalize(card), normalize(category));
  }
  const seen = new Set<string>();
  let right = 0;
  let extras = 0;
  for (const { card, category } of parseCategorizeAnswer(given)) {
    const id = normalize(card);
    if (!category || seen.has(id)) continue;
    seen.add(id);
    if (!expected.has(id)) extras++;
    else if (expected.get(id) === normalize(category)) right++;
  }
  const total = expected.size;
  return {
    right,
    extras,
    total,
    exact: total > 0 && right === total && extras === 0,
    fraction: total === 0 ? 0 : Math.max(0, right - extras) / total,
  };
}
