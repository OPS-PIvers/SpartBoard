import type {
  QuestionTranslation,
  QuizQuestion,
  QuizTranslationIndexEntry,
  SubShareQuizTranslation,
} from '@/types';
import { fibTranslationIssue } from './quizFibTranslation';
import {
  loadTranslationsForPublish,
  type TranslationLoader,
} from './quizTranslationPublish';

const byteLength = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value)).length;

function sharedEntry(
  entry: QuestionTranslation
): Omit<QuestionTranslation, 'rubricSnapshot'> {
  const { rubricSnapshot: _rubricSnapshot, ...strings } = entry;
  return strings;
}

export async function subShareQuizTranslations(
  loader: TranslationLoader | null,
  index: Record<string, QuizTranslationIndexEntry> | undefined,
  questions: QuizQuestion[],
  budgetBytes: number
): Promise<Record<string, SubShareQuizTranslation>> {
  const locales = Object.keys(index ?? {}).sort();
  if (!loader || locales.length === 0 || budgetBytes <= 0) return {};
  const loaded = await loadTranslationsForPublish(
    loader,
    index,
    locales,
    questions
  );
  const out: Record<string, SubShareQuizTranslation> = {};
  let used = 0;
  for (const locale of Object.keys(loaded.byLocale).sort()) {
    const translation = loaded.byLocale[locale];
    const fresh = loaded.freshQuestionIdsByLocale[locale];
    const picked: SubShareQuizTranslation['questions'] = {};
    for (const q of questions) {
      const entry = translation.questions?.[q.id];
      if (!entry || !fresh?.has(q.id)) continue;
      if (!translation.reviewedQuestionIds?.includes(q.id)) continue;
      if (fibTranslationIssue(q, entry)) continue;
      picked[q.id] = sharedEntry(entry);
    }
    if (Object.keys(picked).length === 0) continue;
    const title = loaded.titleByLocale[locale];
    const shared: SubShareQuizTranslation = {
      ...(title ? { title } : {}),
      questions: picked,
    };
    const size = byteLength(shared);
    if (used + size > budgetBytes) {
      console.error(
        `[subShareQuizTranslations] ${locale} does not fit in the share; serving English`
      );
      continue;
    }
    used += size;
    out[locale] = shared;
  }
  return out;
}
