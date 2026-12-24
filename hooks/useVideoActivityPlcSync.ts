import { useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import type { UseVideoActivityResult } from '@/hooks/useVideoActivity';
import { PLC_VIDEO_RESULTS_FEATURE } from '@/utils/plcVideoResults';

export function useVideoActivityPlcSync({
  attachSyncLinkage,
  detachSyncLinkage,
}: Pick<UseVideoActivityResult, 'attachSyncLinkage' | 'detachSyncLinkage'>) {
  const { canAccessFeature } = useAuth();
  const enabled = canAccessFeature(PLC_VIDEO_RESULTS_FEATURE);
  return useMemo(
    () => (enabled ? { attachSyncLinkage, detachSyncLinkage } : undefined),
    [enabled, attachSyncLinkage, detachSyncLinkage]
  );
}
