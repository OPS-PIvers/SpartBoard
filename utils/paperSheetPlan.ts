import { isTeacherScored } from '@/utils/quizTeacherScored';
import { plainPromptText } from './promptMath';

import { promptLabel } from '@/utils/quizPromptText';
import type {
  ClassRoster,
  PaperBatch,
  PaperBatchVersion,
  PaperBoxSize,
  PaperColumns,
  PaperPageMap,
  PaperSeatAssignment,
  QuizData,
  PaperRowGroup,
  QuizQuestion,
  Rubric,
  Student,
} from '@/types';
import {
  CHOICE_LETTERS,
  DEFAULT_COLUMNS_PER_PAGE,
  MAX_CHOICE_COUNT,
  MAX_ROW_CHOICES,
  MIN_CHOICE_COUNT,
  pageCountForQuestions,
} from './paperSheetLayout';
import { MAX_SEAT } from './paperSheetMarker';
import type { PaperSheetEntry } from './paperPageMap';
import type { RubricPageInput } from './paperRubricPage';
import { paperBoxSizeOf, paperBoxStyleOf } from './paperWritten';
import {
  inEditorOrder,
  keepsOptionOrder,
  rowsFromQuestion,
} from './quizChoiceRows';
import { multiAnswerOptions } from './quizMultiAnswer';
import { fibBlankCount } from './quizFibBlanks';
import { blankTypeOf, dropdownChoices, wordBankWords } from './quizBlankTypes';
import { lastFirstOrUnnamed } from '@/utils/studentName';
import { paperRubricOf } from './rubricPoints';

export function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isTrueFalse = (choices: readonly string[]): boolean =>
  choices.length === 2 &&
  choices
    .map((c) => c.trim().toLowerCase())
    .sort()
    .join('|') === 'false|true';

export const isPlaceholderLetterChoices = (
  choices: readonly string[]
): boolean =>
  choices.length > 0 &&
  choices
    .map((c) => c.trim())
    .sort()
    .join('|') === CHOICE_LETTERS.slice(0, choices.length).join('|');

export function paperChoiceOrder(
  question: Pick<QuizQuestion, 'correctAnswer' | 'incorrectAnswers'> &
    Partial<
      Pick<
        QuizQuestion,
        'type' | 'optionOrder' | 'paperOwnTest' | 'keepOptionOrder'
      >
    >
): string[] {
  const choices = [
    ...(question.correctAnswer?.trim() ? [question.correctAnswer] : []),
    ...(question.incorrectAnswers ?? []),
  ].slice(0, MAX_CHOICE_COUNT);
  if (isPlaceholderLetterChoices(choices)) {
    return [...choices].sort((a, b) => a.trim().localeCompare(b.trim()));
  }
  if (question.paperOwnTest) {
    return rowsFromQuestion({ type: 'MC', ...question })
      .map((r) => r.text)
      .slice(0, MAX_CHOICE_COUNT);
  }
  if (question.keepOptionOrder === true)
    return inEditorOrder({ ...question, type: 'MC' }, choices);
  if (isTrueFalse(choices)) {
    return [...choices].sort((a) =>
      a.trim().toLowerCase() === 'true' ? -1 : 1
    );
  }
  choices.sort();
  const rand = seededRandom(choices.join('\u0001'));
  for (let i = choices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [choices[i], choices[j]] = [choices[j], choices[i]];
  }
  return choices;
}

export interface PaperQuestionPlan {
  row: number;
  questionId: string;
  choiceCount: number;
  sourceLabel?: string;
}

export type PaperExclusionReason =
  | 'question-type'
  | 'bank-slot'
  | 'recording'
  | 'teacher-scored'
  | 'too-few-choices'
  | 'too-many-choices';

export interface PaperExclusion {
  reason: PaperExclusionReason;
  label: string;
}

export interface PaperQuizAnalysis {
  rows: PaperQuestionPlan[];
  exclusions: PaperExclusion[];
  sheetChoiceCount: number;
  shortRows: number[];
  written: PaperWrittenPlan[];
  writtenRefusals: PaperExclusion[];
  entries: PaperSheetEntry[];
  groups: PaperGroupPlan[];
  rubrics: PaperRubricPlan[];
}

export interface PaperRubricPlan {
  questionId: string;
  label: string;
  rubric: Rubric;
}

export function paperRubricInputs(
  analysis: Pick<PaperQuizAnalysis, 'rubrics'>
): RubricPageInput[] {
  return (analysis.rubrics ?? []).map((r) => ({ ...r, order: 'high-first' }));
}

export interface PaperGroupPlan extends PaperGroupShape {
  questionId: string;
  label: string;
}

export interface PaperGroupShape {
  group: PaperRowGroup;
  parts: number;
  choices: number;
  partChoices?: number[];
}

export interface PaperWrittenPlan {
  questionId: string;
  label: string;
  size: PaperBoxSize;
}

export interface AnalyzePaperQuizOptions {
  written?: boolean;
  fib?: boolean;
  blanks?: boolean;
  groups?: boolean;
  scoreBubbles?: boolean;
  rubricPages?: boolean;
}

const GROUP_OF: Partial<Record<QuizQuestion['type'], PaperRowGroup>> = {
  MA: 'all',
  Matching: 'match',
  Ordering: 'order',
};

export function matchingPairs(correctAnswer: string): [string, string][] {
  return (correctAnswer ?? '')
    .split('|')
    .filter((p) => p.trim().length > 0)
    .map((p) => {
      const sep = p.indexOf(':');
      return sep < 0 ? [p, ''] : [p.slice(0, sep), p.slice(sep + 1)];
    });
}

type GroupQuestion = Pick<
  QuizQuestion,
  'type' | 'correctAnswer' | 'incorrectAnswers'
> &
  Partial<
    Pick<
      QuizQuestion,
      | 'matchingDistractors'
      | 'blankType'
      | 'blankChoices'
      | 'wordBank'
      | 'wordBankReuse'
    >
  >;

function groupOf(question: GroupQuestion): PaperRowGroup | undefined {
  if (question.type === 'FIB')
    return blankTypeOf(question) === 'typed' ? undefined : 'blank';
  return GROUP_OF[question.type];
}

export function paperGroupShape(
  question: GroupQuestion
): PaperGroupShape | null {
  const group = groupOf(question);
  if (!group) return null;
  const options = paperGroupOptions(question);
  if (options.length < 2) return null;
  if (group === 'all') return { group, parts: 1, choices: options.length };
  if (group === 'blank') {
    const parts = fibBlankCount(question);
    if (blankTypeOf(question) !== 'dropdown')
      return { group, parts, choices: options.length };
    const partChoices = dropdownChoices(question).map((l) => l.length);
    if (partChoices.some((n) => n === 0)) return null;
    return { group, parts, choices: Math.max(...partChoices), partChoices };
  }
  if (group === 'order') {
    return { group, parts: options.length, choices: options.length };
  }
  const terms = matchingPairs(question.correctAnswer).length;
  return terms > 0 ? { group, parts: terms, choices: options.length } : null;
}

function paperGroupOptions(question: GroupQuestion): string[] {
  const unique = (list: string[]) => [
    ...new Set(list.filter((t) => t.trim().length > 0)),
  ];
  if (question.type === 'FIB') {
    if (blankTypeOf(question) === 'dropdown')
      return dropdownChoices(question).flat();
    const seen = new Set<string>();
    return wordBankWords(question).filter((w) => {
      const key = w.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  if (question.type === 'MA') return unique(multiAnswerOptions(question));
  if (question.type === 'Ordering') {
    return unique((question.correctAnswer ?? '').split('|'));
  }
  return unique([
    ...matchingPairs(question.correctAnswer).map(([, right]) => right),
    ...(question.matchingDistractors ?? []),
  ]);
}

export function paperGroupOrder(
  question: GroupQuestion &
    Partial<Pick<QuizQuestion, 'optionOrder' | 'keepOptionOrder'>>
): string[] {
  const options = paperGroupOptions(question);
  if (question.type === 'FIB' && blankTypeOf(question) === 'dropdown')
    return options;
  if (keepsOptionOrder(question)) return inEditorOrder(question, options);
  const sorted = [...options].sort();
  const rand = seededRandom(`${question.type}\u0001${sorted.join('\u0001')}`);
  const shuffle = (): string[] => {
    const out = [...sorted];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  let order = shuffle();
  if (question.type === 'Ordering') {
    for (
      let tries = 0;
      tries < 8 && order.join('|') === options.join('|');
      tries += 1
    )
      order = shuffle();
    if (order.join('|') === options.join('|')) order = [...options].reverse();
  }
  return order;
}

export function paperGroupRowOptions(
  options: readonly string[],
  part: number,
  partChoices?: readonly number[]
): string[] {
  if (!partChoices) return [...options];
  const start = partChoices.slice(0, part).reduce((a, b) => a + b, 0);
  return options.slice(start, start + (partChoices[part] ?? 0));
}

export function paperBlankLetters(
  question: Pick<QuizQuestion, 'type' | 'correctAnswer'>
): string[] {
  const n = fibBlankCount(question);
  return n > 1
    ? Array.from({ length: n }, (_, i) => String.fromCharCode(97 + i))
    : [''];
}

export function printsBlankBubbles(question: GroupQuestion): boolean {
  if (question.type !== 'FIB') return false;
  const shape = paperGroupShape(question);
  return !!shape && shape.choices <= MAX_ROW_CHOICES;
}

export function isPaperStubAnalysis(
  analysis: Pick<PaperQuizAnalysis, 'rows' | 'written'> &
    Partial<Pick<PaperQuizAnalysis, 'groups'>>
): boolean {
  return (
    analysis.rows.length === 0 &&
    analysis.written.length === 0 &&
    !analysis.groups?.length
  );
}

const clampChoices = (n: number): number =>
  Math.min(Math.max(n, MIN_CHOICE_COUNT), MAX_CHOICE_COUNT);

function questionChoiceCount(question: QuizQuestion): number {
  return clampChoices(
    (question.correctAnswer?.trim() ? 1 : 0) +
      (question.incorrectAnswers?.length ?? 0)
  );
}

const TYPE_LABELS: Record<string, string> = {
  FIB: 'Fill in the blank',
  Matching: 'Matching',
  Ordering: 'Ordering',
  MA: 'Choose all that apply',
  'free-response': 'Free response',
};

export function analyzePaperQuiz(
  quiz: QuizData,
  options: AnalyzePaperQuizOptions = {}
): PaperQuizAnalysis {
  const rows: PaperQuestionPlan[] = [];
  const exclusions: PaperExclusion[] = [];
  const written: PaperWrittenPlan[] = [];
  const writtenRefusals: PaperExclusion[] = [];
  const entries: PaperSheetEntry[] = [];
  const groups: PaperGroupPlan[] = [];
  const rubrics: PaperRubricPlan[] = [];
  const questions = quiz.questions ?? [];
  const describe = (question: QuizQuestion): string =>
    `${TYPE_LABELS[question.type] ?? question.type}: ${
      plainPromptText(promptLabel(question)) || 'Untitled question'
    }`;

  questions.forEach((question, index) => {
    const label = String(index + 1);
    if (isTeacherScored(question)) {
      exclusions.push({ reason: 'teacher-scored', label: describe(question) });
      return;
    }
    if (options.written && question.type === 'free-response') {
      if (question.recording) {
        exclusions.push({ reason: 'recording', label: describe(question) });
        return;
      }
      const size = paperBoxSizeOf(question);
      const style = paperBoxStyleOf(question);
      written.push({ questionId: question.id, label, size });
      const rubric = options.rubricPages
        ? paperRubricOf(question.rubricSnapshot)
        : null;
      if (rubric) rubrics.push({ questionId: question.id, label, rubric });
      entries.push({
        kind: 'written',
        questionId: question.id,
        label,
        size,
        ...(style !== 'lines' ? { style } : {}),
        ...(options.scoreBubbles && !rubric
          ? { points: question.points ?? 1 }
          : {}),
      });
      return;
    }
    if (options.groups && options.blanks && printsBlankBubbles(question)) {
      const shape = paperGroupShape(question);
      if (shape) {
        groups.push({ questionId: question.id, label, ...shape });
        entries.push({ kind: 'mc', questionId: question.id, label, ...shape });
        return;
      }
    }
    if (options.written && options.fib && question.type === 'FIB') {
      const blanks = fibBlankCount(question);
      written.push({ questionId: question.id, label, size: blanks });
      entries.push({
        kind: 'written',
        questionId: question.id,
        label,
        size: blanks,
        blanks,
      });
      return;
    }
    if (options.groups && GROUP_OF[question.type]) {
      const shape = paperGroupShape(question);
      if (!shape) {
        exclusions.push({
          reason: 'too-few-choices',
          label: describe(question),
        });
        return;
      }
      if (shape.choices > MAX_ROW_CHOICES) {
        exclusions.push({
          reason: 'too-many-choices',
          label: describe(question),
        });
        return;
      }
      groups.push({ questionId: question.id, label, ...shape });
      entries.push({ kind: 'mc', questionId: question.id, label, ...shape });
      return;
    }
    if (question.type !== 'MC') {
      exclusions.push({ reason: 'question-type', label: describe(question) });
      return;
    }
    rows.push({
      row: rows.length + 1,
      questionId: question.id,
      choiceCount: questionChoiceCount(question),
      ...(question.sourceLabel ? { sourceLabel: question.sourceLabel } : {}),
    });
    entries.push({ kind: 'mc', questionId: question.id, label });
  });

  for (const slot of quiz.bankSlots ?? []) {
    const drawn =
      slot.mode === 'random'
        ? `${slot.count ?? 0} drawn at random`
        : `${slot.questionIds?.length ?? 0} selected`;
    exclusions.push({
      reason: 'bank-slot',
      label: `Question bank "${slot.bankTitle}" (${drawn})`,
    });
  }

  const sheetChoiceCount = rows.length
    ? Math.max(...rows.map((r) => r.choiceCount))
    : MIN_CHOICE_COUNT;

  return {
    rows,
    exclusions,
    sheetChoiceCount,
    shortRows: rows
      .filter((r) => r.choiceCount < sheetChoiceCount)
      .map((r) => r.row),
    written,
    writtenRefusals,
    entries,
    groups,
    rubrics,
  };
}

export interface PaperSheetPlan {
  seat: number;
  student: PaperSeatAssignment | null;
  displayName: string;
  className: string;
  isKeySheet: boolean;
  versionIndex?: number;
}

export interface PaperBatchSelection {
  roster: ClassRoster;
  students: Student[];
}

export interface PaperBatchInput {
  batchId: string;
  quizId: string;
  selections: PaperBatchSelection[];
  questionCount: number;
  choiceCount: number;
  spareCount: number;
  includeKeySheet: boolean;
  questions?: readonly QuizQuestion[];
  choiceOrder?: Readonly<Record<string, readonly string[]>>;
  columnsPerPage?: PaperColumns;
  sheetLayout?: 'questions';
  answersOnly?: true;
  blankChoices?: true;
  pageMaps?: PaperPageMap[];
  stimulusMm?: Readonly<Record<string, number>>;
  versions?: PaperBatchVersion[];
  dealBySheet?: boolean;
  createdAt: number;
}

export const isPaperKeySeat = (
  batch: Pick<PaperBatch, 'keySheetSeat' | 'keySheetSeats'>,
  seat: number
): boolean =>
  batch.keySheetSeat === seat || !!batch.keySheetSeats?.includes(seat);

export interface PaperBatchPlan {
  batch: PaperBatch;
  sheets: PaperSheetPlan[];
}

const studentLabel = (s: Student): string => lastFirstOrUnnamed(s);

export function planPaperBatch(input: PaperBatchInput): PaperBatchPlan {
  const columnsPerPage = input.columnsPerPage ?? DEFAULT_COLUMNS_PER_PAGE;
  const sheets: PaperSheetPlan[] = [];
  const seats: Record<number, PaperSeatAssignment> = {};
  const spareSeats: number[] = [];
  let nextSeat = 1;

  const takeSeat = (): number => {
    if (nextSeat > MAX_SEAT) {
      throw new RangeError(
        `A print run holds at most ${MAX_SEAT} sheets; split it across batches.`
      );
    }
    const seat = nextSeat;
    nextSeat += 1;
    return seat;
  };

  const versionCount = input.versions?.length ?? 0;
  const seatVersions: Record<number, number> = {};
  const dealt = (seat: number, turn: number): { versionIndex?: number } => {
    if (versionCount === 0) return {};
    seatVersions[seat] = turn % versionCount;
    return { versionIndex: seatVersions[seat] };
  };

  let sheetTurn = 0;
  const turnFor = (local: number): number =>
    input.dealBySheet ? sheetTurn++ : local;
  for (const { roster, students } of input.selections) {
    students.forEach((student, local) => {
      const turn = turnFor(local);
      const seat = takeSeat();
      seats[seat] = { rosterId: roster.id, studentId: student.id };
      sheets.push({
        seat,
        student: seats[seat],
        displayName: studentLabel(student),
        className: roster.name,
        isKeySheet: false,
        ...dealt(seat, turn),
      });
    });
  }

  for (let i = 0; i < Math.max(0, input.spareCount); i += 1) {
    const seat = takeSeat();
    spareSeats.push(seat);
    sheets.push({
      seat,
      student: null,
      displayName: 'Name ______________________',
      className: '',
      isKeySheet: false,
      ...dealt(seat, turnFor(i)),
    });
  }

  const keySheetSeats: number[] = [];
  if (input.includeKeySheet) {
    const used = [...new Set(Object.values(seatVersions))].sort(
      (a, b) => a - b
    );
    for (const k of versionCount > 0 && used.length > 0 ? used : [0]) {
      const seat = takeSeat();
      keySheetSeats.push(seat);
      if (versionCount > 0) seatVersions[seat] = k;
      sheets.push({
        seat,
        student: null,
        displayName: 'ANSWER KEY',
        className: '',
        isKeySheet: true,
        ...(versionCount > 0 ? { versionIndex: k } : {}),
      });
    }
  }
  const keySheetSeat = keySheetSeats[0];

  const choiceOrder: Record<string, string[]> = {};
  for (const q of input.questions ?? []) {
    const lettered = input.answersOnly ? { ...q, keepOptionOrder: true } : q;
    choiceOrder[q.id] = paperGroupShape(q)
      ? paperGroupOrder(lettered)
      : paperChoiceOrder(lettered);
  }
  for (const [id, options] of Object.entries(input.choiceOrder ?? {})) {
    choiceOrder[id] = [...options];
  }

  const batch: PaperBatch = {
    id: input.batchId,
    quizId: input.quizId,
    rosterIds: [...new Set(input.selections.map((s) => s.roster.id))],
    questionCount: input.questionCount,
    choiceCount: clampChoices(input.choiceCount),
    seats,
    spareSeats,
    ...(keySheetSeat !== undefined ? { keySheetSeat } : {}),
    ...(keySheetSeats.length > 1 ? { keySheetSeats } : {}),
    ...(Object.keys(choiceOrder).length > 0 ? { choiceOrder } : {}),
    pagesPerSheet: input.pageMaps
      ? input.pageMaps.length
      : pageCountForQuestions(
          input.questionCount,
          input.sheetLayout ?? columnsPerPage
        ),
    ...(input.pageMaps
      ? { layoutVersion: 2 as const, pageMaps: input.pageMaps }
      : {}),
    ...(input.sheetLayout ? { sheetLayout: input.sheetLayout } : {}),
    ...(input.pageMaps && Object.keys(input.stimulusMm ?? {}).length > 0
      ? { stimulusMm: { ...input.stimulusMm } }
      : {}),
    ...(input.answersOnly
      ? { answersOnly: true as const, editorLetters: true as const }
      : {}),
    ...(input.blankChoices ? { blankChoices: true as const } : {}),
    ...(input.pageMaps?.some((m) =>
      m.items.some((item) => item.kind === 'written' && item.score)
    )
      ? { scoreBubbles: true as const }
      : {}),
    ...(input.pageMaps?.some((m) => m.items.some((i) => i.kind === 'rubric'))
      ? { rubricPages: true as const }
      : {}),
    ...(versionCount > 0 ? { versions: input.versions, seatVersions } : {}),
    ...(columnsPerPage === DEFAULT_COLUMNS_PER_PAGE ? {} : { columnsPerPage }),
    createdAt: input.createdAt,
  };

  return { batch, sheets };
}

export interface PaperStubQuizInput {
  quizId: string;
  title: string;
  questionCount: number;
  choiceCount: number;
  createdAt: number;
  newQuestionId?: () => string;
}

export function buildPaperStubQuiz(input: PaperStubQuizInput): QuizData {
  const choices = clampChoices(input.choiceCount);
  const newId = input.newQuestionId ?? (() => crypto.randomUUID());
  const letters = CHOICE_LETTERS.slice(0, choices);
  const questions: QuizQuestion[] = Array.from(
    { length: Math.max(0, input.questionCount) },
    (_, i) => ({
      id: newId(),
      timeLimit: 0,
      text: `Question ${i + 1}`,
      type: 'MC' as const,
      correctAnswer: letters[0],
      incorrectAnswers: letters.slice(1),
      paperOwnTest: true,
      points: 1,
    })
  );
  return {
    id: input.quizId,
    title: input.title.trim() || 'Paper test',
    questions,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}
