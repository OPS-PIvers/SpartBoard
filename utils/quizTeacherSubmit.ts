import type { QuizResponse, QuizResponseAnswer } from '@/types';
import { hasReachedTabWarningThreshold } from '@/utils/tabWarningThreshold';

/** Only a response the student hasn't turned in yet can be submitted for them. */
export function canTeacherSubmit(
  response: Pick<QuizResponse, 'status'>
): boolean {
  return response.status === 'joined' || response.status === 'in-progress';
}

/** A scanned written-answers row the student never opened; End leaves it open for the import (AB-152). */
export function isUnopenedScanRow(
  r: Pick<QuizResponse, 'status' | 'paperWrittenBatchId' | 'lastWriteAt'>
): boolean {
  return r.status === 'joined' && !!r.paperWrittenBatchId && !r.lastWriteAt;
}

/** The questions this student was served; mirrors resolveUnrespondedQuestionIds in finalizeIdleQuizAttempts. */
function servedQuestionIds(
  sessionQuestionIds: readonly string[],
  served: unknown
): string[] {
  if (!Array.isArray(served)) return [...sessionQuestionIds];
  const set = new Set(
    served.filter((id): id is string => typeof id === 'string')
  );
  return sessionQuestionIds.filter((id) => set.has(id));
}

/**
 * The response update that turns in a student's saved work, used by Submit for
 * student and the teacher's End and mirrored by functions/src/quizFinalize.ts:
 * drafts become submitted, unreached questions are marked abandoned on sessions
 * that understand them, and a blank attempt uses no slot.
 * Returns null when the response is already turned in.
 */
export function buildTeacherSubmitUpdate(
  response: Pick<
    QuizResponse,
    | 'status'
    | 'answers'
    | 'completedAttempts'
    | 'servedQuestionIds'
    | 'supportRun'
  >,
  session: { questionIds: readonly string[]; completenessModel?: number },
  now: number
): Record<string, unknown> | null {
  if (!canTeacherSubmit(response)) return null;
  const answers = (
    Array.isArray(response.answers) ? response.answers : []
  ).filter((a): a is QuizResponseAnswer => a !== null && typeof a === 'object');
  const finalAnswers = answers.map((a) =>
    a.status === 'draft' ? { ...a, status: 'submitted' as const } : a
  );
  const missing: QuizResponseAnswer[] = [];
  if ((session.completenessModel ?? 0) >= 1) {
    const answered = new Set(finalAnswers.map((a) => a.questionId));
    for (const qid of servedQuestionIds(
      session.questionIds,
      response.servedQuestionIds
    )) {
      if (answered.has(qid)) continue;
      missing.push({
        questionId: qid,
        answer: '',
        answeredAt: now,
        status: 'submitted',
        unresponded: 'abandoned',
      });
    }
  }
  const update: Record<string, unknown> = {
    status: 'completed',
    submittedAt: now,
    answers: missing.length > 0 ? [...finalAnswers, ...missing] : finalAnswers,
    unlocked: false,
  };
  // A one-student pause ends with the attempt; the held time goes back on the clock.
  const heldAt = response.supportRun?.pausedAt;
  if (typeof heldAt === 'number') {
    update.supportRun = {
      extraMs:
        (typeof response.supportRun?.extraMs === 'number'
          ? response.supportRun.extraMs
          : 0) + Math.max(0, now - heldAt),
    };
  }
  if (finalAnswers.length > 0) {
    update.completedAttempts = (response.completedAttempts ?? 0) + 1;
  }
  return update;
}

/** Why a teacher can't reopen a student's quiz on an ended assignment. */
export const REOPEN_ENDED_REASON =
  'This assignment has ended. Reopen the assignment first.';

/** A turned-in attempt the student lost for leaving the tab; it unlocks with the one-exit rule instead of reopening. */
export function isTabLockedOut(
  response: Pick<QuizResponse, 'status' | 'tabSwitchWarnings'>,
  threshold: number | 'off'
): boolean {
  return (
    response.status === 'completed' &&
    hasReachedTabWarningThreshold(response.tabSwitchWarnings ?? 0, threshold)
  );
}

/** unlockedAt is the teacher's clock; this much slack covers a device running behind the server. */
const UNLOCK_CLOCK_SLACK_MS = 30_000;

/** A teacher unlocked this attempt after its close time passed, so the close no longer ends it. */
export function unlockedAfterClose(
  response: Pick<QuizResponse, 'unlocked' | 'unlockedAt'> | null | undefined,
  closeAt: number | null | undefined
): boolean {
  return (
    response?.unlocked === true &&
    typeof response.unlockedAt === 'number' &&
    typeof closeAt === 'number' &&
    response.unlockedAt >= closeAt - UNLOCK_CLOCK_SLACK_MS
  );
}
