import type { ClassroomGradeEntry } from '@/utils/classroomGradePush';

export type LtiGradeEntry = ClassroomGradeEntry;

export const LTI_PUSH_SKIP_REASON = 'student never launched';

export interface LtiPushGradeResult {
  pseudonymUid: string;
  ok: boolean;
  status?: number;
  reason?: string;
}

export interface LtiPushGradesData {
  results: LtiPushGradeResult[];
  pushed: number;
  total: number;
  awaiting?: number;
}

export type LtiPushGradesRequest =
  | {
      sessionId: string;
      kind: 'quiz' | 'va';
      maxPoints: number;
      grades: LtiGradeEntry[];
    }
  | {
      sessionId: string;
      kind: 'quiz' | 'va';
      source: 'final-scores';
      scopeUids?: string[];
    };

export function bucketLtiPushResults(data: LtiPushGradesData): {
  pushed: number;
  skipped: number;
  failed: number;
  awaiting: number;
} {
  const notPushed = data.results.filter((r) => !r.ok);
  const skipped = notPushed.filter(
    (r) => r.reason === LTI_PUSH_SKIP_REASON
  ).length;
  return {
    pushed: data.pushed,
    skipped,
    failed: notPushed.length - skipped,
    awaiting: data.awaiting ?? 0,
  };
}

export const awaitingSkippedNote = (awaiting: number | undefined): string =>
  awaiting && awaiting > 0 ? ` ${awaiting} awaiting grade skipped.` : '';

export function formatLtiPushToast(b: {
  pushed: number;
  skipped: number;
  failed: number;
  awaiting?: number;
}): string {
  const parts = [
    `Pushed ${b.pushed} grade${b.pushed === 1 ? '' : 's'} to Schoology.`,
  ];
  if (b.skipped > 0) {
    parts.push(`${b.skipped} skipped — not opened in Schoology yet.`);
  }
  if (b.failed > 0) {
    parts.push(
      `${b.failed} failed to push — check your connection and try again.`
    );
  }
  return parts.join(' ') + awaitingSkippedNote(b.awaiting);
}

export function ltiPushErrorMessage(err: unknown): string {
  const code = (err as { code?: string } | null)?.code ?? '';
  const message = (err as { message?: string } | null)?.message ?? '';
  const actionable =
    code.endsWith('failed-precondition') ||
    code.endsWith('permission-denied') ||
    code.endsWith('invalid-argument');
  if (actionable && message) return message;
  return 'Could not push grades to Schoology — check your connection and try again.';
}

export const LTI_PUSH_GRADES_CALL_OPTS = { timeout: 190_000 };
