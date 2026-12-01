/**
 * classroomGradePush — shared seam for the "Push grades to Google Classroom"
 * action that both QuizResults and the Video Activity Results view expose.
 *
 * Each results view builds its own grade payload (the scoring is widget-
 * specific: a quiz scales raw earned points onto the frozen Classroom
 * denominator, a video activity scales the displayed 0–100 percentage). What
 * is *identical* across both is the Cloud Function call and the way its result
 * (and its needs-consent failure) gets turned into a teacher-facing toast.
 * Funneling that through this one module keeps the success / skipped /
 * needs-consent wording from drifting between the two surfaces.
 *
 * The CF (`pushClassroomGradesForAssignment`) is runner-agnostic — it takes
 * `{ courseId, itemId, attachmentId, accessToken, grades }` and writes DRAFT
 * grades to the linked coursework item, resolving each PII-free `pseudonymUid`
 * to a Classroom submission server-side. `accessToken` is a fresh
 * `classroom.addons.teacher` token the monitor mints via a GIS popup at push
 * time (the teacher is present), which the CF PATCHes with directly.
 */

import { roundScore } from '@/utils/formatScore';
import { httpsCallable, type Functions } from 'firebase/functions';
import type { FibGradingContext } from '@/utils/quizFibAnswers';
import {
  getEarnedPoints,
  canScoreResponse,
  isResponseAwaitingGrade,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { questionPointsFor } from '@/utils/mediaGrading';
import { awaitingSkippedNote } from '@/utils/ltiGradePush';
import { dedupeQuestionsById } from '@/utils/quizMaxPoints';
import type { QuizQuestion, QuizResponse } from '@/types';

/** A single PII-free grade entry: ClassLink pseudonym → earned points. */
export interface ClassroomGradeEntry {
  pseudonymUid: string;
  pointsEarned: number;
}

/**
 * Build the quiz grade payload for a Classroom push — the single source of truth
 * shared by the dashboard monitor (QuizResults) and the in-iframe grader
 * (TeacherReviewRoute) so their scaling can't drift.
 *
 * One entry per COMPLETED response with a resolvable pseudonym THAT CAN ACTUALLY
 * BE SCORED. The current quiz total can drift from the Classroom denominator
 * (`maxPoints`, frozen at attach time) if the quiz was edited after attaching, so
 * each student's CORRECTNESS points are scaled onto `maxPoints`, then rounded and
 * clamped to [0, maxPoints]. A non-finite earned score (e.g. a malformed
 * question) is treated as 0 so NaN can never propagate into the payload (the CF
 * would otherwise reject it).
 *
 * Responses `canScoreResponse` rejects (the answer key hasn't loaded, or a
 * synced-quiz id drift means no answer maps to a loaded question) are EXCLUDED
 * rather than pushed: `getEarnedPoints` would silently return 0 for them, and
 * unlike the "—" placeholder the teacher views render, a phantom 0 written to the
 * real Classroom gradebook is persistent and hard to notice/undo. Omitting a
 * student is the safe default — better no grade than a wrong 0.
 *
 * A question the teacher EXCUSED for one student leaves that student's
 * denominator (`questionPointsFor`), so an excused slot never counts against
 * them in the gradebook — the same per-student denominator `getResponseScore`
 * shows on the scoreboard.
 *
 * Responses still `isResponseAwaitingGrade` (an ungraded essay, or a rubric with
 * criteria left unscored) are excluded for the same reason: the ungraded slot
 * counts as 0 in `getEarnedPoints`, so pushing now would write a grade the
 * teacher hasn't finished awarding. Re-push after grading to include them.
 *
 * Grades are intentionally correctness-based: `getEarnedPoints` is called with NO
 * session, so speed/streak bonuses are excluded. A Classroom gradebook grade
 * should reflect mastery, not answer speed — with bonuses folded in, `earned`
 * can exceed the raw total and a fast-but-wrong student would clamp up to full
 * marks. The live monitor still shows the gamified "pts" (getDisplayScore); only
 * the pushed grade is correctness-based.
 *
 * Callers must still validate `maxPoints` (finite & > 0) and surface an
 * actionable message — this helper assumes a valid denominator.
 */
export function buildQuizClassroomGradeEntries(
  responses: QuizResponse[],
  questions: QuizQuestion[],
  maxPoints: number,
  /** Translated FIB answer keys + served-locale overrides from the assignment. */
  fibGrading?: FibGradingContext | null,
  /** `QuizSession.paperWrittenQuestionIds`: an unscanned paper answer holds the push. */
  paperWrittenQuestionIds?: readonly string[]
): ClassroomGradeEntry[] {
  // Deduplicate by question id ONCE, up front, before either the numerator or
  // the denominator reads `questions` — Drive-sync duplication and arrayUnion
  // races can write the same question id twice into `questions`. Deduping
  // separately in each half used to be the bug: `getEarnedPoints` resolves a
  // duplicate id via a `Map` (keeps the LAST occurrence) while the old inline
  // denominator loop kept the FIRST via a `seenIds` Set. When the two
  // duplicate entries carried different `points`, the numerator and
  // denominator were scored against two different point weights for the same
  // question, which could inflate a pushed grade past what the student
  // actually earned. Deduping once — first occurrence, matching
  // `dedupeQuestionsById`'s convention everywhere else in this codebase
  // (session creation, `quizMaxPoints`) — guarantees both halves read the
  // same representative question. Mirrors the identical fence in
  // `getResponseScore`, `buildResultsSheetData`, `buildContributionDoc`, and
  // `publishAssignmentScores` (#1728–#1855).
  const dedupedQuestions = dedupeQuestionsById(questions);
  // The denominator is PER STUDENT: `questionPointsFor` drops a question this
  // student was excused from, exactly as `getResponseScore` does.
  const denominatorFor = (r: QuizResponse): number =>
    dedupedQuestions.reduce((s, q) => s + questionPointsFor(q, r), 0);
  return responses
    .filter(
      (r) =>
        r.status === 'completed' &&
        !!r.studentUid &&
        // Skip responses we can't actually score (answer key not loaded /
        // question-id drift) so a phantom 0 never reaches the gradebook.
        canScoreResponse(r, dedupedQuestions) &&
        // Skip responses still owed a teacher grade — see the doc above.
        !isResponseAwaitingGrade(r, dedupedQuestions, paperWrittenQuestionIds)
    )
    .map((r) => {
      // No session arg → correctness points only (no speed/streak bonus); see
      // the function doc for why the gradebook grade excludes gamification.
      const rawPoints = getEarnedPoints(
        r,
        dedupedQuestions,
        undefined,
        fibGrading
      );
      const earned = Number.isFinite(rawPoints) ? rawPoints : 0;
      const currentTotal = denominatorFor(r);
      const scaled = currentTotal > 0 ? (earned / currentTotal) * maxPoints : 0;
      return {
        pseudonymUid: r.studentUid,
        pointsEarned: Math.max(0, Math.min(maxPoints, roundScore(scaled))),
      };
    });
}

/** Arguments the `pushClassroomGradesForAssignment` callable accepts. */
export interface PushClassroomGradesArgs {
  courseId: string;
  itemId: string;
  attachmentId: string;
  /**
   * A fresh `classroom.addons.teacher` access token, minted by the monitor's
   * GIS popup at push time (see `requestClassroomTeacherToken`). The CF PATCHes
   * the DRAFT grades with it directly — the caller is still verified as the
   * linking teacher server-side.
   */
  accessToken: string;
  /** Omitted with `source: 'final-scores'`: the server builds them. */
  grades?: ClassroomGradeEntry[];
  /** AB-389: the server sends each student's gradebook final score for this session. */
  source?: 'final-scores';
  sessionId?: string;
  kind?: 'quiz' | 'va';
  /** Final scores only: limit the push to one class's students, as the gradebook shows them. */
  scopeUids?: string[];
  /**
   * The attachment's frozen grade scale. Forwarded so the CF can clamp each
   * pointsEarned to [0, maxPoints] server-side (defense-in-depth; the client
   * already clamps in buildQuizClassroomGradeEntries). Optional for back-compat.
   */
  maxPoints?: number;
}

/** Per-student result the callable returns alongside the pushed/skipped tally. */
export interface ClassroomGradeResult {
  pseudonymUid: string;
  ok: boolean;
  status?: number;
  reason?: string;
}

/** Shape of the callable's resolved data. */
export interface PushClassroomGradesData {
  results: ClassroomGradeResult[];
  /** Successfully PATCHed. */
  pushed: number;
  /** Benign: the student hadn't opened the attachment, so there's nothing to grade. */
  skipped: number;
  /** Real errors (upstream PATCH / lookup / malformed) the teacher should retry. */
  failed: number;
  /** Final-score pushes only: students left out while a grade is owed. */
  awaiting?: number;
}

/**
 * Invoke the `pushClassroomGradesForAssignment` Cloud Function. The callable is
 * runner-agnostic, so quiz and video-activity callers share it unchanged — they
 * differ only in how they build `args.grades`.
 */
export async function pushClassroomGradesForAssignment(
  functions: Functions,
  args: PushClassroomGradesArgs
): Promise<PushClassroomGradesData> {
  const callable = httpsCallable<
    PushClassroomGradesArgs,
    PushClassroomGradesData
  >(functions, 'pushClassroomGradesForAssignment');
  const { data } = await callable(args);
  return data;
}

/**
 * Invoke `pushClassroomFinalGradesForAssignment` — the FINAL-grade variant that
 * powers "Publish = Push". Same request/response contract as the draft push, but
 * `accessToken` must carry `classroom.coursework.students` (see
 * `requestClassroomFinalGradeToken`): the CF sets the parent courseWork
 * submission's `assignedGrade` and returns it (an official gradebook grade),
 * rather than the add-on DRAFT `pointsEarned`. Runner-agnostic — quiz and VA
 * share it unchanged.
 */
export async function pushClassroomFinalGradesForAssignment(
  functions: Functions,
  args: PushClassroomGradesArgs
): Promise<PushClassroomGradesData> {
  const callable = httpsCallable<
    PushClassroomGradesArgs,
    PushClassroomGradesData
  >(functions, 'pushClassroomFinalGradesForAssignment');
  const { data } = await callable(args);
  return data;
}

/**
 * Build the result toast for a completed push. Two non-pushed buckets are
 * surfaced SEPARATELY so a real failure is never disguised as a benign skip:
 *   - `skipped`: students who haven't opened the assignment in Classroom yet
 *     (no submission to grade against) — expected, no action needed.
 *   - `failed`: entries that errored upstream (token/network/lookup) — the
 *     teacher should retry. Reporting these as "not opened yet" would make a
 *     failed push look like a partial success.
 */
export function formatGradePushToast(data: PushClassroomGradesData): string {
  const parts = [
    `Pushed ${data.pushed} grade${data.pushed === 1 ? '' : 's'} to Google Classroom.`,
  ];
  if (data.skipped > 0) {
    parts.push(`${data.skipped} skipped — not opened in Classroom yet.`);
  }
  if (data.failed > 0) {
    parts.push(
      `${data.failed} failed to push — check your connection and try again.`
    );
  }
  return parts.join(' ') + awaitingSkippedNote(data.awaiting);
}
