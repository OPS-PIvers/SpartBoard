import type { QuizOrderEntry, QuizQuestion } from '@/types';
import { MAX_PARTS, partMembers } from '@/utils/quizPartGroups';

export type QuestionsAction =
  | QuizQuestion[]
  | ((prev: QuizQuestion[]) => QuizQuestion[])
  | { reset: QuizQuestion[] };

const firstMembers = (questions: readonly QuizQuestion[]) => {
  const first = new Map<string, string>();
  for (const q of questions)
    if (q.partGroup && !first.has(q.partGroup)) first.set(q.partGroup, q.id);
  return first;
};

export function clearMovedGates(
  prev: readonly QuizQuestion[],
  next: QuizQuestion[]
): QuizQuestion[] {
  const before = firstMembers(prev);
  const moved = new Set(
    [...firstMembers(next)]
      .filter(([group, id]) => before.has(group) && before.get(group) !== id)
      .map(([group]) => group)
  );
  const stale = (q: QuizQuestion) =>
    q.needsPartA !== undefined && !!q.partGroup && moved.has(q.partGroup);
  if (!next.some(stale)) return next;
  return next.map((q) => {
    if (!stale(q)) return q;
    const { needsPartA: _gate, ...rest } = q;
    return rest;
  });
}

export function questionsReducer(
  prev: QuizQuestion[],
  action: QuestionsAction
): QuizQuestion[] {
  if (typeof action === 'function') return clearMovedGates(prev, action(prev));
  return Array.isArray(action) ? clearMovedGates(prev, action) : action.reset;
}

export interface PartEdit {
  questions: QuizQuestion[];
  order: QuizOrderEntry[];
}

export function withoutPartFields<Q extends Partial<QuizQuestion>>(
  question: Q
): Omit<Q, 'partGroup' | 'needsPartA'> {
  const { partGroup: _group, needsPartA: _gate, ...rest } = question;
  return rest;
}

export function dropLonePartGroups(questions: QuizQuestion[]): QuizQuestion[] {
  const sizes = new Map<string, number>();
  for (const q of questions)
    if (q.partGroup) sizes.set(q.partGroup, (sizes.get(q.partGroup) ?? 0) + 1);
  const isStray = (q: QuizQuestion) =>
    q.partGroup ? sizes.get(q.partGroup) === 1 : q.needsPartA !== undefined;
  return questions.some(isStray)
    ? questions.map((q) => (isStray(q) ? withoutPartFields(q) : q))
    : questions;
}

export function questionsInOrder(
  questions: QuizQuestion[],
  order: readonly QuizOrderEntry[]
): QuizQuestion[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const sorted = order.flatMap((e) => {
    const q = e.kind === 'question' ? byId.get(e.id) : undefined;
    return q ? [q] : [];
  });
  return sorted.length === questions.length ? sorted : questions;
}

function lastPartIndex(
  order: readonly QuizOrderEntry[],
  questions: readonly QuizQuestion[],
  id: string
): number {
  const group = questions.find((q) => q.id === id)?.partGroup;
  const ids = new Set(partMembers(questions, group).map((q) => q.id));
  ids.add(id);
  return order.reduce((last, e, i) => (ids.has(e.id) ? i : last), -1);
}

export function insertAfterParts(
  { questions, order }: PartEdit,
  id: string,
  added: QuizQuestion
): PartEdit {
  const at = lastPartIndex(order, questions, id);
  const entry: QuizOrderEntry = { kind: 'question', id: added.id };
  const nextOrder =
    at < 0
      ? [...order, entry]
      : [...order.slice(0, at + 1), entry, ...order.slice(at + 1)];
  return {
    order: nextOrder,
    questions: questionsInOrder([...questions, added], nextOrder),
  };
}

export function canAddPart(
  questions: readonly QuizQuestion[],
  id: string
): boolean {
  const source = questions.find((q) => q.id === id);
  return (
    !!source && partMembers(questions, source.partGroup).length < MAX_PARTS
  );
}

export function addPartAfter(
  edit: PartEdit,
  id: string,
  blank: QuizQuestion,
  newGroupId: string
): PartEdit | null {
  const source = edit.questions.find((q) => q.id === id);
  if (!source || !canAddPart(edit.questions, id)) return null;
  const partGroup = source.partGroup ?? newGroupId;
  const part: QuizQuestion = {
    ...blank,
    partGroup,
    ...(source.stimulusIds?.length
      ? { stimulusIds: [...source.stimulusIds] }
      : {}),
  };
  return insertAfterParts(
    {
      order: edit.order,
      questions: source.partGroup
        ? edit.questions
        : edit.questions.map((q) => (q.id === id ? { ...q, partGroup } : q)),
    },
    id,
    part
  );
}

export function unlinkPart(edit: PartEdit, id: string): PartEdit {
  const source = edit.questions.find((q) => q.id === id);
  if (!source?.partGroup) return edit;
  const members = partMembers(edit.questions, source.partGroup);
  const last = lastPartIndex(edit.order, edit.questions, id);
  const entry = edit.order.find((e) => e.id === id);
  const order =
    members[0].id === id || !entry
      ? edit.order
      : [
          ...edit.order.slice(0, last + 1).filter((e) => e.id !== id),
          entry,
          ...edit.order.slice(last + 1),
        ];
  const questions = edit.questions.map((q) =>
    q.id === id ? withoutPartFields(q) : q
  );
  return {
    order,
    questions: questionsInOrder(dropLonePartGroups(questions), order),
  };
}

export function orderKeepingParts(
  prev: readonly QuizOrderEntry[],
  next: QuizOrderEntry[],
  movedId: string | undefined,
  questions: readonly QuizQuestion[]
): QuizOrderEntry[] {
  const groupOf = new Map(
    questions.flatMap((q) =>
      q.partGroup ? [[q.id, q.partGroup] as const] : []
    )
  );
  if (groupOf.size === 0) return next;
  const moved = next.find((e) => e.id === movedId);
  const group = moved ? groupOf.get(moved.id) : undefined;
  const isMember = (e: QuizOrderEntry) => groupOf.get(e.id) === group;
  if (group && moved) {
    const at = next.flatMap((e, i) => (isMember(e) ? [i] : []));
    if (at[at.length - 1] - at[0] === at.length - 1) return next;
  }
  const block = !moved ? [] : group ? prev.filter(isMember) : [moved];
  const blockIds = new Set(block.map((e) => e.id));
  const rest = next.filter((e) => !blockIds.has(e.id));
  const units: QuizOrderEntry[][] = [];
  const unitByGroup = new Map<string, QuizOrderEntry[]>();
  for (const e of rest) {
    const key = groupOf.get(e.id);
    const unit = key ? unitByGroup.get(key) : undefined;
    if (unit) unit.push(e);
    else {
      const fresh = [e];
      units.push(fresh);
      if (key) unitByGroup.set(key, fresh);
    }
  }
  if (!moved) return units.flat();
  const movedDown =
    next.findIndex((e) => e.id === moved.id) >
    prev.findIndex((e) => e.id === moved.id);
  const landing = next
    .slice(
      0,
      next.findIndex((e) => e.id === moved.id)
    )
    .filter((e) => !blockIds.has(e.id)).length;
  let seen = 0;
  let unitIndex = 0;
  while (unitIndex < units.length && seen < landing) {
    if (seen + units[unitIndex].length > landing && !movedDown) break;
    seen += units[unitIndex].length;
    unitIndex += 1;
  }
  return [
    ...units.slice(0, unitIndex),
    block,
    ...units.slice(unitIndex),
  ].flat();
}

export function sectionInsertIndex(
  order: readonly QuizOrderEntry[],
  questions: readonly QuizQuestion[],
  selectedId: string | null
): number {
  const group = questions.find((q) => q.id === selectedId)?.partGroup;
  const ids = new Set(partMembers(questions, group).map((q) => q.id));
  return order.findIndex((e) => e.id === selectedId || ids.has(e.id));
}
