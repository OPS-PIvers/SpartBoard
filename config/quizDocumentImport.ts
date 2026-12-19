export const QUIZ_DOCUMENT_IMPORT_SETTINGS_DOC = 'quiz_document_import';

export interface QuizDocumentImportSettings {
  enabled: boolean;
}

export const DEFAULT_QUIZ_DOCUMENT_IMPORT_SETTINGS: QuizDocumentImportSettings =
  {
    enabled: false,
  };

export function normalizeQuizDocumentImportSettings(
  raw: unknown
): QuizDocumentImportSettings {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_QUIZ_DOCUMENT_IMPORT_SETTINGS;
  }
  const enabled = (raw as { enabled?: unknown }).enabled;
  return { enabled: enabled === true };
}
