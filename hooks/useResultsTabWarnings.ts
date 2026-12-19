import { useEffect, useRef } from 'react';
import { doc, increment, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { isHandedOff } from '@/utils/attemptHandOff';

interface UseResultsTabWarningsArgs {
  enabled: boolean;
  threshold: number;
  currentWarnings: number;
  lockedOut?: boolean;
  responseDocPath: string;
}

export function useResultsTabWarnings({
  enabled,
  threshold,
  currentWarnings,
  lockedOut,
  responseDocPath,
}: UseResultsTabWarningsArgs): void {
  const wasHiddenRef = useRef(false);
  const currentWarningsRef = useRef(currentWarnings);
  const prevCurrentWarningsRef = useRef(currentWarnings);
  useEffect(() => {
    const prev = prevCurrentWarningsRef.current;
    prevCurrentWarningsRef.current = currentWarnings;
    currentWarningsRef.current = currentWarnings;
    pendingDeltaRef.current =
      currentWarnings > prev
        ? Math.max(0, pendingDeltaRef.current - (currentWarnings - prev))
        : 0;
  }, [currentWarnings]);

  const pendingDeltaRef = useRef(0);

  useEffect(() => {
    if (!enabled || lockedOut) return undefined;
    wasHiddenRef.current = false;

    const incrementOnce = async () => {
      // Leaving for the host's pop out isn't a warning.
      if (isHandedOff()) return;
      pendingDeltaRef.current += 1;
      const nextCount = currentWarningsRef.current + pendingDeltaRef.current;
      const update: Partial<{
        resultsTabWarnings: ReturnType<typeof increment>;
        resultsLockedOut: boolean;
        resultsLockedOutAt: number;
      }> = {
        resultsTabWarnings: increment(1),
      };
      if (nextCount >= threshold) {
        update.resultsLockedOut = true;
        update.resultsLockedOutAt = Date.now();
      }
      try {
        await updateDoc(doc(db, responseDocPath), update);
      } catch (e) {
        logError('useResultsTabWarnings.update', e, {
          responseDocPath,
          nextCount,
          threshold,
        });
      }
    };

    const handleVisibility = () => {
      const hidden = document.visibilityState === 'hidden';
      if (hidden) {
        wasHiddenRef.current = true;
        return;
      }
      if (wasHiddenRef.current) {
        wasHiddenRef.current = false;
        void incrementOnce();
      }
    };

    const handleBlur = () => {
      wasHiddenRef.current = true;
    };
    const handleFocus = () => {
      if (wasHiddenRef.current) {
        wasHiddenRef.current = false;
        void incrementOnce();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
    // `currentWarnings` is intentionally excluded — mirrored via
    // `currentWarningsRef` above. Re-subscribing on every increment would
    // reset `wasHiddenRef` and drop subsequent hidden-state observations.
  }, [enabled, lockedOut, threshold, responseDocPath]);
}
