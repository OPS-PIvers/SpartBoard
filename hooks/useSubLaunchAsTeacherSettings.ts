import { useAdminSettingsDoc } from '@/hooks/useAdminSettingsDoc';
import {
  DEFAULT_SUB_LAUNCH_AS_TEACHER_SETTINGS,
  SUB_LAUNCH_AS_TEACHER_SETTINGS_DOC,
  normalizeSubLaunchAsTeacherSettings,
  type SubLaunchAsTeacherSettings,
} from '@/config/subLaunchAsTeacher';

export function useSubLaunchAsTeacherSettings(
  enabled: boolean = true
): SubLaunchAsTeacherSettings {
  return useAdminSettingsDoc(
    SUB_LAUNCH_AS_TEACHER_SETTINGS_DOC,
    normalizeSubLaunchAsTeacherSettings,
    DEFAULT_SUB_LAUNCH_AS_TEACHER_SETTINGS,
    enabled
  ).settings;
}
