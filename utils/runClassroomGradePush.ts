import type { Functions } from 'firebase/functions';
import type { Toast } from '@/types';
import { logError } from '@/utils/logError';
import { awaitingSkippedNote } from '@/utils/ltiGradePush';
import {
  pushClassroomGradesForAssignment,
  formatGradePushToast,
  type PushClassroomGradesData,
} from '@/utils/classroomGradePush';

export const MISSING_MAX_POINTS_MESSAGE =
  'This assignment is missing its Classroom point total — re-attach it to push grades.';

export const NOTHING_TO_PUSH_TOAST = 'No completed submissions to push yet';

export const TOKEN_CANCELLED_MESSAGE =
  'Google sign-in was cancelled — no grades were pushed.';

export const PUSH_PERMISSION_DENIED_MESSAGE =
  'Only the teacher who linked this course to ClassLink can push grades. Link it from your Classes list first.';

export const GRADE_PUSH_GENERIC_ERROR_MESSAGE =
  'Could not push grades to Google Classroom.';

export function hasValidMaxPoints(maxPoints: number): boolean {
  return Number.isFinite(maxPoints) && maxPoints > 0;
}

export function isPushPermissionDenied(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code.includes('permission-denied');
}

export interface ClassroomGradePushAttachment {
  courseId: string;
  itemId: string;
  attachmentId: string;
  maxPoints: number;
}

export type ClassroomGradePushStatus =
  | { phase: 'start' }
  | { phase: 'requesting-token' }
  | { phase: 'pushing' }
  | { phase: 'token-cancelled'; error: unknown }
  | { phase: 'nothing-to-push'; awaiting?: number }
  | {
      phase: 'pushed';
      data: PushClassroomGradesData;
      unreachableCourses?: number;
    }
  | { phase: 'settled' };

export interface ClassroomGradePushError {
  permissionDenied: boolean;
  error: unknown;
}

export interface RunClassroomGradePushOptions {
  functions: Functions;
  attachments: ClassroomGradePushAttachment[];
  finalScores: {
    sessionId: string;
    kind: 'quiz' | 'va';
    scopeUids?: string[];
  };
  requestToken: () => Promise<string>;
  onStatus: (status: ClassroomGradePushStatus) => void;
  onError: (err: ClassroomGradePushError) => void;
  confirm?: () => Promise<boolean>;
  distinctTokenCancel?: boolean;
  logTag: string;
  logContext?: Record<string, string | number | boolean | null | undefined>;
}

export async function runClassroomGradePush({
  functions,
  attachments,
  finalScores,
  requestToken,
  onStatus,
  onError,
  confirm,
  distinctTokenCancel,
  logTag,
  logContext,
}: RunClassroomGradePushOptions): Promise<void> {
  if (attachments.length === 0) {
    onStatus({ phase: 'nothing-to-push' });
    return;
  }

  if (confirm) {
    const confirmed = await confirm();
    if (!confirmed) return;
  }

  onStatus({ phase: 'start' });
  try {
    onStatus({ phase: 'requesting-token' });
    let accessToken: string;
    if (distinctTokenCancel) {
      try {
        accessToken = await requestToken();
      } catch (tokenErr) {
        logError(`${logTag}.token`, tokenErr, logContext);
        onStatus({ phase: 'token-cancelled', error: tokenErr });
        return;
      }
    } else {
      accessToken = await requestToken();
    }

    onStatus({ phase: 'pushing' });
    const agg: PushClassroomGradesData = {
      results: [],
      pushed: 0,
      skipped: 0,
      failed: 0,
    };
    let anySucceeded = false;
    let anyPermissionDenied = false;
    let unreachableCourses = 0;
    let lastError: unknown = null;
    let sent = 0;
    for (const attachment of attachments) {
      try {
        const data = await pushClassroomGradesForAssignment(functions, {
          courseId: attachment.courseId,
          itemId: attachment.itemId,
          attachmentId: attachment.attachmentId,
          accessToken,
          maxPoints: attachment.maxPoints,
          source: 'final-scores' as const,
          ...finalScores,
        });
        sent = Math.max(sent, data.results.length);
        if (data.awaiting !== undefined) agg.awaiting = data.awaiting;
        agg.results.push(...data.results);
        agg.pushed += data.pushed;
        agg.skipped += data.skipped;
        agg.failed += data.failed;
        anySucceeded = true;
      } catch (err) {
        lastError = err;
        unreachableCourses += 1;
        if (isPushPermissionDenied(err)) anyPermissionDenied = true;
        logError(logTag, err, { ...logContext, courseId: attachment.courseId });
      }
    }
    if (attachments.length > 1) {
      agg.skipped = Math.max(0, sent - agg.pushed - agg.failed);
    }
    if (anySucceeded && sent === 0) {
      onStatus({ phase: 'nothing-to-push', awaiting: agg.awaiting });
    } else if (anySucceeded) {
      onStatus({ phase: 'pushed', data: agg, unreachableCourses });
    } else {
      onError({ permissionDenied: anyPermissionDenied, error: lastError });
    }
  } catch (err) {
    logError(logTag, err, logContext);
    onError({ permissionDenied: isPushPermissionDenied(err), error: err });
  } finally {
    onStatus({ phase: 'settled' });
  }
}

export function createToastGradePushHandlers(
  addToast: (message: string, type: Toast['type']) => void,
  setPushing: (pushing: boolean) => void
): Pick<RunClassroomGradePushOptions, 'onStatus' | 'onError'> {
  return {
    onStatus: (status) => {
      switch (status.phase) {
        case 'start':
          setPushing(true);
          break;
        case 'settled':
          setPushing(false);
          break;
        case 'token-cancelled':
          addToast(TOKEN_CANCELLED_MESSAGE, 'error');
          break;
        case 'nothing-to-push':
          addToast(
            NOTHING_TO_PUSH_TOAST + awaitingSkippedNote(status.awaiting),
            'info'
          );
          break;
        case 'pushed': {
          const unreachable = status.unreachableCourses ?? 0;
          const suffix =
            unreachable > 0
              ? ` Couldn’t push to ${unreachable} course${
                  unreachable === 1 ? '' : 's'
                } — retry.`
              : '';
          addToast(
            formatGradePushToast(status.data) + suffix,
            unreachable > 0 || status.data.failed > 0 ? 'error' : 'success'
          );
          break;
        }
        case 'requesting-token':
        case 'pushing':
          break;
      }
    },
    onError: ({ permissionDenied }) =>
      addToast(
        permissionDenied
          ? PUSH_PERMISSION_DENIED_MESSAGE
          : GRADE_PUSH_GENERIC_ERROR_MESSAGE,
        'error'
      ),
  };
}
