export interface UnlockOpts {
  takeBackWarning?: boolean;
}
export type UnlockStudentAttempt = (
  responseKey: string,
  opts?: UnlockOpts
) => Promise<void>;

export function warningTakeBack(
  r: { tabSwitchWarnings?: number | null },
  on: boolean | undefined
): { tabSwitchWarnings?: number } {
  return on
    ? { tabSwitchWarnings: Math.max(0, (r.tabSwitchWarnings ?? 0) - 1) }
    : {};
}
