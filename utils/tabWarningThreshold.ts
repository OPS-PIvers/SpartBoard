export const TAB_WARNING_THRESHOLD_MIN = 1;
export const TAB_WARNING_THRESHOLD_MAX = 10;
export const DEFAULT_TAB_WARNING_THRESHOLD = 3;

export function getEffectiveTabWarningThreshold(
  sessionThreshold: number | 'off' | undefined,
  pointerOverrideThreshold?: number | 'off'
): number | 'off' {
  if (pointerOverrideThreshold !== undefined) return pointerOverrideThreshold;
  if (sessionThreshold !== undefined) return sessionThreshold;
  return DEFAULT_TAB_WARNING_THRESHOLD;
}

export function hasReachedTabWarningThreshold(
  count: number,
  threshold: number | 'off'
): boolean {
  if (threshold === 'off') return false;
  return count >= threshold;
}

export function resolveStudentTabWarningThreshold(
  sessionThreshold: number | 'off' | undefined,
  studentUid: string | null | undefined,
  overridesBySourcedId:
    Record<string, { tabWarningThreshold?: number | 'off' }> | null | undefined,
  targetRefKeyByStudentUid: Map<string, string> | null | undefined
): number | 'off' {
  const targetRefKey = studentUid
    ? targetRefKeyByStudentUid?.get(studentUid)
    : undefined;
  const override = targetRefKey
    ? overridesBySourcedId?.[targetRefKey]
    : undefined;
  return getEffectiveTabWarningThreshold(
    sessionThreshold,
    override?.tabWarningThreshold
  );
}
