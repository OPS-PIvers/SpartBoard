import type { QuizQuestion } from '@/types';

const EMPTY = '';

export function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map(
        (k) =>
          `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`
      );
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export function serializeQuestionForHash(q: QuizQuestion): string {
  return stableStringify([
    q.type,
    q.text ?? EMPTY,
    q.correctAnswer ?? EMPTY,
    (q.incorrectAnswers ?? []).filter(Boolean),
    (q.matchingDistractors ?? []).filter(Boolean),
    q.placeholder ?? EMPTY,
    q.rubricSnapshot ? stableStringify(q.rubricSnapshot) : EMPTY,
    ...(q.categories?.length ? [q.categories] : []),
  ]);
}

export async function hashQuestionForTranslation(
  q: QuizQuestion
): Promise<string> {
  const bytes = new TextEncoder().encode(serializeQuestionForHash(q));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}
