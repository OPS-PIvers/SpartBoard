import { useAdminSettingsDoc } from '@/hooks/useAdminSettingsDoc';
import {
  DEFAULT_ROSTER_GROUPS_INTEGRATION_SETTINGS,
  ROSTER_GROUPS_INTEGRATION_SETTINGS_DOC,
  normalizeRosterGroupsIntegrationSettings,
  type RosterGroupsIntegrationSettings,
} from '@/config/rosterGroupsIntegration';

export function useRosterGroupsIntegrationSettings(
  enabled: boolean = true
): RosterGroupsIntegrationSettings {
  return useRosterGroupsIntegrationSettingsState(enabled).settings;
}

export function useRosterGroupsIntegrationSettingsState(
  enabled: boolean = true
): { settings: RosterGroupsIntegrationSettings; loaded: boolean } {
  return useAdminSettingsDoc(
    ROSTER_GROUPS_INTEGRATION_SETTINGS_DOC,
    normalizeRosterGroupsIntegrationSettings,
    DEFAULT_ROSTER_GROUPS_INTEGRATION_SETTINGS,
    enabled
  );
}
