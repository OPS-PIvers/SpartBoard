import type { LocalizedQuestionStrings, QuizPublicQuestion } from '@/types';

export type ReindexableField =
  'choices' | 'matchingRight' | 'orderingItems' | 'categoryCards';

const IMAGE_FIELD = {
  choices: 'choiceImages',
  matchingRight: 'matchingRightImages',
  orderingItems: 'orderingImages',
  categoryCards: 'categoryCardImages',
} as const satisfies Record<ReindexableField, keyof QuizPublicQuestion>;

export function reindexChoiceArray(
  q: QuizPublicQuestion,
  field: ReindexableField,
  indices: number[]
): QuizPublicQuestion {
  const source = q[field];
  if (!source) return q;
  const next: QuizPublicQuestion = {
    ...q,
    [field]: indices.map((i) => source[i]),
  };
  const imageField = IMAGE_FIELD[field];
  const images = q[imageField];
  if (images) {
    if (images.length === source.length)
      next[imageField] = indices.map((i) => images[i]);
    else delete next[imageField];
  }
  if (!q.localized) return next;
  const localized: Record<string, LocalizedQuestionStrings> = {};
  for (const [locale, strings] of Object.entries(q.localized)) {
    const labels = strings[field];
    localized[locale] =
      labels && labels.length === source.length
        ? { ...strings, [field]: indices.map((i) => labels[i]) }
        : strings;
  }
  next.localized = localized;
  return next;
}

export const hasDuplicateLabels = (values: string[]): boolean =>
  new Set(values).size !== values.length;

function matchOrderIndices(
  source: string[] | undefined,
  target: string[] | undefined
): number[] | null {
  if (!source || !target || source.length !== target.length) return null;
  if (hasDuplicateLabels(source)) return null;
  const used = new Array<boolean>(source.length).fill(false);
  const indices: number[] = [];
  for (const value of target) {
    const i = source.findIndex((s, idx) => !used[idx] && s === value);
    if (i < 0) return null;
    used[i] = true;
    indices.push(i);
  }
  return indices;
}

export function alignToPreviousOrder(
  fresh: QuizPublicQuestion,
  previous: QuizPublicQuestion | undefined
): QuizPublicQuestion {
  if (!previous) return fresh;
  const fields: ReindexableField[] = [
    'choices',
    'matchingRight',
    'orderingItems',
    'categoryCards',
  ];
  let out = fresh;
  for (const field of fields) {
    const indices = matchOrderIndices(out[field], previous[field]);
    if (indices) out = reindexChoiceArray(out, field, indices);
  }
  return out;
}
