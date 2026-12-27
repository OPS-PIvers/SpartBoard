export const MINI_APP_SLIM_COPIES_SETTINGS_DOC = 'mini_app_slim_copies';

export interface MiniAppSlimCopiesSettings {
  enabled: boolean;
}

export const DEFAULT_MINI_APP_SLIM_COPIES_SETTINGS: MiniAppSlimCopiesSettings =
  { enabled: false };

export function normalizeMiniAppSlimCopiesSettings(
  raw: unknown
): MiniAppSlimCopiesSettings {
  if (!raw || typeof raw !== 'object')
    return DEFAULT_MINI_APP_SLIM_COPIES_SETTINGS;
  return { enabled: (raw as { enabled?: unknown }).enabled === true };
}
