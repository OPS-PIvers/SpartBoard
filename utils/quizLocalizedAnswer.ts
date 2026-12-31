import {
  joinCategorizeAnswer,
  parseCategorizeAnswer,
} from '@/functions/src/shared/quizCategorize';
import type { LocalizedQuestionStrings, QuizPublicQuestion } from '@/types';

type Direction = 'toDisplay' | 'toCanonical';

let missReported = false;
let ambiguityReported = false;

function mapValue(
  value: string,
  english: string[] | undefined,
  labels: string[] | undefined
): string {
  if (!english || !labels || english.length !== labels.length) return value;
  const i = english.indexOf(value);
  if (i >= 0) {
    if (english.lastIndexOf(value) !== i && !ambiguityReported) {
      ambiguityReported = true;
      console.error(
        '[quizLocalizedAnswer] ambiguous answer value; using first match'
      );
    }
    return labels[i];
  }
  if (labels.indexOf(value) >= 0) return value;
  if (!missReported) {
    missReported = true;
    console.error('[quizLocalizedAnswer] no index match for an answer value');
  }
  return value;
}

function convert(
  q: QuizPublicQuestion,
  locale: string | undefined,
  value: string,
  direction: Direction
): string {
  if (!locale || !value) return value;
  const loc: LocalizedQuestionStrings | undefined = q.localized?.[locale];
  if (!loc) return value;
  const pick = (
    english: string[] | undefined,
    labels: string[] | undefined
  ): [string[] | undefined, string[] | undefined] =>
    direction === 'toDisplay' ? [english, labels] : [labels, english];

  if (q.type === 'MC') {
    const [from, to] = pick(q.choices, loc.choices);
    return mapValue(value, from, to);
  }
  if (q.type === 'MA') {
    const [from, to] = pick(q.choices, loc.choices);
    return value
      .split('|')
      .map((item) => mapValue(item, from, to))
      .join('|');
  }
  if (q.type === 'Ordering') {
    const [from, to] = pick(q.orderingItems, loc.orderingItems);
    return value
      .split('|')
      .map((item) => mapValue(item, from, to))
      .join('|');
  }
  if (q.type === 'Categorize') {
    const [cardFrom, cardTo] = pick(q.categoryCards, loc.categoryCards);
    const [catFrom, catTo] = pick(q.categories, loc.categories);
    return joinCategorizeAnswer(
      parseCategorizeAnswer(value).map(({ card, category }) => ({
        card: mapValue(card, cardFrom, cardTo),
        category: category ? mapValue(category, catFrom, catTo) : '',
      }))
    );
  }
  if (q.type === 'Matching') {
    const [leftFrom, leftTo] = pick(q.matchingLeft, loc.matchingLeft);
    const [rightFrom, rightTo] = pick(q.matchingRight, loc.matchingRight);
    return value
      .split('|')
      .map((pair) => {
        const sep = pair.indexOf(':');
        if (sep < 0) return mapValue(pair, leftFrom, leftTo);
        const term = mapValue(pair.slice(0, sep), leftFrom, leftTo);
        const def = pair.slice(sep + 1);
        return `${term}:${def ? mapValue(def, rightFrom, rightTo) : ''}`;
      })
      .join('|');
  }
  return value;
}

export function toDisplayAnswer(
  q: QuizPublicQuestion,
  locale: string | undefined,
  canonical: string
): string {
  return convert(q, locale, canonical, 'toDisplay');
}

export function toCanonicalAnswer(
  q: QuizPublicQuestion,
  locale: string | undefined,
  display: string
): string {
  return convert(q, locale, display, 'toCanonical');
}
