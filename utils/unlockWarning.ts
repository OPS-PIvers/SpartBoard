import type { QuizResponse } from '@/types';

/** Unlock after a focus lockout can take back the warning that submitted the attempt. */
export interface UnlockOpts {
  takeBackWarning?: boolean;
}
export type UnlockStudentAttempt = (
  responseKey: string,
  opts?: UnlockOpts
) => Promise<void>;

/** The response patch that removes one tab warning, floored at 0; empty when not asked. */
export function warningTakeBack(
  r: Pick<QuizResponse, 'tabSwitchWarnings'>,
  on: boolean | undefined
): { tabSwitchWarnings?: number } {
  return on
    ? { tabSwitchWarnings: Math.max(0, (r.tabSwitchWarnings ?? 0) - 1) }
    : {};
}
