export const SUB_LAUNCH_AS_TEACHER_SETTINGS_DOC = 'sub_launch_as_teacher';

export interface SubLaunchAsTeacherSettings {
  enabled: boolean;
}

export const DEFAULT_SUB_LAUNCH_AS_TEACHER_SETTINGS: SubLaunchAsTeacherSettings =
  { enabled: false };

export function normalizeSubLaunchAsTeacherSettings(
  raw: unknown
): SubLaunchAsTeacherSettings {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_SUB_LAUNCH_AS_TEACHER_SETTINGS;
  }
  const enabled = (raw as { enabled?: unknown }).enabled;
  return { enabled: enabled === true };
}
