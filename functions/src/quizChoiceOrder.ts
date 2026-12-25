export interface ChoiceOrderFields {
  type?: string;
  correctAnswer?: string;
  incorrectAnswers?: string[];
  optionOrder?: unknown;
  keepOptionOrder?: unknown;
}

export const keepsOptionOrder = (q: ChoiceOrderFields): boolean =>
  q.keepOptionOrder === true && (q.type === 'MC' || q.type === 'MA');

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

export function editorOrderPermutation(
  q: ChoiceOrderFields,
  options: readonly string[]
): number[] {
  const used = new Set<number>();
  const out: number[] = [];
  for (const text of editorOrderTexts(q)) {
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

export function inEditorOrder<T extends string>(
  q: ChoiceOrderFields,
  options: readonly T[]
): T[] {
  return editorOrderPermutation(q, options).map((i) => options[i]);
}
