import { formatCategorizeAnswer } from '@/utils/quizAnswerDisplay';
import { formatScore } from '@/utils/formatScore';
import { questionPartLabels, questionRef } from '@/utils/quizPartGroups';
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
import { NOT_CHOSEN, SECTION_SCORING, isFreeResponseType } from '@/types';
import type { QuizSessionSection, SectionScoring } from '@/types';
import {
  sectionSubtotals,
  sectionSubtotalScore,
  sectionSubtotalTitles,
} from '@/utils/quizSectionSubtotals';
import { hasTeacherScoredEntry } from '@/utils/quizTeacherScored';
import { awardFor, isNotScoredFor } from '@/utils/quizSectionScoring';
import { richTextToPlainText } from '@/utils/richTextPlainText';
import { resolvePinName } from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { logError } from '@/utils/logError';
import { compareNameText, lastFirst } from '@/functions/src/shared/studentName';
import { hasStaffRows, staffDisplayName } from '@/utils/staffAudience';
import { formatTabAwayTotal } from '@/utils/tabExits';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';
import { displayFibAnswer } from '@/utils/quizFibBlanks';
import {
  describePictureLabels,
  imageOnlyPictures,
} from '@/utils/quizAnswerImages';

const isUnnamedExportStudent = (name: string): boolean =>
  name === 'Student' || name.startsWith('Student (PIN: ');

export function compareExportRowsByStudent(a: string[], b: string[]): number {
  const an = a[3] ?? '';
  const bn = b[3] ?? '';
  return (
    Number(isUnnamedExportStudent(an)) - Number(isUnnamedExportStudent(bn)) ||
    compareNameText(an, bn)
  );
}

export const lastFirstName = (
  name: { givenName?: string; familyName?: string } | undefined
): string => lastFirst(name);

export function formatExportPoints(points: number): string {
  return formatScore(points);
}

export interface ExportableResponse extends StaffResponseFields {
  pin?: string;
  studentUid: string;
  classPeriod?: string;
  joinedAt?: number;
  answers: {
    questionId: string;
    answer: string;
    takeIndex?: number;
    answeredAt?: number;
    unresponded?: UnrespondedReason;
  }[];
  status: string;
  submittedAt: number | null;
  tabSwitchWarnings?: number;
  tabExits?: TabExit[];
  grading?: {
    [questionId: string]: {
      rubricScores?: WrittenAnswerRubricScore[];
      excused?: boolean;
    };
  };
  servedQuestionIds?: string[];
  [NOT_CHOSEN]?: string[];
  [SECTION_SCORING]?: SectionScoring;
}

export interface ExportableQuestion {
  id: string;
  text: string;
  partGroup?: string;
  type?: string;
  teacherScored?: boolean;
  points?: number;
  rubricSnapshot?: Rubric;
  modifiedRubricSnapshot?: Rubric;
  modifiedLevel2?: { rubricSnapshot?: Rubric };
}

export interface BuildResultsSheetDataOptions<
  Q extends ExportableQuestion = ExportableQuestion,
  R extends ExportableResponse = ExportableResponse,
> {
  pinToName?: Record<string, string>;
  byStudentUid?: Map<string, { givenName: string; familyName: string }>;
  teacherName?: string;
  formatAnswer?: (question: Q, answer: R['answers'][number]) => string;
  timeAway?: boolean;
  notAskedQuestionIds?: string[];
  paperWrittenQuestionIds?: readonly string[];
  extraColumn?: { header: string; cell: (response: R) => string };
  attemptColumn?: { header: string; cell: (response: R) => string };
  sections?: readonly QuizSessionSection[];
}

const MAX_ANSWER_CELL_CHARS = 49_000;

export function answerColumnHeader(n: number): string {
  return `Q${n} Answer`;
}

export function headersHaveAnswerColumns(headers: string[]): boolean {
  return headers.some((h) => /^Q\d+ Answer$/.test(h));
}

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
  } else if (raw && question.type === 'Categorize') {
    text = formatCategorizeAnswer(raw);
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

export function formatQuizAnswerExport(
  question: Parameters<typeof imageOnlyPictures>[0],
  answer: Parameters<typeof formatQuizAnswerText>[1]
): string {
  return describePictureLabels(
    formatQuizAnswerPlain(question, answer),
    imageOnlyPictures(question)
  );
}

export function buildResultsSheetData<
  Q extends ExportableQuestion,
  R extends ExportableResponse,
>(
  responses: R[],
  questions: Q[],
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

  const seenQuestionIds = new Set<string>();
  questions = questions.filter((q) => {
    if (seenQuestionIds.has(q.id)) return false;
    seenQuestionIds.add(q.id);
    return true;
  });

  let unresolvedAnonymousCount = 0;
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

  const rowMaxPoints = (r: R): number => {
    const served =
      r.servedQuestionIds && r.servedQuestionIds.length > 0
        ? new Set(r.servedQuestionIds)
        : null;
    return questions.reduce((sum, q) => {
      if (served && !served.has(q.id)) return sum;
      if (r[NOT_CHOSEN]?.includes(q.id) || notAsked.has(q.id)) return sum;
      return r.grading?.[q.id]?.excused ? sum : sum + (q.points ?? 1);
    }, awardFor(r));
  };

  const rubricQuestionIds = new Set(
    questions.filter((q) => q.rubricSnapshot).map((q) => q.id)
  );

  const partLabels = questionPartLabels(questions);
  const sectionColumns = sectionSubtotalTitles(
    options?.sections,
    questions.map((q) => q.id)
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
        `${questionRef(i + 1, partLabels.get(q.id))} (${q.points ?? 1}pt): ${plainPromptText(q.text).substring(0, 40)}`,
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
    ...sectionColumns.map((s) => `Section: ${s.title}`),
    ...(options?.extraColumn ? [options.extraColumn.header] : []),
  ];

  const dataRows = responses.map((r) => {
    const submitted = r.submittedAt
      ? new Date(r.submittedAt).toLocaleString()
      : '';
    const warnings = r.tabSwitchWarnings?.toString() ?? '0';
    const answerMap = selectRepresentativeAnswers(r.answers ?? []);
    const grades = new Map<string, ReturnType<typeof gradeFn>>();
    for (const q of questions) {
      const ans = answerMap.get(q.id);
      if ((!ans || ans.unresponded) && !hasTeacherScoredEntry(q, r)) continue;
      if (r[NOT_CHOSEN]?.includes(q.id) || notAsked.has(q.id)) continue;
      grades.set(q.id, gradeFn(q, ans?.answer ?? '', r));
    }
    const answerCols = questions.flatMap((q) => {
      const grade = grades.get(q.id);
      const baseCell = isNotScoredFor(r, q.id)
        ? 'Not scored'
        : r[NOT_CHOSEN]?.includes(q.id)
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

    const isAwaiting = (q: (typeof questions)[number]) =>
      grades.get(q.id)?.state === 'awaiting-grade' ||
      (paperWritten.has(q.id) &&
        !answerMap.has(q.id) &&
        !r.grading?.[q.id] &&
        !r[NOT_CHOSEN]?.includes(q.id) &&
        !notAsked.has(q.id) &&
        !(
          (r.servedQuestionIds?.length ?? 0) > 0 &&
          !r.servedQuestionIds?.includes(q.id)
        ));
    const awaitingGrade = questions.some(isAwaiting);
    const earnedPoints = questions.reduce((sum, q) => {
      const grade = grades.get(q.id);
      return grade && !isAwaiting(q) ? sum + grade.pointsEarned : sum;
    }, awardFor(r));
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
        : gradedMax > (awaitingGrade ? awardFor(r) : 0)
          ? `${Math.round((earnedPoints / rowMax) * 100)}%${awaitingGrade ? ' (provisional)' : ''}`
          : awaitingGrade
            ? 'Ungraded'
            : '';
    const served = r.servedQuestionIds?.length ? r.servedQuestionIds : null;
    const subtotals =
      sectionColumns.length > 0
        ? sectionSubtotals(
            options?.sections,
            questions
              .filter((q) => !served || served.includes(q.id))
              .map((q) => ({
                questionId: q.id,
                earned: grades.get(q.id)?.pointsEarned ?? 0,
                max:
                  r[NOT_CHOSEN]?.includes(q.id) ||
                  notAsked.has(q.id) ||
                  r.grading?.[q.id]?.excused
                    ? 0
                    : (q.points ?? 1),
                ungraded: isAwaiting(q),
              })),
            r.status === 'completed'
          )
        : [];
    const subtotalById = new Map(subtotals.map((s) => [s.id, s]));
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
      ...sectionColumns.map(({ id }) => {
        const own = subtotalById.get(id);
        return own ? sectionSubtotalScore(own) : '';
      }),
      ...(options?.extraColumn ? [options.extraColumn.cell(r)] : []),
    ];
  });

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

export const formatQuizAnswerPlain: typeof formatQuizAnswerText = (...args) =>
  plainMathText(formatQuizAnswerText(...args)).replace(/[⟦⟧]/g, '');
