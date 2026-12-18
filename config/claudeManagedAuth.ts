export const CLAUDE_MANAGED_AUTH_SETTINGS_DOC = 'claude_managed_auth';

export interface ClaudeManagedAuthSettings {
  enabled: boolean;
}

export function normalizeClaudeManagedAuthSettings(
  raw: unknown
): ClaudeManagedAuthSettings {
  if (!raw || typeof raw !== 'object') return { enabled: false };
  return { enabled: (raw as { enabled?: unknown }).enabled === true };
}

export function isValidManagedAuthIssuer(raw: string): boolean {
  if (raw.length > 300 || !/^https:\/\/[^\s?#@]+$/.test(raw)) return false;
  try {
    const url = new URL(raw);
    return (
      url.protocol === 'https:' &&
      !url.port &&
      url.hostname.includes('.') &&
      !url.hostname.startsWith('[') &&
      !/^[\d.]+$/.test(url.hostname) &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password &&
      !/\s/.test(raw)
    );
  } catch {
    return false;
  }
}
