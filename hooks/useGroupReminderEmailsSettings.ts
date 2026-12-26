import { useAdminSettingsDoc } from '@/hooks/useAdminSettingsDoc';
import {
  DEFAULT_GROUP_REMINDER_EMAILS_SETTINGS,
  GROUP_REMINDER_EMAILS_SETTINGS_DOC,
  normalizeGroupReminderEmailsSettings,
  type GroupReminderEmailsSettings,
} from '@/config/groupReminderEmails';

export function useGroupReminderEmailsSettings(
  enabled: boolean = true
): GroupReminderEmailsSettings {
  return useAdminSettingsDoc(
    GROUP_REMINDER_EMAILS_SETTINGS_DOC,
    normalizeGroupReminderEmailsSettings,
    DEFAULT_GROUP_REMINDER_EMAILS_SETTINGS,
    enabled
  ).settings;
}
