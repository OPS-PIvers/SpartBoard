/** Which bubble rows of a scanned sheet the teacher must settle before import. */

import type { QuizSessionSection } from '@/types';
import {
  isBlankAnswer,
  type AssembledSheet,
  type SheetAnswer,
} from './paperImportAssemble';
import { effectiveChooseCount, sectionOfQuestion } from './quizSections';

/** Why a row is listed for the teacher: the reader's doubt, or no mark found. */
export type RowCheck = 'multiple' | 'unclear' | 'blank';

const hasMark = (a: SheetAnswer): boolean =>
  a.choice !== null || !!a.marked?.length;

/** Questions a choose-N section no longer needs: the student already answered N of it. */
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
    const n = section.questionIds.filter((id) => answered.has(id)).length;
    if (n >= count) section.questionIds.forEach((id) => done.add(id));
  }
  return done;
}

/** The check a row still needs, or null once it is settled or needs none. */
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
  /** Null once the teacher settled the row; it stays listed so a pick never makes it vanish. */
  check: RowCheck | null;
  /** What the reader saw, for the row's label. */
  reason: RowCheck;
}

/**
 * Rows the review lists for one sheet: every doubt, every row read as blank
 * on a sheet with ink, and every row the teacher already settled. A blank
 * sheet imports nothing, and a choose-N section that is already met is skipped.
 */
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

/** Rows on sheets that will import and still wait on the teacher. */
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

/** The label a row keeps once settled. */
export const reasonOf = (a: SheetAnswer): RowCheck =>
  a.reason ?? rowCheckOf(a, false) ?? 'unclear';
