export const TAB_AWAY_LIMIT_MIN_SECONDS = 5;
export const TAB_AWAY_LIMIT_MAX_SECONDS = 300;
export const DEFAULT_TAB_AWAY_LIMIT_SECONDS = 30;
export const TAB_AWAY_LIMIT_PRESETS = [10, 30, 60, 120, 300] as const;

export function clampTabAwaySeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_TAB_AWAY_LIMIT_SECONDS;
  return Math.min(
    TAB_AWAY_LIMIT_MAX_SECONDS,
    Math.max(TAB_AWAY_LIMIT_MIN_SECONDS, Math.round(seconds))
  );
}

export interface TabAwayRule {
  limitMs: number;
  autoSubmit: boolean;
}

export function getEffectiveTabAwayRule(
  session: { tabAwayLimitSeconds?: number; tabAwayAutoSubmit?: boolean },
  overrideLimit?: number | 'off'
): TabAwayRule | null {
  if (typeof session.tabAwayLimitSeconds !== 'number') return null;
  const sessionMs = clampTabAwaySeconds(session.tabAwayLimitSeconds) * 1000;
  if (overrideLimit === 'off') return { limitMs: sessionMs, autoSubmit: false };
  if (typeof overrideLimit === 'number') {
    return {
      limitMs: clampTabAwaySeconds(overrideLimit) * 1000,
      autoSubmit: true,
    };
  }
  return { limitMs: sessionMs, autoSubmit: session.tabAwayAutoSubmit === true };
}

export function tabAwaySessionFields(
  flagOn: boolean,
  options: { tabAwayLimitSeconds?: number; tabAwayAutoSubmit?: boolean }
): { tabAwayLimitSeconds?: number; tabAwayAutoSubmit?: boolean } {
  if (!flagOn) return {};
  return {
    tabAwayLimitSeconds: clampTabAwaySeconds(
      options.tabAwayLimitSeconds ?? DEFAULT_TAB_AWAY_LIMIT_SECONDS
    ),
    tabAwayAutoSubmit: options.tabAwayAutoSubmit === true,
  };
}

export function formatAwayDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
