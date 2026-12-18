export const VERIFIED_CLASSES_FILL_SETTINGS_DOC = 'verified_classes_fill';

export interface VerifiedClassesFillSettings {
  enabled: boolean;
}

export const DEFAULT_VERIFIED_CLASSES_FILL_SETTINGS: VerifiedClassesFillSettings =
  { enabled: false };

export function normalizeVerifiedClassesFillSettings(
  raw: unknown
): VerifiedClassesFillSettings {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_VERIFIED_CLASSES_FILL_SETTINGS;
  }
  return { enabled: (raw as { enabled?: unknown }).enabled === true };
}

export function normalizeClassTargetsEnforceSettings(raw: unknown): {
  enabled: boolean;
} {
  if (!raw || typeof raw !== 'object') return { enabled: false };
  return { enabled: (raw as { enforce?: unknown }).enforce === true };
}
