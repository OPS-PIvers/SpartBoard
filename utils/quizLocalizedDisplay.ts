import type { LocalizedQuestionStrings, QuizPublicQuestion } from '@/types';

export type ArrayField =
  | 'choices'
  | 'matchingLeft'
  | 'matchingRight'
  | 'orderingItems'
  | 'categories'
  | 'categoryCards';

const ARRAY_FIELDS: ArrayField[] = [
  'choices',
  'matchingLeft',
  'matchingRight',
  'orderingItems',
  'categories',
  'categoryCards',
];

export function applyLocalizedStrings(
  q: QuizPublicQuestion,
  strings: LocalizedQuestionStrings | null
): QuizPublicQuestion {
  if (!strings) return q;
  const next: QuizPublicQuestion = { ...q };
  if (strings.text) next.text = strings.text;
  for (const field of ARRAY_FIELDS) {
    const english = q[field];
    const localized = strings[field];
    if (english && localized && english.length === localized.length) {
      next[field] = localized;
    }
  }
  if (strings.placeholder) next.placeholder = strings.placeholder;
  if (strings.rubricSnapshot && q.rubricSnapshot)
    next.rubricSnapshot = strings.rubricSnapshot;
  return next;
}

export function localizedQuizTitle(
  session: { quizTitle: string; quizTitleLocalized?: Record<string, string> },
  locale: string | undefined
): string {
  if (!locale) return session.quizTitle;
  return session.quizTitleLocalized?.[locale] ?? session.quizTitle;
}
