import type {
  PaperBatch,
  PaperPendingReview,
  PaperPendingSheet,
  PaperSeatAssignment,
  QuestionTargetTag,
  QuizData,
} from '@/types';
import type {
  AssembledSheet,
  AssembleResult,
  SheetAnswer,
} from './paperImportAssemble';
import { isPaperKeySeat } from './paperSheetPlan';
import { mcItemsOf } from './paperPageMap';

export interface ReviewState {
  assembled: AssembleResult;
  assignmentId: string;
  key: Record<string, number | null>;
  keyConfirmed: boolean;
  spareAssignments: Record<number, PaperSeatAssignment>;
  targets: Record<string, QuestionTargetTag[]>;
}

const NO_CROP = { x: 0, y: 0, w: 0, h: 0 };

const compactSheet = (sheet: AssembledSheet): PaperPendingSheet => ({
  seat: sheet.seat,
  kind: sheet.kind,
  student: sheet.student,
  answers: sheet.answers.map((a) => ({
    question: a.question,
    choice: a.choice,
    ...(a.marked?.length ? { marked: a.marked } : {}),
    ...(a.doubt ? { doubt: a.doubt } : {}),
    ...(a.reviewed !== undefined ? { reviewed: a.reviewed } : {}),
    ...(a.reason ? { reason: a.reason } : {}),
  })),
  pagesSeen: sheet.pagesSeen,
  missingPages: sheet.missingPages,
  isBlank: sheet.isBlank,
  flags: sheet.flags,
});

const expandSheet = (sheet: PaperPendingSheet): AssembledSheet => ({
  seat: sheet.seat,
  kind: sheet.kind,
  student: sheet.student,
  answers: sheet.answers.map((a): SheetAnswer => ({
    question: a.question,
    choice: a.choice,
    ...(a.marked?.length ? { marked: a.marked } : {}),
    ...(a.doubt ? { doubt: a.doubt } : {}),
    ...(a.reviewed !== undefined ? { reviewed: a.reviewed } : {}),
    ...(a.reason ? { reason: a.reason } : {}),
    fills: [],
    crop: NO_CROP,
    scanIndex: -1,
  })),
  pagesSeen: sheet.pagesSeen,
  missingPages: sheet.missingPages,
  isBlank: sheet.isBlank,
  flags: sheet.flags,
});

export function toPendingReview(
  state: ReviewState,
  savedAt: number
): PaperPendingReview {
  return {
    savedAt,
    assignmentId: state.assignmentId,
    sheets: state.assembled.sheets.map(compactSheet),
    keySheet: state.assembled.keySheet
      ? compactSheet(state.assembled.keySheet)
      : null,
    unreadablePages: state.assembled.unreadablePages,
    foreignPages: state.assembled.foreignPages,
    unknownPages: state.assembled.unknownPages,
    key: state.key,
    keyConfirmed: state.keyConfirmed,
    spareAssignments: state.spareAssignments,
    targets: state.targets,
  };
}

export function fromPendingReview(review: PaperPendingReview): ReviewState {
  return {
    assembled: {
      sheets: review.sheets.map(expandSheet),
      keySheet: review.keySheet ? expandSheet(review.keySheet) : null,
      unreadablePages: review.unreadablePages,
      foreignPages: review.foreignPages,
      unknownPages: review.unknownPages,
    },
    assignmentId: review.assignmentId,
    key: review.key,
    keyConfirmed: review.keyConfirmed,
    spareAssignments: review.spareAssignments,
    targets: review.targets,
  };
}

export function targetsFromQuiz(
  quiz: QuizData
): Record<string, QuestionTargetTag[]> {
  const out: Record<string, QuestionTargetTag[]> = {};
  for (const q of quiz.questions) {
    if (q.targets && q.targets.length > 0) out[q.id] = q.targets;
  }
  return out;
}

const sameTags = (a: QuestionTargetTag[], b: QuestionTargetTag[]) =>
  a.length === b.length &&
  a.every((t, i) => t.id === b[i]?.id && t.label === b[i]?.label);

export function applyTargetsToQuiz(
  quiz: QuizData,
  targets: Readonly<Record<string, QuestionTargetTag[]>>,
  now: number
): QuizData {
  let changed = false;
  const questions = quiz.questions.map((q) => {
    const next = targets[q.id] ?? [];
    const prev = q.targets ?? [];
    if (sameTags(prev, next)) return q;
    changed = true;
    const { targets: _drop, ...rest } = q;
    void _drop;
    return next.length > 0 ? { ...rest, targets: next } : rest;
  });
  return changed ? { ...quiz, questions, updatedAt: now } : quiz;
}

function printedRowCount(batch: PaperBatch): number {
  if (!batch.pageMaps?.length) return batch.questionCount;
  const rows = batch.pageMaps.flatMap(mcItemsOf).map((i) => i.sheetRow + 1);
  return Math.max(batch.questionCount, ...rows);
}

export function pendingReviewMatches(
  batch: PaperBatch,
  review: PaperPendingReview
): boolean {
  const sheets = [
    ...review.sheets,
    ...(review.keySheet ? [review.keySheet] : []),
  ];
  const rowCount = printedRowCount(batch);
  return sheets.every(
    (s) =>
      s.answers.every((a) => a.question < rowCount) &&
      (batch.seats[s.seat] !== undefined ||
        batch.spareSeats.includes(s.seat) ||
        isPaperKeySeat(batch, s.seat))
  );
}
