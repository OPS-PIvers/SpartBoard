export const QUIZ_RECORDING_NOTICE_SETTINGS_DOC = 'quiz_recording_notice';

export interface QuizRecordingNoticeSettings {
  enabled: boolean;
}

export const DEFAULT_QUIZ_RECORDING_NOTICE_SETTINGS: QuizRecordingNoticeSettings =
  { enabled: true };

export function normalizeQuizRecordingNoticeSettings(
  raw: unknown
): QuizRecordingNoticeSettings {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_QUIZ_RECORDING_NOTICE_SETTINGS;
  }
  return { enabled: (raw as { enabled?: unknown }).enabled !== false };
}
