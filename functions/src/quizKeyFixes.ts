import { categoriesOf, parseCategorizeAnswer } from './shared/quizCategorize';
import { FIB_BLANK_SEP } from './plcAssessmentMath';
import {
  asRecord,
  asString,
  isFiniteNumber,
  isRecord,
  nonEmptyStringsIn,
  stringsIn,
} from './utils/guards';

type Doc = Record<string, unknown>;

export interface BankKeySource {
  questions: Doc[];
  targets?: unknown;
}

export const ANSWER_KEY_FIELDS = [
  'correctAnswer',
  'incorrectAnswers',
  'alternateAnswers',
  'blankAlternates',
  'allowPartialCredit',
  'orderingCredit',
  'teacherScored',
  'orderingImages',
  'answerImages',
  'matchingTermImages',
  'imageOnlyAnswers',
] as const;

export const recordsIn = (value: unknown): Doc[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

export const randomSlots = (quiz: Doc): Doc[] =>
  recordsIn(quiz.bankSlots).filter((s) => s.mode === 'random');

export const slotBankKey = (slot: Doc): string =>
  asString(slot.syncGroupId) || asString(slot.bankId);

const norm = (s: unknown): string =>
  asString(s).trim().toLowerCase().replace(/\s+/g, ' ');

const sortedNorm = (items: readonly string[]): string =>
  JSON.stringify(items.map(norm).sort());

function presentedChoices(q: Doc): string | null {
  const answer = asString(q.correctAnswer);
  const wrong = stringsIn(q.incorrectAnswers);
  switch (q.type) {
    case 'MC':
      return sortedNorm([answer, ...wrong]);
    case 'MA':
      return sortedNorm([
        ...answer.split('|').filter((s) => s.trim().length > 0),
        ...wrong,
      ]);
    case 'Ordering':
      return sortedNorm(answer.split('|'));
    case 'Matching': {
      const pairs = answer.split('|').map((p) => {
        const sep = p.indexOf(':');
        return sep < 0 ? [p, ''] : [p.slice(0, sep), p.slice(sep + 1)];
      });
      return JSON.stringify([
        sortedNorm(pairs.map(([left]) => left)),
        sortedNorm([
          ...pairs.map(([, right]) => right),
          ...stringsIn(q.matchingDistractors),
        ]),
      ]);
    }
    case 'Categorize':
      return JSON.stringify([
        categoriesOf(q).map(norm),
        sortedNorm(parseCategorizeAnswer(answer).map((p) => p.card)),
      ]);
    case 'FIB':
      return String(answer.split(FIB_BLANK_SEP).length);
    default:
      return null;
  }
}

const targetIds = (value: unknown): string[] =>
  recordsIn(value).map((t) => asString(t.id));

function eligibleQuestions(bank: BankKeySource, slot: Doc): Doc[] {
  const pool = nonEmptyStringsIn(slot.questionIds);
  const wanted = new Set(stringsIn(slot.targetFilter));
  const levels = new Set(
    Array.isArray(slot.dokFilter) ? slot.dokFilter.filter(isFiniteNumber) : []
  );
  const fromBank = targetIds(bank.targets);
  return bank.questions.filter(
    (q) =>
      (pool.length === 0 || pool.includes(asString(q.id))) &&
      (levels.size === 0 || (isFiniteNumber(q.dok) && levels.has(q.dok))) &&
      (wanted.size === 0 ||
        [...targetIds(q.targets), ...fromBank].some((id) => wanted.has(id)))
  );
}

interface OrderEntry {
  fixed?: Doc;
  slot?: Doc;
}

function orderedEntries(library: Doc): OrderEntry[] {
  const questions = new Map(
    recordsIn(library.questions).map((q) => [q.id, q] as const)
  );
  const slots = new Map(randomSlots(library).map((s) => [s.id, s] as const));
  const listed = recordsIn(library.order).flatMap((entry): OrderEntry[] => {
    const fixed =
      entry.kind === 'question' ? questions.get(entry.id) : undefined;
    const slot = entry.kind === 'slot' ? slots.get(entry.id) : undefined;
    return fixed ? [{ fixed }] : slot ? [{ slot }] : [];
  });
  return [
    ...listed,
    ...[...questions.values()].map((fixed) => ({ fixed })),
    ...[...slots.values()].map((slot) => ({ slot })),
  ];
}

function withFields(base: Doc, from: Doc, fields: readonly string[]): Doc {
  const out = { ...base };
  for (const field of fields) {
    if (from[field] === undefined) delete out[field];
    else out[field] = from[field];
  }
  return out;
}

export function withCurrentKeys(
  frozen: readonly unknown[],
  library: Doc,
  banks: ReadonlyMap<string, BankKeySource>,
  sameTextOnly: boolean
): unknown[] {
  const current = new Map<unknown, Doc>();
  const fixedIds = new Set<unknown>();
  for (const { fixed, slot } of orderedEntries(library)) {
    if (fixed) {
      if (current.has(fixed.id)) continue;
      current.set(fixed.id, fixed);
      fixedIds.add(fixed.id);
      continue;
    }
    const bank = slot && banks.get(slotBankKey(slot));
    if (!bank) continue;
    for (const q of eligibleQuestions(bank, slot))
      if (!current.has(q.id)) current.set(q.id, q);
  }
  return frozen.map((raw) => {
    const q = asRecord(raw);
    const now = current.get(q.id);
    if (!now || now.type !== q.type) return raw;
    if (sameTextOnly && norm(now.text) !== norm(q.text)) return raw;
    const withPoints = fixedIds.has(q.id) ? withFields(q, now, ['points']) : q;
    const shape = presentedChoices(q);
    return shape === null || shape !== presentedChoices(now)
      ? withPoints
      : withFields(withPoints, now, ANSWER_KEY_FIELDS);
  });
}
