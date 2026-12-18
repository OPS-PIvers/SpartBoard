import { useMemo } from 'react';
import { useInSubShare, useShareContent } from '@/hooks/useShareContent';
import type {
  ActivityWallSession,
  SubShareActivityWallPayload,
  SubShareActivityWallView,
} from '@/types';
import { mirrorSessionFromEntry } from '@/utils/activityWallNormalize';

export interface SubShareActivityWall {
  active: boolean;
  entry: SubShareActivityWallView | null;
  session: ActivityWallSession | null;
  loading: boolean;
}

export function useSubShareActivityWall(
  activityId: string | null | undefined
): SubShareActivityWall {
  const inShare = useInSubShare();
  const bundled = useShareContent<SubShareActivityWallPayload>(
    'activityWall',
    activityId
  );
  const payload = bundled.payload;
  const session = useMemo(
    () =>
      payload
        ? mirrorSessionFromEntry(payload.entry, payload.hostUid, {
            timelineDates: true,
          })
        : null,
    [payload]
  );
  return {
    active: inShare,
    entry: payload?.entry ?? null,
    session,
    loading: bundled.status === 'loading',
  };
}
