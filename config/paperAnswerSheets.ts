export const PAPER_ANSWER_SHEETS_SETTINGS_DOC = 'paper_answer_sheets';

export interface PaperAnswerSheetsSettings {
  enabled: boolean;
}

export const DEFAULT_PAPER_ANSWER_SHEETS_SETTINGS: PaperAnswerSheetsSettings = {
  enabled: false,
};

export function normalizePaperAnswerSheetsSettings(
  raw: unknown
): PaperAnswerSheetsSettings {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_PAPER_ANSWER_SHEETS_SETTINGS;
  }
  const enabled = (raw as { enabled?: unknown }).enabled;
  return { enabled: enabled === true };
}
