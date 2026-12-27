export const PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC = 'previous_quiz_library';

export interface PreviousQuizLibrarySettings {
  enabled: boolean;
}

export const DEFAULT_PREVIOUS_QUIZ_LIBRARY_SETTINGS: PreviousQuizLibrarySettings =
  { enabled: false };

export function normalizePreviousQuizLibrarySettings(
  raw: unknown
): PreviousQuizLibrarySettings {
  if (!raw || typeof raw !== 'object')
    return DEFAULT_PREVIOUS_QUIZ_LIBRARY_SETTINGS;
  return { enabled: (raw as { enabled?: unknown }).enabled === true };
}
