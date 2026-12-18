import i18n from '@/i18n/index';

export function skippedTargetsToastMessage(
  count: number,
  exclusionCount = 0
): string {
  const base = i18n.t('assignTargeting.skippedToast', { count });
  if (exclusionCount <= 0) return base;
  return `${base} ${i18n.t('assignTargeting.skippedExclusionToast', {
    count: exclusionCount,
  })}`;
}
