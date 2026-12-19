export const CLASSLINK_SYNC_SETTINGS_DOC = 'classlink_sync';

export interface ClassLinkSyncSettings {
  enabled: boolean;
}

export function normalizeClassLinkSyncSettings(
  raw: unknown
): ClassLinkSyncSettings {
  if (!raw || typeof raw !== 'object') return { enabled: true };
  return { enabled: (raw as { enabled?: unknown }).enabled !== false };
}
