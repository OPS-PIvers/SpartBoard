export const GRADEBOOK_INDEX_SETTINGS_DOC = 'gradebook_index';

export interface GradebookIndexSettings {
  enabled: boolean;
}

export const DEFAULT_GRADEBOOK_INDEX_SETTINGS: GradebookIndexSettings = {
  enabled: false,
};

export function normalizeGradebookIndexSettings(
  raw: unknown
): GradebookIndexSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_GRADEBOOK_INDEX_SETTINGS;
  return { enabled: (raw as { enabled?: unknown }).enabled === true };
}
