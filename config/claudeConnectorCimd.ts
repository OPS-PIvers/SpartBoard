export const CLAUDE_CONNECTOR_CIMD_SETTINGS_DOC = 'claude_connector_cimd';

export interface ClaudeConnectorCimdSettings {
  enabled: boolean;
}

export function normalizeClaudeConnectorCimdSettings(
  raw: unknown
): ClaudeConnectorCimdSettings {
  if (!raw || typeof raw !== 'object') return { enabled: false };
  return { enabled: (raw as { enabled?: unknown }).enabled === true };
}
