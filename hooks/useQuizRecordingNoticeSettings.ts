import { useAdminSettingsDoc } from '@/hooks/useAdminSettingsDoc';
import {
  DEFAULT_QUIZ_RECORDING_NOTICE_SETTINGS,
  QUIZ_RECORDING_NOTICE_SETTINGS_DOC,
  normalizeQuizRecordingNoticeSettings,
  type QuizRecordingNoticeSettings,
} from '@/config/quizRecordingNotice';

export function useQuizRecordingNoticeSettings(enabled: boolean): {
  settings: QuizRecordingNoticeSettings;
  loaded: boolean;
} {
  return useAdminSettingsDoc(
    QUIZ_RECORDING_NOTICE_SETTINGS_DOC,
    normalizeQuizRecordingNoticeSettings,
    DEFAULT_QUIZ_RECORDING_NOTICE_SETTINGS,
    enabled
  );
}
