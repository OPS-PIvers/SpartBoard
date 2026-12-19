export const ROSTER_GROUPS_INTEGRATION_SETTINGS_DOC =
  'roster_groups_integration';

export interface RosterGroupsIntegrationSettings {
  enabled: boolean;
}

export const DEFAULT_ROSTER_GROUPS_INTEGRATION_SETTINGS: RosterGroupsIntegrationSettings =
  {
    enabled: false,
  };

export function normalizeRosterGroupsIntegrationSettings(
  raw: unknown
): RosterGroupsIntegrationSettings {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_ROSTER_GROUPS_INTEGRATION_SETTINGS;
  }
  const enabled = (raw as { enabled?: unknown }).enabled;
  return { enabled: enabled === true };
}
