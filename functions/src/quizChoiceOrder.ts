// Mirrors keepsOptionOrder, rowsFromQuestion and inEditorOrder in utils/quizChoiceRows.ts; tests/utils/quizChoiceOrderParity.test.ts keeps them in step.

export interface ChoiceOrderFields {
  type?: string;
  correctAnswer?: string;
  incorrectAnswers?: string[];
  optionOrder?: unknown;
  keepOptionOrder?: unknown;
}

/** True when an MC or choose-all question keeps its editor order even with shuffling on. */
export const keepsOptionOrder = (q: ChoiceOrderFields): boolean =>
  q.keepOptionOrder === true && (q.type === 'MC' || q.type === 'MA');

/** Option texts in the order the editor shows them. */
export function editorOrderTexts(q: ChoiceOrderFields): string[] {
  const right =
    q.type === 'MA'
      ? (q.correctAnswer ?? '').split('|')
      : [q.correctAnswer ?? ''];
  const rows = [
    ...right.filter((s) => s.trim().length > 0),
    ...(q.incorrectAnswers ?? []),
  ];
  const order = q.optionOrder;
  const valid =
    Array.isArray(order) &&
    order.length === rows.length &&
    new Set(order).size === rows.length &&
    order.every((i) => Number.isInteger(i) && i >= 0 && i < rows.length);
  return valid ? (order as number[]).map((i) => rows[i]) : rows;
}

/** `options` rearranged into the question's editor order; unmatched ones go last. */
export function inEditorOrder<T extends string>(
  q: ChoiceOrderFields,
  options: readonly T[]
): T[] {
  const used = new Set<number>();
  const out: T[] = [];
  for (const text of editorOrderTexts(q)) {
    const i = options.findIndex((o, j) => !used.has(j) && o === text);
    if (i < 0) continue;
    used.add(i);
    out.push(options[i]);
  }
  options.forEach((o, i) => {
    if (!used.has(i)) out.push(o);
  });
  return out;
}
