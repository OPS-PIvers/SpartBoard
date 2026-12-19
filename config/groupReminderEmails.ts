export const GROUP_REMINDER_EMAILS_SETTINGS_DOC = 'group_reminder_emails';

export interface GroupReminderEmailsSettings {
  enabled: boolean;
}

export const DEFAULT_GROUP_REMINDER_EMAILS_SETTINGS: GroupReminderEmailsSettings =
  { enabled: false };

export function normalizeGroupReminderEmailsSettings(
  raw: unknown
): GroupReminderEmailsSettings {
  if (!raw || typeof raw !== 'object')
    return DEFAULT_GROUP_REMINDER_EMAILS_SETTINGS;
  return { enabled: (raw as { enabled?: unknown }).enabled === true };
}
