import { createHash } from 'node:crypto';

export interface HashableQuestion {
  type: string;
  text?: string;
  correctAnswer?: string;
  incorrectAnswers?: string[];
  matchingDistractors?: string[];
  categories?: string[];
  placeholder?: string;
  rubricSnapshot?: unknown;
}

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

export function serializeQuestionForHash(q: HashableQuestion): string {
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

export function hashQuestionForTranslation(q: HashableQuestion): string {
  return createHash('sha256')
    .update(serializeQuestionForHash(q), 'utf8')
    .digest('hex')
    .slice(0, 16);
}
