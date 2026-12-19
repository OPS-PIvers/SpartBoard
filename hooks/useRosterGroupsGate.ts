import { useAuth } from '@/context/useAuth';
import { useRosterGroupsIntegrationSettings } from '@/hooks/useRosterGroupsIntegrationSettings';

export function useRosterGroupsGate(): boolean {
  const { canAccessFeature } = useAuth();
  const rollout = useRosterGroupsIntegrationSettings();
  return rollout.enabled && canAccessFeature('roster-groups');
}
