import type {
  ClassRoster,
  PaperBatch,
  PaperBoxSize,
  PaperBoxStyle,
  PaperSheetStimulus,
  QuizData,
  QuizQuestion,
} from '@/types';
import { plainPromptText } from './promptMath';
import { paperBoxStyleOf } from './paperWritten';
import type { AssignClassesValue } from '@/utils/assignTargets';
import {
  analyzePaperQuiz,
  paperRubricInputs,
  planPaperBatch,
  type PaperQuizAnalysis,
  type PaperSheetPlan,
} from './paperSheetPlan';
import { planPaperPages } from './paperPageMap';
import { rubricOfQuestion, rubricsJobField } from './paperRubricPage';
import type { PaperPrintJob } from './paperSheetPrint';
import { paperSelectedStudentIds } from './paperAssignClasses';
import { compareLastFirst } from '@/functions/src/shared/studentName';

export const PAPER_WRITTEN_HYBRID_FEATURE = 'paper-written-hybrid';

export function writtenOnlyAnalysis(
  quiz: QuizData,
  scoreBubbles = false,
  rubricPages = false
): PaperQuizAnalysis {
  const full = analyzePaperQuiz(quiz, {
    written: true,
    scoreBubbles,
    rubricPages,
  });
  return {
    ...full,
    rows: [],
    shortRows: [],
    entries: full.entries.filter((e) => e.kind === 'written'),
  };
}

export function paperWrittenQuestionIds(quiz: QuizData): string[] {
  if ((quiz.bankSlots?.length ?? 0) > 0) return [];
  return writtenOnlyAnalysis(quiz).written.map((w) => w.questionId);
}

export interface PaperWrittenBoxRow {
  questionId: string;
  label: string;
  text: string;
  size: PaperBoxSize;
  style: PaperBoxStyle;
  image?: PaperSheetStimulus;
}

export function paperWrittenBoxRows(quiz: QuizData): PaperWrittenBoxRow[] {
  if ((quiz.bankSlots?.length ?? 0) > 0) return [];
  const byId = new Map(quiz.questions.map((q) => [q.id, q]));
  return writtenOnlyAnalysis(quiz).written.flatMap((w) => {
    const q = byId.get(w.questionId);
    if (!q) return [];
    return [
      {
        questionId: w.questionId,
        label: w.label,
        text: plainPromptText(q.text),
        size: w.size,
        style: paperBoxStyleOf(q),
        ...(q.paperBoxImage ? { image: q.paperBoxImage } : {}),
      },
    ];
  });
}

export type HybridBatchPlan =
  | {
      ok: true;
      batch: PaperBatch;
      sheets: PaperSheetPlan[];
      questionIds: string[];
    }
  | { ok: false; reason: 'none' | 'too-many-pages'; pageCount?: number };

export function planHybridWrittenBatch(input: {
  quiz: QuizData;
  classes: AssignClassesValue;
  rosters: readonly ClassRoster[];
  spareCount: number;
  batchId: string;
  now: number;
  scoreBubbles?: boolean;
  rubricPages?: boolean;
}): HybridBatchPlan {
  const { quiz, classes, rosters } = input;
  const analysis = writtenOnlyAnalysis(
    quiz,
    input.scoreBubbles,
    input.rubricPages
  );
  const questionIds = paperWrittenQuestionIds(quiz);
  if (questionIds.length === 0) return { ok: false, reason: 'none' };
  const pages = planPaperPages({
    entries: analysis.entries,
    grid: 2,
    stems: true,
    rubrics: paperRubricInputs(analysis),
  });
  if (!pages.ok)
    return {
      ok: false,
      reason: 'too-many-pages',
      pageCount: pages.pageCount,
    };
  const picked = paperSelectedStudentIds(classes, rosters);
  const selections = rosters
    .filter((r) => picked[r.id])
    .map((roster) => ({
      roster,
      students: [...roster.students]
        .sort(compareLastFirst)
        .filter((s) => picked[roster.id].has(s.id)),
    }))
    .filter((s) => s.students.length > 0);
  const { batch, sheets } = planPaperBatch({
    batchId: input.batchId,
    quizId: quiz.id,
    selections,
    questionCount: 0,
    choiceCount: Math.max(2, analysis.sheetChoiceCount),
    spareCount: input.spareCount,
    includeKeySheet: false,
    questions: [],
    pageMaps: pages.pageMaps,
    createdAt: input.now,
  });
  return { ok: true, batch, sheets, questionIds };
}

export function hybridPrintJob(
  quiz: QuizData,
  batch: PaperBatch,
  sheets: readonly PaperSheetPlan[],
  writtenImages: Record<string, string> = {}
): PaperPrintJob {
  return {
    batchId: batch.id,
    quizTitle: quiz.title,
    questionCount: batch.questionCount,
    choiceCount: batch.choiceCount,
    sheets,
    ...(batch.pageMaps ? { pageMaps: batch.pageMaps } : {}),
    writtenTexts: Object.fromEntries(quiz.questions.map((q) => [q.id, q.text])),
    ...rubricsJobField(batch.pageMaps, (id) =>
      rubricOfQuestion(quiz.questions.find((q) => q.id === id))
    ),
    ...(Object.keys(writtenImages).length > 0 ? { writtenImages } : {}),
  };
}

export function hybridBoxImages(
  questions: readonly QuizQuestion[],
  questionIds: readonly string[]
): Map<string, PaperSheetStimulus> {
  const ids = new Set(questionIds);
  const out = new Map<string, PaperSheetStimulus>();
  for (const q of questions) {
    if (ids.has(q.id) && paperBoxStyleOf(q) === 'image' && q.paperBoxImage)
      out.set(q.id, q.paperBoxImage);
  }
  return out;
}
