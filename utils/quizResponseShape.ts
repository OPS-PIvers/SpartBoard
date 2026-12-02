import type { QuizResponseAnswer } from '@/types';

/** The answer entries a teacher view can read; a student can write anything here, so malformed entries are dropped. */
export function wellFormedAnswers(raw: unknown): QuizResponseAnswer[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (a): a is QuizResponseAnswer =>
      typeof a === 'object' &&
      a !== null &&
      typeof (a as { questionId?: unknown }).questionId === 'string' &&
      typeof (a as { answer?: unknown }).answer === 'string'
  );
}
