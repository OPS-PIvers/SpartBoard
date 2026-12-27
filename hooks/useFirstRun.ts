import { useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { useGettingStartedProgress } from '@/hooks/useGettingStarted';
import { isQuietStart, QUIET_START_MS } from '@/utils/gettingStartedProgress';

export interface FirstRunState {
  welcomePending: boolean;
  starterBoardPending: boolean;
  quiet: boolean;
  firstRun: boolean;
}

export function useFirstRun(): FirstRunState {
  const { user } = useAuth();
  const { progress, loading } = useGettingStartedProgress(user?.uid);
  const [now] = useState(Date.now);
  const firstWeek =
    progress.firstSignInAt !== undefined &&
    now - progress.firstSignInAt < QUIET_START_MS;
  return {
    welcomePending: !loading && progress.welcome === 'pending' && firstWeek,
    starterBoardPending:
      !loading && progress.starterBoard === 'pending' && firstWeek,
    quiet: loading || isQuietStart(progress, now),
    firstRun: progress.firstSignInAt !== undefined,
  };
}
