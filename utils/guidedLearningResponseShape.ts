import type { GuidedLearningResponse } from '@/types';

type GlAnswer = GuidedLearningResponse['answers'][number];

const isAnswerValue = (v: unknown): v is GlAnswer['answer'] =>
  typeof v === 'string' ||
  (Array.isArray(v) && v.every((x) => typeof x === 'string'));

export function wellFormedGlAnswers(raw: unknown): GlAnswer[] {
  if (!Array.isArray(raw)) return [];
  const out: GlAnswer[] = [];
  for (const entry of raw as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const a = entry as Record<string, unknown>;
    if (typeof a.stepId !== 'string' || !isAnswerValue(a.answer)) continue;
    out.push({
      ...(a as unknown as GlAnswer),
      isCorrect: typeof a.isCorrect === 'boolean' ? a.isCorrect : null,
    });
  }
  return out;
}

export function wellFormedGlResponse(
  data: GuidedLearningResponse
): GuidedLearningResponse {
  const { classPeriod, ...rest } = data;
  return {
    ...rest,
    answers: wellFormedGlAnswers(data.answers),
    ...(typeof classPeriod === 'string' ? { classPeriod } : {}),
  };
}
