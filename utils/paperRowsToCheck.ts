import type { QuizSessionSection } from '@/types';
import {
  isBlankAnswer,
  type AssembledSheet,
  type SheetAnswer,
} from './paperImportAssemble';
import {
  effectiveChooseCount,
  sectionChoices,
  sectionOfQuestion,
} from './quizSections';

export type RowCheck = 'multiple' | 'unclear' | 'blank';

const hasMark = (a: SheetAnswer): boolean =>
  a.choice !== null || !!a.marked?.length;

function chooseNDone(
  sheet: AssembledSheet,
  rowIds: readonly string[],
  sections: readonly QuizSessionSection[] | undefined
): Set<string> {
  const answered = new Set([
    ...sheet.answers.flatMap((a) =>
      hasMark(a) && rowIds[a.question] ? [rowIds[a.question]] : []
    ),
    ...(sheet.written ?? []).flatMap((w) =>
      w.state === 'ink' ? [w.questionId] : []
    ),
  ]);
  const done = new Set<string>();
  for (const section of sections ?? []) {
    const count = effectiveChooseCount(section);
    if (count === undefined) continue;
    const n = sectionChoices(section).filter((ids) =>
      ids.some((id) => answered.has(id))
    ).length;
    if (n >= count) section.questionIds.forEach((id) => done.add(id));
  }
  return done;
}

export function rowCheckOf(
  a: SheetAnswer,
  skipBlank: boolean
): RowCheck | null {
  if (a.reviewed === true) return null;
  if (a.doubt) return a.doubt;
  if (a.reviewed === false) return hasMark(a) ? 'unclear' : 'blank';
  return !skipBlank && isBlankAnswer(a) ? 'blank' : null;
}

export interface ReviewRow {
  answer: SheetAnswer;
  check: RowCheck | null;
  reason: RowCheck;
}

export function reviewRowsOf(
  sheet: AssembledSheet,
  rowIds: readonly string[],
  sections?: readonly QuizSessionSection[]
): ReviewRow[] {
  if (sheet.kind === 'key' || sheet.isBlank) return [];
  const done = chooseNDone(sheet, rowIds, sections);
  return sheet.answers.flatMap((a): ReviewRow[] => {
    const id = rowIds[a.question];
    const inSection = !!id && !!sectionOfQuestion(sections, id);
    const skipBlank = inSection && done.has(id);
    const check = rowCheckOf(a, skipBlank);
    if (check) return [{ answer: a, check, reason: a.reason ?? check }];
    if (a.reviewed === true && a.reason) {
      return [{ answer: a, check: null, reason: a.reason }];
    }
    return [];
  });
}

export function rowsToCheckCount(
  sheets: readonly AssembledSheet[],
  imports: (sheet: AssembledSheet) => boolean,
  rowIds: readonly string[],
  sections?: readonly QuizSessionSection[]
): number {
  return sheets.reduce(
    (n, s) =>
      imports(s)
        ? n + reviewRowsOf(s, rowIds, sections).filter((r) => r.check).length
        : n,
    0
  );
}

export const reasonOf = (a: SheetAnswer): RowCheck =>
  a.reason ?? rowCheckOf(a, false) ?? 'unclear';
