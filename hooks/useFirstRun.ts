import { useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { useGettingStartedProgress } from '@/hooks/useGettingStarted';
import { isQuietStart, QUIET_START_MS } from '@/utils/gettingStartedProgress';

export interface FirstRunState {
  welcomePending: boolean;
  quiet: boolean;
  firstRun: boolean;
}

export function useFirstRun(): FirstRunState {
  const { user } = useAuth();
  const { progress, loading } = useGettingStartedProgress(user?.uid);
  const [now] = useState(Date.now);
  return {
    welcomePending:
      !loading &&
      progress.welcome === 'pending' &&
      progress.firstSignInAt !== undefined &&
      now - progress.firstSignInAt < QUIET_START_MS,
    quiet: loading || isQuietStart(progress, now),
    firstRun: progress.firstSignInAt !== undefined,
  };
}
