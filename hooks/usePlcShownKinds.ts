import { useContext, useMemo } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import {
  PLC_VIDEO_RESULTS_FEATURE,
  type ShownPlcKinds,
} from '@/utils/plcVideoResults';

export function usePlcShownKinds(flashcards: boolean): ShownPlcKinds {
  const videoResults =
    useContext(AuthContext)?.canAccessFeature?.(PLC_VIDEO_RESULTS_FEATURE) ===
    true;
  return useMemo(
    () => ({ flashcards, videoResults }),
    [flashcards, videoResults]
  );
}
