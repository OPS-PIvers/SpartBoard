import { useAdminSettingsDoc } from '@/hooks/useAdminSettingsDoc';
import {
  DEFAULT_QUIZ_DOCUMENT_IMPORT_SETTINGS,
  QUIZ_DOCUMENT_IMPORT_SETTINGS_DOC,
  normalizeQuizDocumentImportSettings,
  type QuizDocumentImportSettings,
} from '@/config/quizDocumentImport';

export function useQuizDocumentImportSettings(
  enabled: boolean = true
): QuizDocumentImportSettings {
  return useAdminSettingsDoc(
    QUIZ_DOCUMENT_IMPORT_SETTINGS_DOC,
    normalizeQuizDocumentImportSettings,
    DEFAULT_QUIZ_DOCUMENT_IMPORT_SETTINGS,
    enabled
  ).settings;
}
