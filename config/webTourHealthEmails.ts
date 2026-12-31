export const WEB_TOUR_HEALTH_EMAILS_SETTINGS_DOC = 'web_tour_health_emails';

export interface WebTourHealthEmailsSettings {
  enabled: boolean;
}

export const DEFAULT_WEB_TOUR_HEALTH_EMAILS_SETTINGS: WebTourHealthEmailsSettings =
  { enabled: false };

export function normalizeWebTourHealthEmailsSettings(
  raw: unknown
): WebTourHealthEmailsSettings {
  if (!raw || typeof raw !== 'object')
    return DEFAULT_WEB_TOUR_HEALTH_EMAILS_SETTINGS;
  return { enabled: (raw as { enabled?: unknown }).enabled === true };
}
