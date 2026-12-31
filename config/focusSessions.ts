import { FOCUS_SETTINGS_DOC } from '@/functions/src/shared/focus/contract';
import { parseFocusSettings } from '@/functions/src/shared/focus/settings';

export const FOCUS_SESSIONS_SETTINGS_DOC = FOCUS_SETTINGS_DOC;

export function normalizeFocusLiveSiteSettings(raw: unknown): {
  enabled: boolean;
} {
  return { enabled: parseFocusSettings(raw).showLiveSite };
}

export function normalizeFocusStudentDevicesSettings(raw: unknown): {
  enabled: boolean;
} {
  return { enabled: parseFocusSettings(raw).studentDevices };
}

export const FOCUS_HOURS_TITLE = 'Focus session hours';
export const FOCUS_HOURS_SEARCH_FIELDS = [
  FOCUS_HOURS_TITLE,
  'focus window time days',
  FOCUS_SESSIONS_SETTINGS_DOC,
];
