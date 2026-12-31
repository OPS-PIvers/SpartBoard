import type { ClassRoster, PaperBatch, QuizData, Student } from '@/types';
import type { PaperQuizAnalysis, PaperSheetPlan } from './paperSheetPlan';
import { lastFirstOrUnnamed } from '@/functions/src/shared/studentName';
import {
  OWN_PAGE_TOP_MM,
  PROMPT_MAX_ROWS_WITH_STIMULUS,
  ROW_PITCH_MM,
  WRITTEN_BLOCK_GAP_MM,
  WRITTEN_HEADER_ROWS_WITH_STEM,
} from './paperSheetLayout';

export interface ReprintSeat {
  seat: number;
  student: Student;
}

export interface ReprintClass {
  roster: ClassRoster;
  seats: ReprintSeat[];
}

const STIMULUS_TOLERANCE_MM = 0.5;

export type ReprintBlocker = 'versions' | 'changed' | null;

const studentLabel = (s: Student): string => lastFirstOrUnnamed(s);

export function reprintClasses(
  batch: PaperBatch,
  rosters: readonly ClassRoster[]
): ReprintClass[] {
  const byId = new Map(rosters.map((r) => [r.id, r]));
  const out = new Map<string, ReprintClass>();
  const seats = Object.entries(batch.seats)
    .map(([seat, a]) => ({ seat: Number(seat), ...a }))
    .sort((a, b) => a.seat - b.seat);
  for (const { seat, rosterId, studentId } of seats) {
    const roster = byId.get(rosterId);
    const student = roster?.students.find((s) => s.id === studentId);
    if (!roster || !student) continue;
    const entry = out.get(rosterId) ?? { roster, seats: [] };
    entry.seats.push({ seat, student });
    out.set(rosterId, entry);
  }
  return [...out.values()];
}

export function reprintSheets(
  classes: readonly ReprintClass[],
  picked: ReadonlySet<number>
): PaperSheetPlan[] {
  return classes.flatMap(({ roster, seats }) =>
    seats
      .filter((s) => picked.has(s.seat))
      .map((s) => ({
        seat: s.seat,
        student: { rosterId: roster.id, studentId: s.student.id },
        displayName: studentLabel(s.student),
        className: roster.name,
        isKeySheet: false,
      }))
  );
}

const isStudentSubsetCopy = (batch: PaperBatch): boolean =>
  !!batch.printedGroup?.single &&
  batch.versions?.length === 1 &&
  Object.keys(batch.versions[0].swaps).length === 0;

export const batchPrintedGroups = (batch: PaperBatch): boolean =>
  (batch.pageMaps ?? []).some((m) =>
    m.items.some((i) => i.kind === 'mc' && !!i.group)
  );

export function reprintBlocker(
  batch: PaperBatch,
  analysis: Pick<PaperQuizAnalysis, 'rows'> &
    Partial<Pick<PaperQuizAnalysis, 'groups'>>,
  stimulusMm?: Readonly<Record<string, number>>,
  quizUpdatedAt?: number
): ReprintBlocker {
  if (batch.versions?.length && !isStudentSubsetCopy(batch)) return 'versions';
  const groups = analysis.groups ?? [];
  if (analysis.rows.length + groups.length !== batch.questionCount)
    return 'changed';
  const order = batch.choiceOrder;
  if (order && analysis.rows.some((r) => !order[r.questionId]))
    return 'changed';
  const printed = (batch.pageMaps ?? [])
    .flatMap((m) => m.items)
    .flatMap((i) => (i.kind === 'mc' ? [i] : []))
    .sort((a, b) => a.sheetRow - b.sheetRow);
  const groupIds = new Set(groups.map((g) => g.questionId));
  const plain = printed.filter((i) => !i.group);
  if (printed.some((i) => !!i.group && !groupIds.has(i.questionId)))
    return 'changed';
  if (plain.some((i, k) => analysis.rows[k]?.questionId !== i.questionId))
    return 'changed';
  const blocks = Object.entries(stimulusMm ?? {});
  if (batch.stimulusMm) {
    const saved = batch.stimulusMm;
    if (
      blocks.some(([id, mm]) => mm > (saved[id] ?? 0) + STIMULUS_TOLERANCE_MM)
    )
      return 'changed';
  } else if (
    quizUpdatedAt !== undefined &&
    quizUpdatedAt > batch.createdAt &&
    blocks.some(([, mm]) => mm > 0)
  )
    return 'changed';
  return null;
}

const savedHeaderRows = (batch: PaperBatch): Map<string, PaperHeader> => {
  const out = new Map<string, PaperHeader>();
  for (const item of (batch.pageMaps ?? []).flatMap((m) => m.items)) {
    if (item.kind !== 'written' || item.continued) continue;
    out.set(item.questionId, {
      rows: Math.round((item.headerMm.h + WRITTEN_BLOCK_GAP_MM) / ROW_PITCH_MM),
      ownPage: item.headerMm.y === OWN_PAGE_TOP_MM,
    });
  }
  return out;
};

interface PaperHeader {
  rows: number;
  ownPage: boolean;
}

export function reprintPromptBlocker(
  batch: PaperBatch,
  promptIds: ReadonlySet<string>,
  neededRows: Readonly<Record<string, number>>
): ReprintBlocker {
  for (const [id, saved] of savedHeaderRows(batch)) {
    const prompted = promptIds.has(id);
    if (prompted && !saved.ownPage) return 'changed';
    if (!prompted && saved.rows > WRITTEN_HEADER_ROWS_WITH_STEM)
      return 'changed';
    if (!prompted) continue;
    const needs = Math.min(
      Math.max(neededRows[id] ?? 0, WRITTEN_HEADER_ROWS_WITH_STEM),
      PROMPT_MAX_ROWS_WITH_STIMULUS
    );
    if (needs > saved.rows) return 'changed';
  }
  return null;
}

export function quizMissingPrintedQuestions(
  quiz: Pick<QuizData, 'questions'>,
  batches: readonly PaperBatch[]
): boolean {
  const have = new Set((quiz.questions ?? []).map((q) => q.id));
  return batches.some((b) => {
    const printed = new Set<string>([
      ...Object.keys(b.choiceOrder ?? {}),
      ...(b.pageMaps ?? []).flatMap((m) => m.items.map((i) => i.questionId)),
      ...(b.versions ?? []).flatMap((v) => v.servedQuestionIds),
    ]);
    return [...printed].some((id) => !have.has(id));
  });
}
