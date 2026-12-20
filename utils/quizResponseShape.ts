import type { QuizResponse, QuizResponseAnswer } from '@/types';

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

export function wellFormedQuizResponse<T extends QuizResponse>(data: T): T {
  const { classPeriod, ...rest } = data;
  return {
    ...rest,
    answers: wellFormedAnswers(data.answers),
    ...(typeof classPeriod === 'string' ? { classPeriod } : {}),
  } as T;
}
