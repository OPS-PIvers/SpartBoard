import { useAdminSettingsDoc } from '@/hooks/useAdminSettingsDoc';
import {
  DEFAULT_PAPER_ANSWER_SHEETS_SETTINGS,
  PAPER_ANSWER_SHEETS_SETTINGS_DOC,
  normalizePaperAnswerSheetsSettings,
  type PaperAnswerSheetsSettings,
} from '@/config/paperAnswerSheets';

export function usePaperAnswerSheetsSettings(
  enabled: boolean = true
): PaperAnswerSheetsSettings {
  return useAdminSettingsDoc(
    PAPER_ANSWER_SHEETS_SETTINGS_DOC,
    normalizePaperAnswerSheetsSettings,
    DEFAULT_PAPER_ANSWER_SHEETS_SETTINGS,
    enabled
  ).settings;
}
