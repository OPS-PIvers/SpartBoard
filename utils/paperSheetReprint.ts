import { isNotScoredFor } from '@/utils/quizSectionScoring';
import { choicePictureFields } from '@/utils/quizAnswerImages';
import { promptLabelOf } from '@/utils/quizPromptText';
import { printedSelectCount } from '@/utils/quizSelectCount';
import type {
  PaperBatch,
  PaperPageMap,
  PaperRowGroup,
  QuizData,
  QuizQuestion,
  QuizResponse,
  Rubric,
} from '@/types';
import { normalizeAnswer } from '@/hooks/useQuizSession';
import { selectRepresentativeAnswers } from './answerTakeOrdering';
import {
  CHOICE_LETTERS,
  pageCountForQuestions,
  paperGridOf,
  type PaperGrid,
} from './paperSheetLayout';
import {
  groupRowBubbles,
  printedChoiceOrder,
  printedPartChoices,
} from './paperImportPlan';
import { mcItemsOf } from './paperPageMap';
import {
  rubricItemsOf,
  rubricOfQuestion,
  rubricsJobField,
} from './paperRubricPage';
import {
  analyzePaperQuiz,
  matchingPairs,
  paperBlankLetters,
  paperGroupShape,
} from './paperSheetPlan';

export const partChoicesOf = (
  q: QuizQuestion
): { partChoices?: readonly number[] } => {
  const partChoices = paperGroupShape(q)?.partChoices;
  return partChoices ? { partChoices } : {};
};
import { pageMapsForSeat } from './paperSheetVersions';
import { letteredBlanks } from './paperWritten';
import type {
  PaperSheetQuestionText,
  PaperGroupText,
  SheetFill,
  SheetWrittenFill,
} from './paperSheetPrint';
import type { ResultsKeyMode } from '@/utils/quizStudentReportPrint';

export interface SheetReprint {
  batchId: string;
  seat: number;
  questionCount: number;
  choiceCount: number;
  columnsPerPage: PaperGrid;
  questionTexts?: PaperSheetQuestionText[];
  pageCount: number;
  pageMaps?: PaperPageMap[];
  printedPages?: number[];
  writtenTexts?: Record<string, string>;
  filled: (number | null)[];
  correct: (number | null)[];
  unclear: boolean[];
  filledSets?: Record<number, number[]>;
  correctSets?: Record<number, number[]>;
  groupTexts?: Record<string, PaperGroupText>;
  rubrics?: Record<string, Rubric>;
  rubricLevels?: Record<string, Record<string, string>>;
  hybrid?: true;
}

function bubbleFor(
  choiceOrder: Record<string, string[]> | undefined,
  questionId: string,
  text: string,
  recorded?: Record<string, string[]>
): number | null {
  if (!text) return null;
  for (const order of [choiceOrder?.[questionId], recorded?.[questionId]]) {
    if (!order) continue;
    let i = order.indexOf(text);
    if (i < 0) {
      const wanted = normalizeAnswer(text);
      i = order.findIndex((o) => normalizeAnswer(o) === wanted);
    }
    if (i >= 0) return i;
  }
  const letter = CHOICE_LETTERS.indexOf(text.trim().toUpperCase());
  return letter < 0 ? null : letter;
}

function rubricLevelsField(
  pageMaps: readonly PaperPageMap[],
  response: QuizResponse
): { rubricLevels?: Record<string, Record<string, string>> } {
  const ids = new Set(
    pageMaps.flatMap((m) => rubricItemsOf(m).map((i) => i.questionId))
  );
  const levels: Record<string, Record<string, string>> = {};
  for (const id of ids) {
    const scores = response.grading?.[id]?.rubricScores;
    if (scores?.length)
      levels[id] = Object.fromEntries(
        scores.map((s) => [s.criterionId, s.levelId])
      );
  }
  return Object.keys(levels).length ? { rubricLevels: levels } : {};
}

function writtenTextsOf(
  pageMaps: readonly PaperPageMap[],
  questions: ReadonlyMap<string, { text: string; type?: string }>
): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const map of pageMaps) {
    for (const item of map.items) {
      const q = questions.get(item.questionId);
      const text = q?.type === 'FIB' ? letteredBlanks(q.text) : q?.text;
      if (item.kind === 'written' && text) texts[item.questionId] = text;
    }
  }
  return texts;
}

export function planSheetReprint(
  response: QuizResponse,
  batch: PaperBatch,
  quiz: QuizData
): SheetReprint | null {
  if (!response.paperBatchId || response.paperSeat === undefined) return null;
  return planSeatReprint(response, batch, quiz, response.paperSeat);
}

export function planHybridReprint(
  response: QuizResponse,
  batch: PaperBatch,
  quiz: QuizData
): SheetReprint | null {
  if (!response.paperWrittenBatchId || response.paperWrittenSeat === undefined)
    return null;
  const reprint = planSeatReprint(
    response,
    batch,
    quiz,
    response.paperWrittenSeat
  );
  return reprint?.pageMaps?.length ? { ...reprint, hybrid: true } : null;
}

function planSeatReprint(
  response: QuizResponse,
  batch: PaperBatch,
  quiz: QuizData,
  seat: number
): SheetReprint | null {
  const seatMaps =
    batch.layoutVersion === 2 && batch.pageMaps?.length
      ? pageMapsForSeat(batch, seat)?.filter((m) => !m.prompt)
      : undefined;
  const pageMaps = seatMaps?.map((m, i) => ({ ...m, page: i + 1 }));
  const printedPages = seatMaps?.some((m, i) => m.page !== i + 1)
    ? seatMaps.map((m) => m.page)
    : undefined;
  const rows = pageMaps
    ? pageMaps
        .flatMap(mcItemsOf)
        .sort((a, b) => a.sheetRow - b.sheetRow)
        .map((item) => ({
          questionId: item.questionId,
          group: item.group,
          part: item.part ?? 0,
          choices: item.choices,
          across: !!item.across,
        }))
    : analyzePaperQuiz(quiz).rows.map((r) => ({
        questionId: r.questionId,
        group: undefined,
        part: 0,
        choices: undefined,
        across: false,
      }));
  const questions = new Map(quiz.questions.map((q) => [q.id, q]));
  const answers = selectRepresentativeAnswers(response.answers ?? []);
  const columnsPerPage = paperGridOf(batch);
  const choiceOrder = printedChoiceOrder(batch, quiz.questions);
  const filled: (number | null)[] = [];
  const correct: (number | null)[] = [];
  const unclear: boolean[] = [];
  const filledSets: Record<number, number[]> = {};
  const correctSets: Record<number, number[]> = {};
  const groupTexts: Record<string, PaperGroupText> = {};
  rows.forEach((row, i) => {
    const entry = answers.get(row.questionId);
    const question = questions.get(row.questionId);
    unclear.push(entry?.unresponded === 'paper-unclear');
    if (row.group && question) {
      const options = choiceOrder?.[row.questionId] ?? [];
      const partChoices = printedPartChoices(
        rows,
        row.questionId,
        options,
        batch.versions ? question : undefined
      );
      const bubbles = (text: string) =>
        groupRowBubbles(
          question,
          options,
          row.group as PaperRowGroup,
          row.part,
          row.across,
          text,
          partChoices
        );
      const got =
        entry && !entry.unresponded ? bubbles(entry.answer ?? '') : null;
      const key = bubbles(question.correctAnswer ?? '');
      filled.push(typeof got === 'number' ? got : null);
      correct.push(typeof key === 'number' ? key : null);
      if (Array.isArray(got)) filledSets[i] = got;
      if (Array.isArray(key)) correctSets[i] = key;
      groupTexts[row.questionId] ??= {
        text:
          row.group === 'blank'
            ? letteredBlanks(promptLabelOf(question))
            : promptLabelOf(question),
        options,
        ...printedSelectCount(question),
        ...(row.group === 'match'
          ? {
              terms: matchingPairs(question.correctAnswer).map(([l]) => l),
            }
          : row.group === 'blank'
            ? {
                terms: paperBlankLetters(question),
                ...(partChoices ? { partChoices } : {}),
              }
            : {}),
      };
      return;
    }
    filled.push(
      entry && !entry.unresponded
        ? bubbleFor(
            choiceOrder,
            row.questionId,
            entry.answer ?? '',
            batch.choiceOrder
          )
        : null
    );
    const key = question?.correctAnswer ?? '';
    correct.push(
      key.trim() ? bubbleFor(choiceOrder, row.questionId, key) : null
    );
  });
  rows.forEach((row, i) => {
    if (!isNotScoredFor(response, row.questionId)) return;
    correct[i] = null;
    delete correctSets[i];
  });
  return {
    batchId: batch.id,
    seat,
    questionCount: rows.length,
    choiceCount: batch.choiceCount,
    columnsPerPage,
    ...(columnsPerPage === 'questions'
      ? {
          questionTexts: rows.map((row) => ({
            text: promptLabelOf(questions.get(row.questionId)),
            choices: choiceOrder?.[row.questionId] ?? [],
            ...choicePictureFields(
              questions.get(row.questionId),
              choiceOrder?.[row.questionId] ?? []
            ),
          })),
        }
      : {}),
    pageCount: pageMaps
      ? pageMaps.length
      : Math.max(
          batch.pagesPerSheet || 0,
          pageCountForQuestions(rows.length, columnsPerPage)
        ),
    ...(pageMaps
      ? {
          pageMaps,
          writtenTexts: writtenTextsOf(pageMaps, questions),
          ...rubricsJobField(pageMaps, (id) =>
            rubricOfQuestion(questions.get(id))
          ),
          ...rubricLevelsField(pageMaps, response),
        }
      : {}),
    ...(printedPages ? { printedPages } : {}),
    filled,
    correct,
    unclear,
    ...(Object.keys(filledSets).length ? { filledSets } : {}),
    ...(Object.keys(correctSets).length ? { correctSets } : {}),
    ...(Object.keys(groupTexts).length ? { groupTexts } : {}),
  };
}

export function printedPageOf(
  reprint: Pick<SheetReprint, 'printedPages'>,
  index: number
): number {
  return reprint.printedPages?.[index] ?? index + 1;
}

export interface SheetReprintMarks {
  markAnswers: boolean;
  keyMode: ResultsKeyMode;
  score?: string;
  written?: Readonly<Record<string, SheetWrittenFill>>;
}

export function sheetFillFor(
  reprint: SheetReprint,
  options: SheetReprintMarks
): SheetFill {
  const sameSet = (a: readonly number[], b: readonly number[]) =>
    a.length === b.length && a.every((x) => b.includes(x));
  const answered = (i: number) =>
    reprint.filled[i] !== null || !!reprint.filledSets?.[i]?.length;
  const hasKey = (i: number) =>
    reprint.correct[i] !== null || reprint.correctSets?.[i] !== undefined;
  const right = (i: number) => {
    const want = reprint.correctSets?.[i];
    if (want) return sameSet(reprint.filledSets?.[i] ?? [], want);
    return (
      reprint.filled[i] !== null && reprint.filled[i] === reprint.correct[i]
    );
  };
  const showKey = (i: number) =>
    options.keyMode === 'all' ||
    (options.keyMode === 'missed' && answered(i) && !right(i));
  const keySets = Object.fromEntries(
    Object.entries(reprint.correctSets ?? {}).filter(([i]) =>
      showKey(Number(i))
    )
  );
  return {
    filled: reprint.filled,
    key: reprint.correct.map((c, i) =>
      c === null || options.keyMode === 'off' || !showKey(i) ? null : c
    ),
    marks: reprint.filled.map((_, i) => {
      if (reprint.unclear[i]) return 'unclear';
      if (!options.markAnswers || !hasKey(i)) return null;
      return answered(i) && right(i) ? 'correct' : 'incorrect';
    }),
    ...(reprint.filledSets ? { filledSets: reprint.filledSets } : {}),
    ...(options.keyMode !== 'off' && Object.keys(keySets).length
      ? { keySets }
      : {}),
    ...(options.score ? { score: options.score } : {}),
    ...(options.written ? { written: options.written } : {}),
    ...(reprint.rubricLevels ? { rubricLevels: reprint.rubricLevels } : {}),
  };
}
