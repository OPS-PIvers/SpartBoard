// The checks a staff member's printed paper copy passes before it joins the teacher's stacks (AB-484).
import { HttpsError } from 'firebase-functions/v2/https';
import { MAX_PAGE, MAX_SEAT } from '../paperBatchPlan';

type Doc = Record<string, unknown>;

/** The one student row the copy seats. */
export interface StaffBatchSeat {
  rosterId: string;
  studentId: string;
}

export interface StaffBatchContext {
  quizId: string;
  seat: StaffBatchSeat;
  /** The student-safe questions this student is served, cut to their subset. */
  questions: readonly Doc[];
  /** The student's own override, which the copy's printed group and subset must match. */
  override: Doc;
}

const PAPER_BATCH_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_PAPER_BATCH_BYTES = 400_000;
const MAX_STAFF_SPARES = 20;
const MAX_ROW_CHOICES = 10;
const MAX_CHOICE_COUNT = 5;
const MAX_ORDER_LENGTH = 200;

/** Every field a staff copy may carry; a key, a teammate stamp or a review never rides along. */
const STAFF_BATCH_FIELDS = new Set([
  'id',
  'quizId',
  'rosterIds',
  'questionCount',
  'choiceCount',
  'seats',
  'spareSeats',
  'choiceOrder',
  'pagesPerSheet',
  'columnsPerPage',
  'sheetLayout',
  'answersOnly',
  'editorLetters',
  'blankChoices',
  'layoutVersion',
  'scoreBubbles',
  'stimulusMm',
  'rubricPages',
  'pageMaps',
  'versions',
  'seatVersions',
  'printedGroup',
  'createdAt',
]);
const TRUE_FLAGS = [
  'answersOnly',
  'editorLetters',
  'blankChoices',
  'scoreBubbles',
  'rubricPages',
];

export const isDoc = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isStringList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string');
// Mirrors the print's own trimming of blank choices and word bank words.
const norm = (s: string): string => s.split('\u001F').join('').trim();

/** Every option list a served question carries, its translations and drop-down blanks included. */
function optionLists(value: unknown, out: string[][] = []): string[][] {
  if (Array.isArray(value)) {
    if (value.length > 0 && isStringList(value)) out.push(value);
    const blanks = value.flatMap((v) =>
      isDoc(v) && isStringList(v.choices) ? v.choices : []
    );
    if (blanks.length > 0) out.push(blanks);
    for (const v of value) optionLists(v, out);
  } else if (isDoc(value)) {
    for (const v of Object.values(value)) optionLists(v, out);
  }
  return out;
}

const countsOf = (list: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const s of list) counts.set(s, (counts.get(s) ?? 0) + 1);
  return counts;
};
const distinct = (list: readonly string[]): string =>
  JSON.stringify([...new Set(list.map((s) => s.toLowerCase()))].sort());

/** The option lists this student's paper can letter: hidden choices dropped, as the print drops them. */
function servedOptionLists(question: Doc, hidden: unknown): string[][] {
  const hiddenSet = new Set(isStringList(hidden) ? hidden : []);
  const choices = isStringList(question.choices) ? question.choices : [];
  const dropped = new Set(
    choices.flatMap((c, i) => (hiddenSet.has(c) ? [i] : []))
  );
  return optionLists(question).flatMap((list) => {
    // Translated choices line up with the English ones by position.
    const kept =
      dropped.size > 0 && list.length === choices.length
        ? list.filter((_, i) => !dropped.has(i))
        : list;
    const clean = kept.map(norm).filter((t) => t.length > 0);
    return clean.length > MAX_CHOICE_COUNT
      ? [clean, clean.slice(0, MAX_CHOICE_COUNT)]
      : [clean];
  });
}

/** True when the lettered options are the whole of one served option list, never repeated past what it has. */
function isServedOrder(order: unknown, lists: readonly string[][]): boolean {
  if (
    !isStringList(order) ||
    order.length === 0 ||
    order.length > MAX_ORDER_LENGTH
  )
    return false;
  // An older client lettered a blank option too; it carries no served text, so it is ignored.
  const texts = order.map(norm).filter((t) => t.length > 0);
  if (texts.length === 0) return false;
  const wanted = countsOf(texts);
  return lists.some((list) => {
    const have = countsOf(list);
    return (
      distinct(list) === distinct(texts) &&
      [...wanted].every(([t, n]) => (have.get(t) ?? 0) >= n)
    );
  });
}

/** Order-insensitive for map keys, order-sensitive for lists. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => sameValue(v, b[i]))
    );
  if (isDoc(a) || isDoc(b)) {
    if (!isDoc(a) || !isDoc(b)) return false;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((k) => k in b && sameValue(a[k], b[k]))
    );
  }
  return a === b;
}

/** Only this student's seat, on this quiz, as one named student copy whose rows all come from the served questions. */
export function checkStaffBatch(batch: Doc, ctx: StaffBatchContext): string {
  const bad = () =>
    new HttpsError('invalid-argument', 'This copy could not be saved.');
  const { quizId, seat, override } = ctx;
  if (JSON.stringify(batch).length > MAX_PAPER_BATCH_BYTES) throw bad();
  const served = new Map<string, Doc>();
  for (const q of ctx.questions)
    if (typeof q.id === 'string') served.set(q.id, q);
  const isServedId = (v: unknown): v is string =>
    typeof v === 'string' && served.has(v);

  if (Object.keys(batch).some((k) => !STAFF_BATCH_FIELDS.has(k))) throw bad();
  const id = batch.id;
  if (typeof id !== 'string' || !PAPER_BATCH_ID.test(id)) throw bad();
  if (!quizId || batch.quizId !== quizId) throw bad();
  if (
    !Array.isArray(batch.rosterIds) ||
    batch.rosterIds.length !== 1 ||
    batch.rosterIds[0] !== seat.rosterId
  )
    throw bad();
  const seatEntries = isDoc(batch.seats) ? Object.entries(batch.seats) : [];
  if (seatEntries.length !== 1) throw bad();
  const [seatKey, seatRow] = seatEntries[0];
  const seatNumber = Number(seatKey);
  if (
    !isInt(seatNumber, 1, MAX_SEAT) ||
    !isDoc(seatRow) ||
    Object.keys(seatRow).length !== 2 ||
    seatRow.rosterId !== seat.rosterId ||
    seatRow.studentId !== seat.studentId
  )
    throw bad();
  // Blank spare sheets stay allowed, as on the teacher's own student copy.
  if (
    !Array.isArray(batch.spareSeats) ||
    batch.spareSeats.length > MAX_STAFF_SPARES ||
    !batch.spareSeats.every((n) => isInt(n, 1, MAX_SEAT) && n !== seatNumber) ||
    new Set(batch.spareSeats).size !== batch.spareSeats.length
  )
    throw bad();

  for (const flag of TRUE_FLAGS)
    if (flag in batch && batch[flag] !== true) throw bad();
  if (!!batch.answersOnly !== !!batch.editorLetters) throw bad();
  if ('sheetLayout' in batch && batch.sheetLayout !== 'questions') throw bad();
  if (
    'columnsPerPage' in batch &&
    batch.columnsPerPage !== 1 &&
    batch.columnsPerPage !== 2
  )
    throw bad();

  const questionCount = batch.questionCount;
  if (!isInt(questionCount, 0, served.size)) throw bad();
  if (!isInt(batch.choiceCount, 1, MAX_ROW_CHOICES)) throw bad();
  if (!isInt(batch.pagesPerSheet, 1, MAX_PAGE)) throw bad();

  const hiddenByQuestion = isDoc(override.hiddenOptionIdsByQuestion)
    ? override.hiddenOptionIdsByQuestion
    : {};
  if ('choiceOrder' in batch) {
    const recorded = batch.choiceOrder;
    if (!isDoc(recorded)) throw bad();
    for (const [qid, order] of Object.entries(recorded)) {
      const question = served.get(qid);
      if (
        !question ||
        !isServedOrder(
          order,
          servedOptionLists(question, hiddenByQuestion[qid])
        )
      )
        throw bad();
    }
  }

  const hasMaps = 'pageMaps' in batch;
  if (hasMaps !== (batch.layoutVersion === 2)) throw bad();
  if ('layoutVersion' in batch && !hasMaps) throw bad();
  if (hasMaps) {
    const maps = batch.pageMaps;
    if (
      !Array.isArray(maps) ||
      maps.length === 0 ||
      maps.length !== batch.pagesPerSheet
    )
      throw bad();
    const sheetRows: unknown[] = [];
    maps.forEach((map, i) => {
      if (!isDoc(map) || map.page !== i + 1 || !Array.isArray(map.items))
        throw bad();
      if ('prompt' in map && !isServedId(map.prompt)) throw bad();
      for (const item of map.items) {
        if (!isDoc(item) || !isServedId(item.questionId)) throw bad();
        if (item.kind === 'mc') sheetRows.push(item.sheetRow);
      }
    });
    // A grouped question gives each part its own row, so rows run 0..n-1 over every bubble row once.
    const n = sheetRows.length;
    if (
      !sheetRows.every((r) => isInt(r, 0, n - 1)) ||
      new Set(sheetRows).size !== n
    )
      throw bad();
  }
  if ('stimulusMm' in batch) {
    if (
      !hasMaps ||
      !isDoc(batch.stimulusMm) ||
      !Object.values(batch.stimulusMm).every(
        (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0
      )
    )
      throw bad();
  }

  // A student copy's question subset saves one version that serves exactly that subset.
  const subset = isStringList(override.questionIds) ? override.questionIds : [];
  if ('seatVersions' in batch) throw bad();
  if (
    'versions' in batch &&
    !(
      subset.length > 0 &&
      sameValue(batch.versions, [
        { label: '', servedQuestionIds: subset, swaps: {} },
      ])
    )
  )
    throw bad();

  const group = batch.printedGroup;
  if (!isDoc(group) || group.single !== true) throw bad();
  const hasHidden = Object.keys(hiddenByQuestion).length > 0;
  if (
    'hiddenChoices' in group
      ? !hasHidden || !sameValue(group.hiddenChoices, hiddenByQuestion)
      : hasHidden
  )
    throw bad();
  if (
    'questionIds' in group
      ? subset.length === 0 || !sameValue(group.questionIds, subset)
      : subset.length > 0
  )
    throw bad();
  return id;
}
