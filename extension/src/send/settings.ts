export const SEND_SETTINGS_KEY = 'sendButtonSettings';
const MAX_HIDDEN_HOSTS = 500;

export interface SendSettings {
  showOnPages: boolean;
  hiddenHosts: string[];
}

export const DEFAULT_SEND_SETTINGS: SendSettings = {
  showOnPages: true,
  hiddenHosts: [],
};

export function parseSendSettings(raw: unknown): SendSettings {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_SEND_SETTINGS;
  const r = raw as { showOnPages?: unknown; hiddenHosts?: unknown };
  return {
    showOnPages: r.showOnPages !== false,
    hiddenHosts: Array.isArray(r.hiddenHosts)
      ? r.hiddenHosts
          .filter((h): h is string => typeof h === 'string' && h.length > 0)
          .slice(0, MAX_HIDDEN_HOSTS)
      : [],
  };
}

export function siteOf(url: string | undefined): string | null {
  try {
    const parsed = new URL(url ?? '');
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.hostname.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

export function withHidden(
  settings: SendSettings,
  host: string,
  hidden: boolean
): SendSettings {
  const rest = settings.hiddenHosts.filter((h) => h !== host);
  return {
    ...settings,
    hiddenHosts: hidden ? [...rest, host].slice(-MAX_HIDDEN_HOSTS) : rest,
  };
}

export const buttonShown = (settings: SendSettings, url: string): boolean => {
  const host = siteOf(url);
  return (
    settings.showOnPages &&
    host !== null &&
    !settings.hiddenHosts.includes(host)
  );
};
