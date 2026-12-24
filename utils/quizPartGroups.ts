import type { QuizQuestion, QuizQuestionType } from '@/types';

const GATE_TYPES: ReadonlySet<string> = new Set<QuizQuestionType>([
  'MC',
  'MA',
  'Matching',
  'Ordering',
  'Categorize',
]);

const PART_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const MAX_PARTS = 4;

interface PartQuestion {
  id: string;
  partGroup?: string;
}

interface GatedQuestion extends PartQuestion {
  type: string;
  needsPartA?: boolean;
}

export function canGateLaterParts(question: { type: string }): boolean {
  return GATE_TYPES.has(question.type);
}

export function canNeedPartA(question: { type: string }): boolean {
  return GATE_TYPES.has(question.type) || question.type === 'FIB';
}

export function partMembers<Q extends PartQuestion>(
  questions: readonly Q[],
  group: string | undefined
): Q[] {
  return group ? questions.filter((q) => q.partGroup === group) : [];
}

export function partLetters(
  questions: readonly PartQuestion[]
): Map<string, string> {
  const byGroup = new Map<string, string[]>();
  for (const q of questions) {
    if (!q.partGroup) continue;
    const ids = byGroup.get(q.partGroup) ?? [];
    if (!ids.includes(q.id)) ids.push(q.id);
    byGroup.set(q.partGroup, ids);
  }
  const letters = new Map<string, string>();
  for (const ids of byGroup.values()) {
    if (ids.length < 2) continue;
    ids.forEach((id, i) => letters.set(id, PART_LETTERS[i] ?? String(i + 1)));
  }
  return letters;
}

export function gatePartFor<Q extends GatedQuestion>(
  question: GatedQuestion,
  questions: readonly Q[] | undefined
): Q | undefined {
  if (question.needsPartA !== true || !question.partGroup) return undefined;
  if (!canNeedPartA(question)) return undefined;
  const first = questions?.find((q) => q.partGroup === question.partGroup);
  return first && first.id !== question.id && canGateLaterParts(first)
    ? first
    : undefined;
}

export function groupPartUnits<Q extends PartQuestion>(
  questions: readonly Q[]
): Q[][] {
  const units: Q[][] = [];
  const byGroup = new Map<string, Q[]>();
  for (const q of questions) {
    const unit = q.partGroup ? byGroup.get(q.partGroup) : undefined;
    if (unit) {
      unit.push(q);
      continue;
    }
    const next = [q];
    units.push(next);
    if (q.partGroup) byGroup.set(q.partGroup, next);
  }
  return units;
}

export function positionMatches(
  correct: readonly string[],
  given: readonly string[],
  normalize: (s: string) => string
): number {
  return correct.filter(
    (item, i) => i < given.length && normalize(item) === normalize(given[i])
  ).length;
}

export const partGateNote = (partLabel = 'Part B'): string =>
  `Part A must be correct in order to earn credit for ${partLabel}.`;

export function gatedPartLetter(
  question: GatedQuestion,
  questions: readonly GatedQuestion[]
): string | undefined {
  return gatePartFor(question, questions)
    ? partLetters(questions).get(question.id)
    : undefined;
}

export function questionPartLabels(
  questions: readonly PartQuestion[]
): Map<string, string> {
  return new Map(
    [...partLetters(questions)].map(([id, letter]) => [id, `Part ${letter}`])
  );
}

export function questionRef(number: number, partLabel?: string): string {
  return partLabel ? `Q${number} ${partLabel}` : `Q${number}`;
}

export function partGateShown(
  question: GatedQuestion,
  questions: readonly GatedQuestion[],
  verdictOf: (id: string) => boolean | undefined
): boolean {
  const gate = gatePartFor(question, questions);
  return (
    !!gate && verdictOf(question.id) === false && verdictOf(gate.id) === false
  );
}

export function withoutPartFields<Q extends Partial<QuizQuestion>>(
  question: Q
): Omit<Q, 'partGroup' | 'needsPartA'> {
  const { partGroup: _group, needsPartA: _gate, ...rest } = question;
  return rest;
}
