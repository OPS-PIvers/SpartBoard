import type { QuizQuestion, QuizResponse, QuizTranslation } from '@/types';
import { fibTranslationIssue } from './quizFibTranslation';
import type { FibExtras } from '@/functions/src/shared/quizFibMatch';

export type LocalizedFibAnswers = Record<string, Record<string, string[]>>;

export const ANY_LOCALE = '*';

const cleanList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((a): a is string => typeof a === 'string' && a.trim() !== '')
    : [];

export function collectLocalizedFibAnswers(
  questions: QuizQuestion[],
  byLocale: Record<string, QuizTranslation>,
  freshQuestionIdsByLocale: Record<string, ReadonlySet<string>> | undefined
): LocalizedFibAnswers {
  const out: LocalizedFibAnswers = {};
  for (const q of questions) {
    if (q.type !== 'FIB') continue;
    for (const [locale, translation] of Object.entries(byLocale ?? {})) {
      const entry = translation.questions?.[q.id];
      const answer = entry?.answer;
      if (!answer || !answer.trim()) continue;
      if (fibTranslationIssue(q, entry)) continue;
      if (!translation.reviewedQuestionIds?.includes(q.id)) continue;
      if (!freshQuestionIdsByLocale?.[locale]?.has(q.id)) continue;
      out[q.id] = { ...(out[q.id] ?? {}), [locale]: [answer] };
    }
  }
  return out;
}

export function fibAcceptedAnswers(
  map: LocalizedFibAnswers | null | undefined,
  questionId: string,
  servedLocale: string | undefined,
  lenientLocales?: readonly string[] | null
): FibExtras {
  const byLocale = map?.[questionId];
  const accepted = cleanList(byLocale?.[ANY_LOCALE]);
  const translated =
    servedLocale && servedLocale !== ANY_LOCALE
      ? cleanList(byLocale?.[servedLocale])
      : [];
  return servedLocale &&
    translated.length > 0 &&
    lenientLocales?.includes(servedLocale)
    ? { answers: translated, exact: accepted, lenientLocale: servedLocale }
    : [...translated, ...accepted];
}

export function lenientLocalesFor(
  answers: LocalizedFibAnswers,
  quizLanguage: string | undefined
): string[] {
  const own = (quizLanguage?.trim() ? quizLanguage : 'en')
    .toLowerCase()
    .split('-')[0];
  const locales = new Set<string>();
  for (const byLocale of Object.values(answers))
    for (const locale of Object.keys(byLocale))
      if (locale !== ANY_LOCALE && locale.toLowerCase().split('-')[0] !== own)
        locales.add(locale);
  return [...locales].sort();
}

export function keepTeacherAccepted(
  next: LocalizedFibAnswers,
  previous: LocalizedFibAnswers | null | undefined,
  questionIds: ReadonlySet<string>
): LocalizedFibAnswers {
  const out: LocalizedFibAnswers = { ...next };
  for (const [qid, byLocale] of Object.entries(previous ?? {})) {
    const accepted = cleanList(byLocale?.[ANY_LOCALE]);
    if (accepted.length === 0 || !questionIds.has(qid)) continue;
    out[qid] = { ...(out[qid] ?? {}), [ANY_LOCALE]: accepted };
  }
  return out;
}

export interface ServedLocaleSource {
  overridesByStudentUid?: Record<
    string,
    {
      language?: string;
      modifiedQuestions?: boolean;
      modificationLevel?: 1 | 2;
      questionIds?: string[];
    }
  > | null;
  overridesBySourcedId?: Record<
    string,
    {
      language?: string;
      modifiedQuestions?: boolean;
      modificationLevel?: 1 | 2;
    }
  > | null;
  servedLanguageByStudentUid?: Record<string, string> | null;
  sessionMode?: string;
}

export function servedLocaleForResponse(
  response: Pick<QuizResponse, 'studentUid'> & { sourcedId?: string },
  source: ServedLocaleSource | null | undefined
): string | undefined {
  if (!source) return undefined;
  const byUid = response.studentUid
    ? source.overridesByStudentUid?.[response.studentUid]?.language
    : undefined;
  if (byUid) return byUid;
  const remembered = response.studentUid
    ? source.servedLanguageByStudentUid?.[response.studentUid]
    : undefined;
  if (remembered) return remembered;
  return response.sourcedId
    ? source.overridesBySourcedId?.[response.sourcedId]?.language
    : undefined;
}

export interface FibGradingContext extends ServedLocaleSource {
  answers?: LocalizedFibAnswers | null;
  lenientLocales?: readonly string[] | null;
  extraPickScoring?: boolean;
  questions: readonly QuizQuestion[] | undefined;
}

export function fibGradingFromAssignment(
  assignment:
    | (ServedLocaleSource & {
        localizedFibAnswers?: LocalizedFibAnswers | null;
        lenientFibLocales?: readonly string[] | null;
        extraPickScoring?: boolean;
      })
    | null
    | undefined,
  questions?: readonly QuizQuestion[]
): FibGradingContext {
  return {
    answers: assignment?.localizedFibAnswers ?? null,
    lenientLocales: assignment?.lenientFibLocales ?? null,
    overridesByStudentUid: assignment?.overridesByStudentUid ?? null,
    overridesBySourcedId: assignment?.overridesBySourcedId ?? null,
    servedLanguageByStudentUid: assignment?.servedLanguageByStudentUid ?? null,
    sessionMode: assignment?.sessionMode,
    extraPickScoring: assignment?.extraPickScoring === true,
    questions,
  };
}

export function fibAnswersForResponse(
  ctx: FibGradingContext | null | undefined,
  response: Pick<QuizResponse, 'studentUid'> & { sourcedId?: string },
  questionId: string
): FibExtras {
  if (!ctx?.answers) return [];
  return fibAcceptedAnswers(
    ctx.answers,
    questionId,
    servedLocaleForResponse(response, ctx),
    ctx.lenientLocales
  );
}
