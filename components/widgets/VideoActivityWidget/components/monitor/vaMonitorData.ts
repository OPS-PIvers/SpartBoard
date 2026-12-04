// Pure helpers for the Video Activity monitor.

import type { VideoActivityQuestion, VideoActivityResponse } from '@/types';
import type { BucketKey } from '@/components/widgets/QuizWidget/components/monitor/StatusBuckets';
import type {
  MonitorFilterBy,
  MonitorSortBy,
  SortableStudent,
} from '@/components/widgets/QuizWidget/components/monitor/monitorUtils';
import {
  compareStudents,
  matchesFilter,
} from '@/components/widgets/QuizWidget/components/monitor/monitorUtils';
import {
  canScoreVideoActivityResponse,
  computeVideoActivityScorePct,
  computeVideoActivityScoreParts,
  hasNoMarkedVideoActivityScore,
  isVideoActivityResponseAwaitingGrade,
  firstVaAnswers,
  gradeVideoActivityAnswer,
  liveScoredResponse,
} from '@/utils/videoActivityGrading';
import { isVaResponseCompleted } from '@/utils/videoActivityState';
import { staffResultsLabel } from '@/utils/staffAudience';

export type VaMark = 'correct' | 'wrong' | 'open';

export interface VaMonitorStudent {
  response: VideoActivityResponse;
  key: string;
  name: string;
  /** "Last, First" from the class list, for the last-name sort. */
  sortName?: string;
  bucket: BucketKey;
  /** One mark per keyed question, in question order. */
  marks: VaMark[];
  /** Percent score once done and the key has loaded; null otherwise. */
  score: number | null;
  /** Marked points earned and possible, alongside `score`. */
  points: { earned: number; possible: number } | null;
  /** `score` leaves out a short answer that still needs a mark. */
  awaitingGrade: boolean;
  tabWarnings: number;
}

/** Done once submitted; not started until the first answer. */
export function vaBucketOf(
  r: Pick<VideoActivityResponse, 'completedAt' | 'answers'>
): BucketKey {
  if (isVaResponseCompleted(r)) return 'done';
  return r.answers.length > 0 ? 'inProgress' : 'notStarted';
}

/** The class a response belongs to, by its own label or its class id. */
export function vaResponsePeriod(
  r: Pick<VideoActivityResponse, 'classPeriod' | 'classId'>,
  classPeriodByClassId: Record<string, string> | undefined
): string | undefined {
  return (
    r.classPeriod ?? (r.classId ? classPeriodByClassId?.[r.classId] : undefined)
  );
}

export function buildVaStudent(
  r: VideoActivityResponse,
  questions: VideoActivityQuestion[],
  name: string,
  live = false,
  sortName?: string
): VaMonitorStudent {
  const answers = (live ? liveScoredResponse(r) : r).answers;
  const first = firstVaAnswers(answers);
  const marks = questions.map<VaMark>((q) => {
    const a = first.get(q.id);
    if (a === undefined) return 'open';
    const g = gradeVideoActivityAnswer(q, a.answer, r.grading?.[q.id]);
    // An unmarked short answer is neither right nor wrong yet.
    if (g.state === 'awaiting-grade') return 'open';
    return g.isCorrect ? 'correct' : 'wrong';
  });
  const bucket = vaBucketOf(r);
  const score =
    bucket === 'done' &&
    canScoreVideoActivityResponse(questions, answers) &&
    !hasNoMarkedVideoActivityScore(questions, answers, r.grading)
      ? computeVideoActivityScorePct(questions, answers, r.grading)
      : null;
  const parts =
    score != null
      ? computeVideoActivityScoreParts(questions, answers, r.grading)
      : null;
  return {
    response: r,
    key: r._responseKey ?? r.studentUid,
    name: staffResultsLabel(r) ?? name,
    sortName,
    bucket,
    marks,
    score,
    points:
      parts && parts.max > 0
        ? { earned: parts.earned, possible: parts.max }
        : null,
    awaitingGrade:
      score != null &&
      isVideoActivityResponseAwaitingGrade(questions, {
        answers,
        grading: r.grading,
      }),
    tabWarnings: r.tabSwitchWarnings ?? 0,
  };
}

const sortable = (s: VaMonitorStudent): SortableStudent => ({
  name: s.name,
  sortName: s.sortName,
  status:
    s.bucket === 'done'
      ? 'completed'
      : s.bucket === 'inProgress'
        ? 'in-progress'
        : 'joined',
  score: s.score,
  tabWarnings: s.tabWarnings,
});

/** One bucket's rows, filtered and sorted the way the Quiz monitor does. */
export function vaRosterRows(
  students: VaMonitorStudent[],
  sortBy: MonitorSortBy,
  filterBy: MonitorFilterBy
): VaMonitorStudent[] {
  return students
    .filter((s) => matchesFilter(sortable(s), filterBy))
    .sort((a, b) => compareStudents(sortable(a), sortable(b), sortBy));
}
