/**
 * Shared results-sheet export primitives.
 *
 * Originally lived as `private buildResultsSheetData` on `QuizDriveService`.
 * PR3b lifts it here so Video Activity (and any future Quiz-style widget)
 * can produce the same column shape without duplicating the loop. The
 * grader is injected as a callback so each widget passes its own —
 * Quiz uses `gradeAnswer`, VA uses `gradeVideoActivityAnswer` (which
 * handles MA/FIB-variants that the Quiz grader has no case for).
 *
 * The shape is intentionally minimal: just the fields the column layout
 * reads. Quiz passes its `QuizResponse` / `QuizQuestion` directly (they
 * fit). VA wraps its `VideoActivityResponse` to map `completedAt` →
 * `submittedAt` + derive a `status` string.
 */

import { formatScore } from '@/utils/formatScore';
import { plainMathText, plainPromptText } from '@/utils/promptMath';
import type {
  StaffResponseFields,
  GradeResult,
  QuizQuestion,
  QuizResponseAnswer,
  Rubric,
  TabExit,
  UnrespondedReason,
  WrittenAnswerRubricScore,
} from '@/types';
import { NOT_CHOSEN, isFreeResponseType } from '@/types';
import { richTextToPlainText } from '@/utils/richTextPlainText';
import { resolvePinName } from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { logError } from '@/utils/logError';
import { compareNameText, lastFirst } from '@/utils/studentName';
import { hasStaffRows, staffDisplayName } from '@/utils/staffAudience';
import { formatTabAwayTotal } from '@/utils/tabExits';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';
import { displayFibAnswer } from '@/utils/quizFibBlanks';
import {
  describePictureLabels,
  imageOnlyPictures,
} from '@/utils/quizAnswerImages';

/** The fallback labels `buildResultsSheetData` writes when no name resolves. */
const isUnnamedExportStudent = (name: string): boolean =>
  name === 'Student' || name.startsWith('Student (PIN: ');

/** Sheet row order by the Student column (index 3): last name order, unnamed rows last. */
export function compareExportRowsByStudent(a: string[], b: string[]): number {
  const an = a[3] ?? '';
  const bn = b[3] ?? '';
  return (
    Number(isUnnamedExportStudent(an)) - Number(isUnnamedExportStudent(bn)) ||
    compareNameText(an, bn)
  );
}

/** Gradebook order for exports: "Last, First", or whichever name exists. */
export const lastFirstName = (
  name: { givenName?: string; familyName?: string } | undefined
): string => lastFirst(name);

/**
 * Format a points value for export. Whole numbers stay as integers;
 * fractional partial-credit values render with up to 2 decimals.
 */
export function formatExportPoints(points: number): string {
  return formatScore(points);
}

/** Minimum response shape the export reads. */
export interface ExportableResponse extends StaffResponseFields {
  pin?: string;
  studentUid: string;
  classPeriod?: string;
  /** Join time; a retired roster PIN names its student only on earlier joins. */
  joinedAt?: number;
  answers: {
    questionId: string;
    answer: string;
    /** Dedup tiebreak input; entries without it sort as 0. */
    takeIndex?: number;
    /** Dedup tiebreak input when `takeIndex` ties. */
    answeredAt?: number;
    /** Present means the student did not respond; absent on VA responses. */
    unresponded?: UnrespondedReason;
  }[];
  /** 'completed' | 'in-progress' | other widget-specific status string. */
  status: string;
  /**
   * When the response was finalized. VA's `completedAt` and Quiz's
   * `submittedAt` both fit; the export displays it verbatim.
   */
  submittedAt: number | null;
  tabSwitchWarnings?: number;
  tabExits?: TabExit[];
  /** Per-question manual grades; read for rubric score export columns. */
  grading?: {
    [questionId: string]: {
      rubricScores?: WrittenAnswerRubricScore[];
      /** Excused: terminal, and out of THIS student's denominator. */
      excused?: boolean;
    };
  };
  /** Served-subset snapshot (Quiz); questions outside it leave this row's denominator. */
  servedQuestionIds?: string[];
  /** Questions left out of a choose-N section (Quiz); out of the denominator, shown as "Not chosen". */
  [NOT_CHOSEN]?: string[];
}

/** Minimum question shape the export reads. */
export interface ExportableQuestion {
  id: string;
  text: string;
  points?: number;
  /** When present, emits per-criterion rubric columns (see buildResultsSheetData). */
  rubricSnapshot?: Rubric;
  /** Free response: the modification group's rubric, exported in its own columns. */
  modifiedRubricSnapshot?: Rubric;
  /** Free response: Level 2's own rubric, exported in its own columns. */
  modifiedLevel2?: { rubricSnapshot?: Rubric };
}

export interface BuildResultsSheetDataOptions<
  Q extends ExportableQuestion = ExportableQuestion,
  R extends ExportableResponse = ExportableResponse,
> {
  /** PIN → roster student name lookup. Per-period when keyed. */
  pinToName?: Record<string, string>;
  /** SSO uid → resolved ClassLink name. Wins over `pinToName` when present. */
  byStudentUid?: Map<string, { givenName: string; familyName: string }>;
  /** Teacher display name for the "Teacher" column. */
  teacherName?: string;
  /** When present, adds a "Qn Answer" column after each points column. */
  formatAnswer?: (question: Q, answer: R['answers'][number]) => string;
  /** Adds "Time Away" after "Warnings". Solo sheets only: PLC sheets are read by column position. */
  timeAway?: boolean;
  /** Live video activity: questions the class was never asked; "Not asked" cells, out of every row's max. */
  notAskedQuestionIds?: string[];
  /** Hybrid paper quiz: an unscanned written answer is ungraded, so it leaves the row totals. */
  paperWrittenQuestionIds?: readonly string[];
  /** Appends one column after the question columns, filled per response before rows are sorted. */
  extraColumn?: { header: string; cell: (response: R) => string };
  /** Adds one column after "PIN" (quiz attempt history). */
  attemptColumn?: { header: string; cell: (response: R) => string };
}

/** Sheets rejects any cell over 50,000 characters. */
const MAX_ANSWER_CELL_CHARS = 49_000;

/** Header of the answer-text column for 1-based question number `n`. */
export function answerColumnHeader(n: number): string {
  return `Q${n} Answer`;
}

/** True when a results-sheet header row carries answer-text columns. */
export function headersHaveAnswerColumns(headers: string[]): boolean {
  return headers.some((h) => /^Q\d+ Answer$/.test(h));
}

/** Readable answer text for a quiz answer; Matching/Ordering/MA unpacked from their pipe encoding. */
export function formatQuizAnswerText(
  question: Pick<QuizQuestion, 'type'>,
  answer: Pick<
    QuizResponseAnswer,
    'answer' | 'artifacts' | 'unresponded' | 'paperTranscript'
  >
): string {
  if (answer.unresponded) return '';
  if (answer.paperTranscript === 'pending' && !answer.answer?.trim()) {
    return '(transcribing)';
  }
  if (answer.paperTranscript === 'image' && !answer.answer?.trim()) {
    return '(handwritten)';
  }
  const raw = answer.answer ?? '';
  let text = raw;
  if (raw && question.type === 'Matching') {
    text = raw
      .split('|')
      .map((pair) => {
        const sep = pair.indexOf(':');
        return sep < 0
          ? pair
          : `${pair.slice(0, sep)} → ${pair.slice(sep + 1)}`;
      })
      .join('; ');
  } else if (raw && question.type === 'Ordering') {
    text = raw
      .split('|')
      .map((item, i) => `${i + 1}. ${item}`)
      .join('; ');
  } else if (raw && question.type === 'MA') {
    text = raw.split('|').filter(Boolean).join('; ');
  } else if (raw && question.type === 'FIB') {
    text = displayFibAnswer(raw);
  } else if (raw && isFreeResponseType(question.type)) {
    text = richTextToPlainText(raw);
  }
  const parts = [text.trim()];
  for (const art of answer.artifacts ?? []) {
    if (art.kind === 'text') parts.push(art.text?.trim() ?? '');
    // Handwriting crops stay in the teacher's own views; the transcript is `answer`.
    else if (art.kind === 'handwriting') continue;
    else parts.push(`[${art.kind}]`);
  }
  const joined = parts.filter(Boolean).join(' ');
  return joined.length > MAX_ANSWER_CELL_CHARS
    ? `${joined.slice(0, MAX_ANSWER_CELL_CHARS)}…`
    : joined;
}

/** Export cell text: `formatQuizAnswerText` with each picture-only label followed by its description. */
export function formatQuizAnswerExport(
  question: Parameters<typeof imageOnlyPictures>[0],
  answer: Parameters<typeof formatQuizAnswerText>[1]
): string {
  return describePictureLabels(
    formatQuizAnswerPlain(question, answer),
    imageOnlyPictures(question)
  );
}

/**
 * Build headers + data rows for a results sheet export. Side-effect free.
 * The grader callback is widget-specific so MA/FIB-variant grading works
 * for VA, and Matching/Ordering partial credit works for Quiz.
 */
export function buildResultsSheetData<
  Q extends ExportableQuestion,
  R extends ExportableResponse,
>(
  responses: R[],
  questions: Q[],
  /**
   * Per-row grader. Receives the response as the optional third argument so
   * widget-specific graders that need per-response state (e.g. Quiz's manual
   * grades for `short`/`essay` questions, read from
   * `response.grading[questionId]`) can plumb it through. Auto-grading
   * widgets (or VA's grader) can ignore it.
   */
  gradeFn: (question: Q, studentAnswer: string, response?: R) => GradeResult,
  options?: BuildResultsSheetDataOptions<Q, R>
): { headers: string[]; dataRows: string[][] } {
  const pinToName = options?.pinToName ?? {};
  const byStudentUid = options?.byStudentUid;
  const teacherName =
    (options?.teacherName?.trim() ? options.teacherName.trim() : null) ??
    'Unknown Teacher';
  const timestamp = new Date().toISOString();
  const formatAnswer = options?.formatAnswer;
  const notAsked = new Set(options?.notAskedQuestionIds ?? []);
  const paperWritten = new Set(options?.paperWrittenQuestionIds ?? []);

  // Deduplicate questions by id before all downstream point math. Drive-
  // sync duplication and arrayUnion races on the template doc can leave
  // the same question id present multiple times in `questions`; without
  // this fence the maxPoints denominator AND the earnedPoints numerator
  // both inflate by the duplication factor. Mirrors the seen-set fix
  // PR #1728 applied to `computeVideoActivityScorePct` — the export
  // path had the same bug, undetected because no test exercised it.
  const seenQuestionIds = new Set<string>();
  questions = questions.filter((q) => {
    if (seenQuestionIds.has(q.id)) return false;
    seenQuestionIds.add(q.id);
    return true;
  });

  // Counts rows that resolved to neither a pseudonym map entry nor a PIN
  // — i.e. an SSO joiner whose ClassLink lookup didn't return a name, OR
  // a truly anonymous response missing both `studentUid` resolution and a
  // PIN. Both cases hit the generic 'Student' label. Logged once per
  // export below so a regression is visible in ops triage.
  let unresolvedAnonymousCount = 0;
  // Staff-audience rows add an Email column; student exports keep their columns.
  const staffRows = hasStaffRows(responses);
  const resolveStudent = (r: R): string => {
    if (r.staffEmail) return staffDisplayName(r) ?? r.staffEmail;
    const sso = lastFirstName(byStudentUid?.get(r.studentUid));
    if (sso) return sso;
    if (r.pin) {
      const name = resolvePinName(pinToName, r.classPeriod, r.pin, r.joinedAt);
      return name ?? `Student (PIN: ${r.pin})`;
    }
    unresolvedAnonymousCount++;
    return 'Student';
  };

  // Per-row, because an excused question leaves only that student's total.
  const rowMaxPoints = (r: R): number => {
    const served =
      r.servedQuestionIds && r.servedQuestionIds.length > 0
        ? new Set(r.servedQuestionIds)
        : null;
    return questions.reduce((sum, q) => {
      if (served && !served.has(q.id)) return sum;
      if (r[NOT_CHOSEN]?.includes(q.id) || notAsked.has(q.id)) return sum;
      return r.grading?.[q.id]?.excused ? sum : sum + (q.points ?? 1);
    }, 0);
  };

  // Gated on the quiz definition alone: any question carrying a snapshot
  // always emits its criterion columns, ungraded responses render empty
  // cells. Gating on scores would make the header non-deterministic between
  // a pre-grading and a post-grading export of the same quiz, and the PLC
  // shared-sheet append guard rejects a schema change.
  const rubricQuestionIds = new Set(
    questions.filter((q) => q.rubricSnapshot).map((q) => q.id)
  );

  const headers = [
    'Timestamp',
    'Teacher',
    'Class Period',
    'Student',
    ...(staffRows ? ['Email'] : []),
    'PIN',
    ...(options?.attemptColumn ? [options.attemptColumn.header] : []),
    'Status',
    'Score (%)',
    'Points Earned',
    'Max Points',
    'Warnings',
    ...(options?.timeAway ? ['Time Away'] : []),
    'Submitted At',
    ...questions.flatMap((q, i) => {
      const cols = [
        `Q${i + 1} (${q.points ?? 1}pt): ${plainPromptText(q.text).substring(0, 40)}`,
      ];
      if (formatAnswer) cols.push(answerColumnHeader(i + 1));
      if (rubricQuestionIds.has(q.id) && q.rubricSnapshot) {
        for (const c of q.rubricSnapshot.criteria) {
          cols.push(`Q${i + 1} Rubric - ${c.name}`);
          cols.push(`Q${i + 1} Rubric - ${c.name} Points`);
        }
      }
      if (rubricQuestionIds.has(q.id) && q.modifiedRubricSnapshot) {
        for (const c of q.modifiedRubricSnapshot.criteria) {
          cols.push(`Q${i + 1} Modified rubric - ${c.name}`);
          cols.push(`Q${i + 1} Modified rubric - ${c.name} Points`);
        }
      }
      if (rubricQuestionIds.has(q.id) && q.modifiedLevel2?.rubricSnapshot) {
        for (const c of q.modifiedLevel2.rubricSnapshot.criteria) {
          cols.push(`Q${i + 1} Level 2 rubric - ${c.name}`);
          cols.push(`Q${i + 1} Level 2 rubric - ${c.name} Points`);
        }
      }
      return cols;
    }),
    ...(options?.extraColumn ? [options.extraColumn.header] : []),
  ];

  const dataRows = responses.map((r) => {
    const submitted = r.submittedAt
      ? new Date(r.submittedAt).toLocaleString()
      : '';
    const warnings = r.tabSwitchWarnings?.toString() ?? '0';
    // Dedup by questionId via the take/answeredAt tiebreak shared with scoring.
    const answerMap = selectRepresentativeAnswers(r.answers ?? []);
    // Grade once per question per response, cached by question id. The
    // previous shape called `gradeFn` twice (once for the answer column,
    // once for the row sum) which doubled normalization/regex work on
    // exports and is wasted effort even for cheap graders.
    const grades = new Map<string, ReturnType<typeof gradeFn>>();
    for (const q of questions) {
      const ans = answerMap.get(q.id);
      if (!ans || ans.unresponded) continue; // absent OR unresponded === no cell
      if (r[NOT_CHOSEN]?.includes(q.id) || notAsked.has(q.id)) continue;
      grades.set(q.id, gradeFn(q, ans.answer, r));
    }
    // An `awaiting-grade` slot's 0 is a placeholder, not a score. Render the
    // cell as "Ungraded" (distinct from an unanswered question's blank) and
    // flag the row total as provisional: it leaves the ungraded slot out.
    const answerCols = questions.flatMap((q) => {
      const grade = grades.get(q.id);
      const baseCell = r[NOT_CHOSEN]?.includes(q.id)
        ? 'Not chosen'
        : notAsked.has(q.id)
          ? 'Not asked'
          : !grade
            ? ''
            : grade.state === 'awaiting-grade'
              ? 'Ungraded'
              : formatExportPoints(grade.pointsEarned);
      const cols = [baseCell];
      if (formatAnswer) {
        const ans = answerMap.get(q.id);
        cols.push(
          ans && !ans.unresponded && !notAsked.has(q.id)
            ? formatAnswer(q, ans)
            : ''
        );
      }
      if (rubricQuestionIds.has(q.id) && q.rubricSnapshot) {
        const scores = r.grading?.[q.id]?.rubricScores ?? [];
        const scoreMap = new Map<string, (typeof scores)[number]>();
        for (const s of scores) {
          if (!scoreMap.has(s.criterionId)) {
            scoreMap.set(s.criterionId, s);
          }
        }
        const criteria = [
          ...q.rubricSnapshot.criteria,
          ...(q.modifiedRubricSnapshot?.criteria ?? []),
          ...(q.modifiedLevel2?.rubricSnapshot?.criteria ?? []),
        ];
        for (const c of criteria) {
          const score = scoreMap.get(c.id);
          if (!score) {
            cols.push('', '');
            continue;
          }
          const level = c.levels.find((l) => l.id === score.levelId);
          cols.push(level?.label ?? '', formatExportPoints(score.points));
        }
      }
      return cols;
    });

    // Ungraded answers count as 0 of the full total until graded, like every results view.
    const isAwaiting = (q: (typeof questions)[number]) =>
      grades.get(q.id)?.state === 'awaiting-grade' ||
      (paperWritten.has(q.id) &&
        !answerMap.has(q.id) &&
        !r.grading?.[q.id] &&
        !r[NOT_CHOSEN]?.includes(q.id) &&
        !notAsked.has(q.id) &&
        // A question this student was never served isn't in rowMaxPoints already.
        !(
          (r.servedQuestionIds?.length ?? 0) > 0 &&
          !r.servedQuestionIds?.includes(q.id)
        ));
    const awaitingGrade = questions.some(isAwaiting);
    const earnedPoints = questions.reduce((sum, q) => {
      const grade = grades.get(q.id);
      return grade && !isAwaiting(q) ? sum + grade.pointsEarned : sum;
    }, 0);
    const rowMax = rowMaxPoints(r);
    const gradedMax =
      rowMax -
      questions.reduce(
        (sum, q) =>
          isAwaiting(q) && !r.grading?.[q.id]?.excused
            ? sum + (q.points ?? 1)
            : sum,
        0
      );
    const scoreDisplay =
      r.status !== 'completed'
        ? ''
        : gradedMax > 0
          ? `${Math.round((earnedPoints / rowMax) * 100)}%${awaitingGrade ? ' (provisional)' : ''}`
          : awaitingGrade
            ? 'Ungraded'
            : '';
    return [
      timestamp,
      teacherName,
      r.classPeriod ?? '',
      resolveStudent(r),
      ...(staffRows ? [r.staffEmail ?? ''] : []),
      r.pin ?? '',
      ...(options?.attemptColumn ? [options.attemptColumn.cell(r)] : []),
      r.status,
      scoreDisplay,
      formatExportPoints(earnedPoints),
      String(rowMax),
      warnings,
      ...(options?.timeAway ? [formatTabAwayTotal(r.tabExits)] : []),
      submitted,
      ...answerCols,
      ...(options?.extraColumn ? [options.extraColumn.cell(r)] : []),
    ];
  });

  // Stable sort by last name, as gradebooks list students.
  dataRows.sort(compareExportRowsByStudent);

  if (unresolvedAnonymousCount > 0) {
    logError(
      'assignmentExportShared.buildResultsSheetData',
      new Error(
        `${unresolvedAnonymousCount} response(s) exported with generic 'Student' label (no resolvable identity)`
      ),
      {
        unresolvedCount: unresolvedAnonymousCount,
        totalRows: dataRows.length,
        byStudentUidSize: byStudentUid?.size ?? 0,
      }
    );
  }

  return { headers, dataRows };
}

/** `formatQuizAnswerText` with equations as their plain math, for CSV and Sheets cells. */
export const formatQuizAnswerPlain: typeof formatQuizAnswerText = (...args) =>
  plainMathText(formatQuizAnswerText(...args)).replace(/[⟦⟧]/g, '');
