import type {
  ClassRoster,
  PaperBatch,
  PaperRowGroup,
  QuizData,
  QuizQuestion,
  Student,
} from '@/types';
import type { AssembledSheet } from './paperImportAssemble';
import { mcItemsOf } from './paperPageMap';
import { CHOICE_LETTERS } from './paperSheetLayout';
import {
  analyzePaperQuiz,
  isPlaceholderLetterChoices,
  matchingPairs,
  paperGroupOrder,
  paperGroupRowOptions,
  paperGroupShape,
} from './paperSheetPlan';
import { encodeMultiAnswer, parseMultiAnswer } from './quizMultiAnswer';
import { joinBlanks, fibBlankCount, splitBlanks } from './quizFibBlanks';
import { normalizeAnswer } from '@/hooks/useQuizSession';
import { pageMapsForSeat } from './paperSheetVersions';
import { paperCropStoragePath } from './paperWritten';
import {
  hasArrangedOrder,
  inEditorOrder,
  questionFromRows,
  rowsFromQuestion,
} from './quizChoiceRows';

export interface ImportPaperAnswerPayload {
  questionId: string;
  answer: string;
  unresponded?: 'passed' | 'paper-unclear';
}

export interface ImportPaperWrittenPayload {
  questionId: string;
  page: number;
  state: 'ink' | 'blank';
  storagePath: string;
  mimeType?: 'image/webp' | 'image/png';
  score?: number;
}

export interface ImportPaperRubricPayload {
  questionId: string;
  page: number;
  levels: { criterionId: string; levelId: string }[];
}

export interface ImportPaperSheetPayload {
  seat: number;
  rosterId: string;
  pin: string;
  classPeriod: string;
  answers: ImportPaperAnswerPayload[];
  written?: ImportPaperWrittenPayload[];
  rubrics?: ImportPaperRubricPayload[];
  replaceExisting?: boolean;
}

export function paperImportRequestFields(
  batch: Pick<PaperBatch, 'layoutVersion'>,
  scanId: string
): { layoutVersion: 2; scanId: string } | Record<string, never> {
  return batch.layoutVersion === 2 ? { layoutVersion: 2, scanId } : {};
}

export interface ImportPaperCollision {
  seat: number;
  responseKey: string;
  fromOtherBatch: boolean;
  existingSubmittedAt: number | null;
}

export interface ImportPaperResponsesResult {
  written: number[];
  collisions: ImportPaperCollision[];
}

export type SkipReason = 'blank' | 'unassigned-spare' | 'student-not-found';

export interface SkippedSheet {
  seat: number;
  reason: SkipReason;
}

const grams = (s: string) => {
  const chars = Array.from(s);
  return new Set([...chars, ...chars.slice(1).map((c, i) => chars[i] + c)]);
};

function similarity(a: string, b: string): number {
  const x = grams(a);
  const y = grams(b);
  let shared = 0;
  for (const g of x) if (y.has(g)) shared++;
  return x.size + y.size === 0 ? 0 : (2 * shared) / (x.size + y.size);
}

const MOVE_MARGIN = 0.25;

const tiny = (...texts: string[]) =>
  texts.every((t) => Array.from(t).length <= 1 || /^\d{1,2}$/.test(t));

export function isRewordOnly(
  recorded: readonly string[],
  current: readonly string[]
): boolean {
  if (recorded.length !== current.length) return false;
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const was = recorded.map(norm);
  const now = current.map(norm);
  const changed = now.flatMap((text, i) => (text === was[i] ? [] : [i]));
  if (changed.some((i) => was.includes(now[i]) || now.includes(was[i]))) {
    return false;
  }
  if (changed.length < 2 || isPlaceholderLetterChoices(recorded)) return true;
  const pull = (i: number, j: number) =>
    similarity(now[i], was[j]) - similarity(now[i], was[i]);
  return changed.every((i) =>
    changed.every(
      (j) =>
        j === i ||
        tiny(now[i], was[i], now[j], was[j]) ||
        (pull(i, j) < MOVE_MARGIN && !(pull(i, j) > 0 && pull(j, i) > 0))
    )
  );
}

export const readsThroughEditorOrder = (
  batch: Pick<PaperBatch, 'answersOnly' | 'editorLetters'>
): boolean => batch.answersOnly === true && batch.editorLetters !== true;

export function printedOptionsFor(
  batch: Pick<PaperBatch, 'choiceOrder' | 'answersOnly' | 'editorLetters'>,
  question: QuizQuestion | undefined,
  questionId: string
): string[] {
  const recorded = batch.choiceOrder?.[questionId];
  if (
    readsThroughEditorOrder(batch) &&
    recorded &&
    !isPlaceholderLetterChoices(recorded) &&
    question &&
    (question.type === 'MC' || question.type === 'MA')
  ) {
    const editor = inEditorOrder(question, recorded);
    const current = new Set(rowsFromQuestion(question).map((r) => r.text));
    if (recorded.every((t) => current.has(t))) return editor;
  }
  if (recorded && !isPlaceholderLetterChoices(recorded)) {
    if (question?.paperOwnTest && question.type === 'MC') {
      const current = rowsFromQuestion(question).map((r) => r.text);
      if (isRewordOnly(recorded, current)) return current;
    }
    return [...recorded];
  }
  if (
    question &&
    (question.paperOwnTest || hasArrangedOrder(question)) &&
    (question.type === 'MC' || question.type === 'MA')
  ) {
    const filled = rowsFromQuestion(question).map((r) => r.text);
    if (filled.length > 0 && !isPlaceholderLetterChoices(filled)) return filled;
  }
  return recorded
    ? [...recorded]
    : CHOICE_LETTERS.slice(
        0,
        Math.max(2, 1 + (question?.incorrectAnswers?.length ?? 0))
      );
}

export function printedChoiceOrder(
  batch: Pick<PaperBatch, 'choiceOrder' | 'answersOnly' | 'editorLetters'>,
  questions: readonly QuizQuestion[]
): Record<string, string[]> | undefined {
  const out: Record<string, string[]> = {};
  for (const q of questions) {
    const options = printedOptionsFor(batch, q, q.id);
    if (batch.choiceOrder?.[q.id] || !isPlaceholderLetterChoices(options))
      out[q.id] = options;
  }
  for (const [id, recorded] of Object.entries(batch.choiceOrder ?? {})) {
    out[id] ??= [...recorded];
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function answerTextFor(
  batch: Pick<PaperBatch, 'choiceOrder' | 'answersOnly' | 'editorLetters'>,
  question: QuizQuestion | undefined,
  questionId: string,
  choice: number
): string {
  return (
    printedOptionsFor(batch, question, questionId)[choice] ??
    CHOICE_LETTERS[choice]
  );
}

export function sheetRowQuestionIds(
  quiz: QuizData,
  batch?: Pick<PaperBatch, 'layoutVersion' | 'pageMaps'>
): string[] {
  if (batch?.layoutVersion === 2 && batch.pageMaps) {
    const ids: string[] = [];
    for (const map of batch.pageMaps) {
      for (const item of mcItemsOf(map)) ids[item.sheetRow] = item.questionId;
    }
    return ids;
  }
  return analyzePaperQuiz(quiz).rows.map((r) => r.questionId);
}

export interface SheetRowInfo {
  questionId: string;
  group?: PaperRowGroup;
  part?: number;
  choices?: number;
  across?: true;
}

export function sheetRowInfos(
  quiz: QuizData,
  batch?: Pick<PaperBatch, 'layoutVersion' | 'pageMaps'>
): SheetRowInfo[] {
  if (batch?.layoutVersion === 2 && batch.pageMaps) {
    const rows: SheetRowInfo[] = [];
    for (const map of batch.pageMaps) {
      for (const item of mcItemsOf(map)) {
        rows[item.sheetRow] = {
          questionId: item.questionId,
          ...(item.group ? { group: item.group } : {}),
          ...(item.part !== undefined ? { part: item.part } : {}),
          ...(item.choices ? { choices: item.choices } : {}),
          ...(item.across ? { across: true as const } : {}),
        };
      }
    }
    return rows;
  }
  return analyzePaperQuiz(quiz).rows.map((r) => ({ questionId: r.questionId }));
}

export interface GroupRowRead {
  part: number;
  choice: number | null;
  marked?: readonly number[];
}

type GroupKey = Pick<
  QuizQuestion,
  'type' | 'correctAnswer' | 'incorrectAnswers'
> &
  Partial<Pick<QuizQuestion, 'blankType' | 'blankChoices' | 'wordBank'>>;

export function printedPartChoices(
  rows: readonly (Omit<SheetRowInfo, 'across'> & { across?: boolean })[],
  questionId: string,
  options: readonly string[],
  sharedMapQuestion?: GroupKey
): number[] | undefined {
  const printed = rows
    .filter((r) => r.group === 'blank' && r.questionId === questionId)
    .sort((a, b) => (a.part ?? 0) - (b.part ?? 0));
  if (printed.length === 0 || printed[0].across) return undefined;
  const lengths = printed.map((r) => r.choices ?? 0);
  if (sharedMapQuestion) {
    const own = paperGroupShape(sharedMapQuestion)?.partChoices;
    const current = paperGroupOrder(sharedMapQuestion);
    if (
      own &&
      current.length === options.length &&
      current.every((text, i) => text === options[i])
    )
      return own;
  }
  if (lengths.length > 1 && lengths.every((n) => n === options.length))
    return undefined;
  const total = lengths.reduce((a, b) => a + b, 0);
  return total === options.length ? lengths : [];
}

export function groupAnswerText(
  question: GroupKey,
  options: readonly string[],
  group: PaperRowGroup,
  rows: readonly GroupRowRead[],
  across: boolean,
  partChoices?: readonly number[]
): string {
  const byPart = [...rows].sort((a, b) => a.part - b.part);
  if (group === 'all') {
    const picked = (byPart[0]?.marked ?? []).flatMap((c) =>
      options[c] !== undefined ? [options[c]] : []
    );
    return encodeMultiAnswer(picked, options);
  }
  if (group === 'blank') {
    if (!byPart.some((r) => r.choice !== null)) return '';
    const parts = Array.from({ length: fibBlankCount(question) }, () => '');
    for (const r of byPart) {
      if (r.choice !== null && r.part < parts.length)
        parts[r.part] =
          paperGroupRowOptions(options, r.part, partChoices)[r.choice] ?? '';
    }
    return joinBlanks(parts);
  }
  if (group === 'match') {
    const lefts = matchingPairs(question.correctAnswer).map(([left]) => left);
    return byPart
      .flatMap((r) =>
        r.choice !== null &&
        lefts[r.part] !== undefined &&
        options[r.choice] !== undefined
          ? [`${lefts[r.part]}:${options[r.choice]}`]
          : []
      )
      .join('|');
  }
  if (across) {
    return byPart
      .flatMap((r) =>
        r.choice !== null && options[r.part] !== undefined
          ? [{ item: options[r.part], at: r.choice, part: r.part }]
          : []
      )
      .sort((a, b) => a.at - b.at || a.part - b.part)
      .map((x) => x.item)
      .join('|');
  }
  return byPart
    .flatMap((r) =>
      r.choice !== null && options[r.choice] !== undefined
        ? [options[r.choice]]
        : []
    )
    .join('|');
}

export function groupRowBubbles(
  question: GroupKey,
  allOptions: readonly string[],
  group: PaperRowGroup,
  part: number,
  across: boolean,
  answer: string,
  partChoices?: readonly number[]
): number | number[] | null {
  const options =
    group === 'blank'
      ? paperGroupRowOptions(allOptions, part, partChoices)
      : allOptions;
  const at = (text: string | undefined): number | null => {
    if (text === undefined) return null;
    const i = options.indexOf(text);
    if (i >= 0) return i;
    const wanted = normalizeAnswer(text);
    const j = options.findIndex((o) => normalizeAnswer(o) === wanted);
    return j >= 0 ? j : null;
  };
  if (!answer.trim()) return null;
  if (group === 'all') {
    return parseMultiAnswer(answer).flatMap((t) => {
      const i = at(t);
      return i === null ? [] : [i];
    });
  }
  if (group === 'blank') return at(splitBlanks(answer)[part]);
  if (group === 'match') {
    const left = matchingPairs(question.correctAnswer)[part]?.[0];
    if (left === undefined) return null;
    const pair = matchingPairs(answer).find(
      ([l]) => normalizeAnswer(l) === normalizeAnswer(left)
    );
    return at(pair?.[1]);
  }
  const steps = answer.split('|');
  if (!across) return at(steps[part]);
  const item = options[part];
  if (item === undefined) return null;
  const place = steps.findIndex(
    (s) => normalizeAnswer(s) === normalizeAnswer(item)
  );
  return place >= 0 ? place : null;
}

export interface StudentLookup {
  roster: ClassRoster;
  student: Student;
}

export function findStudent(
  rosters: readonly ClassRoster[],
  ref: { rosterId: string; studentId: string }
): StudentLookup | null {
  const roster = rosters.find((r) => r.id === ref.rosterId);
  const student = roster?.students.find((s) => s.id === ref.studentId);
  return roster && student ? { roster, student } : null;
}

export interface BuildImportInput {
  batch: PaperBatch;
  quiz: QuizData;
  rosters: readonly ClassRoster[];
  sheets: readonly AssembledSheet[];
  spareAssignments: Readonly<
    Record<number, { rosterId: string; studentId: string }>
  >;
  scan?: { uid: string; scanId: string };
}

export interface BuildImportResult {
  payload: ImportPaperSheetPayload[];
  skipped: SkippedSheet[];
}

export function buildImportPayload(input: BuildImportInput): BuildImportResult {
  const batchRows = sheetRowInfos(input.quiz, input.batch);
  const questionById = new Map(input.quiz.questions.map((q) => [q.id, q]));
  const rowInfosFor = (seat: number): SheetRowInfo[] =>
    input.batch.versions
      ? sheetRowInfos(input.quiz, {
          layoutVersion: input.batch.layoutVersion,
          pageMaps: pageMapsForSeat(input.batch, seat),
        })
      : batchRows;
  const payload: ImportPaperSheetPayload[] = [];
  const skipped: SkippedSheet[] = [];

  for (const sheet of input.sheets) {
    if (sheet.kind === 'key') continue;
    if (sheet.isBlank) {
      skipped.push({ seat: sheet.seat, reason: 'blank' });
      continue;
    }
    const ref = sheet.student ?? input.spareAssignments[sheet.seat];
    if (!ref) {
      skipped.push({ seat: sheet.seat, reason: 'unassigned-spare' });
      continue;
    }
    const found = findStudent(input.rosters, ref);
    if (!found || !found.student.pin) {
      skipped.push({ seat: sheet.seat, reason: 'student-not-found' });
      continue;
    }
    const byQuestion = new Map(sheet.answers.map((a) => [a.question, a]));
    const leftOut = new Set(sheet.skippedRows);
    const infos = rowInfosFor(sheet.seat);
    const done = new Set<string>();
    const answers: ImportPaperAnswerPayload[] = infos.flatMap(
      (info, i): ImportPaperAnswerPayload[] => {
        const questionId = info.questionId;
        if (info.group) {
          if (done.has(questionId)) return [];
          done.add(questionId);
          const rows = infos.flatMap((r, k) =>
            r.questionId === questionId ? [{ row: k, info: r }] : []
          );
          if (rows.some((r) => leftOut.has(r.row))) return [];
          const reads = rows.map((r) => {
            const read = byQuestion.get(r.row);
            return {
              part: r.info.part ?? 0,
              choice: read?.doubt ? null : (read?.choice ?? null),
              ...(read?.marked && !read.doubt ? { marked: read.marked } : {}),
              doubt: !!read?.doubt,
            };
          });
          if (reads.some((r) => r.doubt)) {
            return [{ questionId, answer: '', unresponded: 'paper-unclear' }];
          }
          const question = questionById.get(questionId);
          const options = printedOptionsFor(input.batch, question, questionId);
          const partChoices = printedPartChoices(
            infos,
            questionId,
            options,
            input.batch.versions ? question : undefined
          );
          if (partChoices?.length === 0)
            return [{ questionId, answer: '', unresponded: 'paper-unclear' }];
          const text = question
            ? groupAnswerText(
                question,
                options,
                info.group,
                reads,
                !!info.across,
                partChoices
              )
            : '';
          if (text) return [{ questionId, answer: text }];
          return [{ questionId, answer: '', unresponded: 'passed' }];
        }
        if (leftOut.has(i)) return [];
        const read = byQuestion.get(i);
        if (read && read.choice !== null) {
          return [
            {
              questionId,
              answer: answerTextFor(
                input.batch,
                questionById.get(questionId),
                questionId,
                read.choice
              ),
            },
          ];
        }
        return [
          {
            questionId,
            answer: '',
            unresponded: read?.doubt ? 'paper-unclear' : 'passed',
          },
        ];
      }
    );
    const scan = input.scan;
    const written =
      scan && sheet.written
        ? sheet.written.map((w) => ({
            questionId: w.questionId,
            page: w.page,
            state: w.state,
            storagePath: paperCropStoragePath(
              scan.uid,
              scan.scanId,
              sheet.seat,
              w.questionId
            ),
            ...(w.score !== undefined && !w.scoreDoubt
              ? { score: w.score }
              : {}),
          }))
        : null;
    const rubrics: ImportPaperRubricPayload[] = (sheet.rubrics ?? []).flatMap(
      (r) => {
        const levels = r.picks.flatMap((p) =>
          p.levelId !== null && !p.doubt
            ? [{ criterionId: p.criterionId, levelId: p.levelId }]
            : []
        );
        return levels.length
          ? [{ questionId: r.questionId, page: r.page, levels }]
          : [];
      }
    );
    payload.push({
      seat: sheet.seat,
      rosterId: ref.rosterId,
      pin: found.student.pin,
      classPeriod: found.roster.name,
      answers,
      ...(written ? { written } : {}),
      ...(rubrics.length ? { rubrics } : {}),
    });
  }

  return { payload, skipped };
}

export function keySheetChoices(
  keySheet: AssembledSheet,
  quiz: QuizData,
  batch?: Pick<PaperBatch, 'layoutVersion' | 'pageMaps'>
): Record<string, number | null> {
  const rows = sheetRowInfos(quiz, batch);
  const byQuestion = new Map(keySheet.answers.map((a) => [a.question, a]));
  const out: Record<string, number | null> = {};
  rows.forEach((info, i) => {
    if (!info.group) out[info.questionId] = byQuestion.get(i)?.choice ?? null;
  });
  return out;
}

export function applyKeyToQuiz(
  quiz: QuizData,
  batch: PaperBatch,
  key: Readonly<Record<string, number | null>>,
  now: number
): QuizData {
  const questions = quiz.questions.map((q) => {
    const choice = key[q.id];
    if (choice === null || choice === undefined || q.type !== 'MC') return q;
    let options = printedOptionsFor(batch, q, q.id);
    const current = rowsFromQuestion(q).map((r) => r.text);
    if (!options.every((t) => current.includes(t))) {
      if (
        !(q.paperOwnTest || hasArrangedOrder(q)) ||
        isPlaceholderLetterChoices(options) ||
        !isRewordOnly(options, current)
      ) {
        return q;
      }
      options = current;
    }
    const correct = options[choice];
    if (correct === undefined) return q;
    const { optionOrder } = questionFromRows(
      options.map((text, i) => ({ text, correct: i === choice })),
      false
    );
    const { optionOrder: _old, ...rest } = q;
    return {
      ...rest,
      correctAnswer: correct,
      incorrectAnswers: options.filter((_, i) => i !== choice),
      ...(optionOrder ? { optionOrder } : {}),
    };
  });
  return { ...quiz, questions, updatedAt: now };
}
