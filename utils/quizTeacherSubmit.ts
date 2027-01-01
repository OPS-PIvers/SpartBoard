import type { QuizResponse, QuizResponseAnswer } from '@/types';
import { hasReachedTabWarningThreshold } from '@/utils/tabWarningThreshold';
import { handedBack } from '@/functions/src/shared/studentAccess';
import { getServerNow } from '@/utils/serverTime';

export function canTeacherSubmit(
  response: Pick<QuizResponse, 'status'>
): boolean {
  return response.status === 'joined' || response.status === 'in-progress';
}

export function isUnopenedScanRow(
  r: Pick<QuizResponse, 'status' | 'paperWrittenBatchId' | 'lastWriteAt'>
): boolean {
  return r.status === 'joined' && !!r.paperWrittenBatchId && !r.lastWriteAt;
}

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

export const REOPEN_ENDED_REASON =
  'This assignment has ended. Reopen the assignment first.';

export function isTabLockedOut(
  response: Pick<QuizResponse, 'status' | 'tabSwitchWarnings'>,
  threshold: number | 'off'
): boolean {
  return (
    response.status === 'completed' &&
    hasReachedTabWarningThreshold(response.tabSwitchWarnings ?? 0, threshold)
  );
}

export function staysPastClose(
  session: object,
  response: QuizResponse | null | undefined,
  closeAt: number | null | undefined
): boolean {
  return (
    !!response &&
    handedBack(
      { ...session },
      { ...response },
      response.studentUid ?? null,
      getServerNow(),
      closeAt
    )
  );
}
