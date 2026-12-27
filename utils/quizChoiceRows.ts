import type { QuizQuestion } from '@/types';

export interface ChoiceRow {
  text: string;
  correct: boolean;
}

export const MAX_SINGLE_OPTIONS = 5;
export const MAX_MULTI_PER_LIST = 6;

type ChoiceFields = Pick<
  QuizQuestion,
  'type' | 'correctAnswer' | 'incorrectAnswers' | 'optionOrder'
>;

const stripPipes = (s: string) => s.replace(/\|/g, '');

export const singleChoiceOptions = (
  q: Pick<QuizQuestion, 'correctAnswer' | 'incorrectAnswers' | 'needsKey'>
): string[] => [
  ...(q.needsKey || q.correctAnswer?.trim() ? [q.correctAnswer] : []),
  ...(q.incorrectAnswers ?? []).filter(Boolean),
];

function storedRows(q: ChoiceFields): ChoiceRow[] {
  const right =
    q.type === 'MA'
      ? (q.correctAnswer ?? '').split('|')
      : [q.correctAnswer ?? ''];
  return [
    ...right
      .filter((s) => s.trim().length > 0)
      .map((text) => ({ text, correct: true })),
    ...(q.incorrectAnswers ?? []).map((text) => ({ text, correct: false })),
  ];
}

const isPermutation = (order: readonly number[], n: number) =>
  order.length === n &&
  new Set(order).size === n &&
  order.every((i) => Number.isInteger(i) && i >= 0 && i < n);

export const hasArrangedOrder = (q: ChoiceFields): boolean =>
  !!q.optionOrder && isPermutation(q.optionOrder, storedRows(q).length);

export function rowsFromQuestion(q: ChoiceFields): ChoiceRow[] {
  const rows = storedRows(q);
  const order = q.optionOrder;
  return order && isPermutation(order, rows.length)
    ? order.map((i) => rows[i])
    : rows;
}

export const keepsOptionOrder = (
  q: Partial<Pick<QuizQuestion, 'type' | 'keepOptionOrder'>>
): boolean =>
  q.keepOptionOrder === true && (q.type === 'MC' || q.type === 'MA');

export function permutationLike(
  options: readonly string[],
  authored: readonly string[]
): number[] {
  const used = new Set<number>();
  const out: number[] = [];
  for (const text of authored) {
    const i = options.findIndex((o, j) => !used.has(j) && o === text);
    if (i < 0) continue;
    used.add(i);
    out.push(i);
  }
  options.forEach((_, i) => {
    if (!used.has(i)) out.push(i);
  });
  return out;
}

export function withoutIncorrect(
  q: ChoiceFields,
  drop: (text: string, index: number) => boolean
): Pick<QuizQuestion, 'incorrectAnswers' | 'optionOrder'> {
  const rows = storedRows(q);
  const right = rows.filter((r) => r.correct).length;
  const wrong = q.incorrectAnswers ?? [];
  const kept = wrong.flatMap((text, j) => (drop(text, j) ? [] : [j]));
  const order =
    q.optionOrder && isPermutation(q.optionOrder, rows.length)
      ? q.optionOrder
      : rows.map((_, i) => i);
  const next = order.flatMap((i) => {
    if (i < right) return [i];
    const rank = kept.indexOf(i - right);
    return rank < 0 ? [] : [right + rank];
  });
  return {
    incorrectAnswers: kept.map((j) => wrong[j]),
    optionOrder: next.every((v, i) => v === i) ? undefined : next,
  };
}

export const inEditorOrder = (
  q: ChoiceFields,
  options: readonly string[]
): string[] =>
  permutationLike(
    options,
    rowsFromQuestion(q).map((r) => r.text)
  ).map((i) => options[i]);

export function questionFromRows(
  rows: readonly ChoiceRow[],
  multi: boolean
): Pick<
  QuizQuestion,
  'type' | 'correctAnswer' | 'incorrectAnswers' | 'optionOrder'
> {
  const clean = (r: ChoiceRow) => (multi ? stripPipes(r.text) : r.text);
  const marked = rows.filter((r) => r.correct);
  const unmarked = rows.filter((r) => !r.correct);
  const correctAnswer = multi
    ? marked.map(clean).join('|')
    : marked[0]
      ? clean(marked[0])
      : '';
  const incorrectAnswers = unmarked.map(clean);

  const kept = rows.filter((r) => !r.correct || clean(r).trim().length > 0);
  const right = kept.filter((r) => r.correct);
  const wrong = kept.filter((r) => !r.correct);
  const order = kept.map((r) =>
    r.correct ? right.indexOf(r) : right.length + wrong.indexOf(r)
  );
  const identity = order.every((v, i) => v === i);
  return {
    type: multi ? 'MA' : 'MC',
    correctAnswer,
    incorrectAnswers,
    optionOrder: identity ? undefined : order,
  };
}

export function canAddRow(rows: readonly ChoiceRow[], multi: boolean): boolean {
  if (!multi) return rows.length < MAX_SINGLE_OPTIONS;
  return rows.filter((r) => !r.correct).length < MAX_MULTI_PER_LIST;
}
