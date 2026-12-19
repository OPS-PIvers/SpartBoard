import type { QuizQuestion, StudentOverride } from '@/types';

export interface HiddenOptionTranslationResult {
  overridesByKey: Record<string, StudentOverride>;
  warnings: string[];
}

function buildOptionTextById(question: QuizQuestion): Map<string, string> {
  const byId = new Map<string, string>();
  if (question.type !== 'MC') return byId;
  byId.set(`${question.id}-correct`, question.correctAnswer);
  question.incorrectAnswers.forEach((text, i) => {
    byId.set(`${question.id}-incorrect-${i}`, text);
  });
  return byId;
}

export function translateHiddenOptionIdsToText(
  questions: QuizQuestion[],
  overridesByKey: Record<string, StudentOverride>
): HiddenOptionTranslationResult {
  const questionById = new Map(questions.map((q) => [q.id, q] as const));
  const warnings: string[] = [];
  const next: Record<string, StudentOverride> = {};

  for (const [key, override] of Object.entries(overridesByKey)) {
    const source = override.hiddenOptionIdsByQuestion;
    if (!source) {
      next[key] = override;
      continue;
    }
    const translated: Record<string, string[]> = {};
    for (const [questionId, ids] of Object.entries(source)) {
      const question = questionById.get(questionId);
      if (!question) continue;
      const optionTextById = buildOptionTextById(question);
      const texts: string[] = [];
      for (const id of ids) {
        const text = optionTextById.get(id);
        if (text === undefined) continue;
        if (text === question.correctAnswer) {
          warnings.push(
            `"${question.text || questionId}": an answer choice matching the correct answer can't be hidden.`
          );
          continue;
        }
        if (!texts.includes(text)) texts.push(text);
      }
      if (texts.length > 0) translated[questionId] = texts;
    }
    const { hiddenOptionIdsByQuestion: _dropped, ...rest } = override;
    next[key] =
      Object.keys(translated).length > 0
        ? { ...rest, hiddenOptionIdsByQuestion: translated }
        : rest;
  }

  return { overridesByKey: next, warnings: Array.from(new Set(warnings)) };
}
