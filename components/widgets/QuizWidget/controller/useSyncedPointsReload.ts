import {
  useEffect,
  useEffectEvent,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { QuizAssignment, QuizConfig, QuizData } from '@/types';
import { logError } from '@/utils/logError';
import { stableStringify } from '@/utils/stableStringify';

interface UseSyncedPointsReloadArgs {
  config: Pick<QuizConfig, 'view' | 'activeAssignmentId'>;
  assignments: QuizAssignment[];
  loadKeyQuizFor: (assignment: QuizAssignment) => Promise<QuizData | null>;
  setLoadedQuizData: Dispatch<SetStateAction<QuizData | null>>;
}

export const useSyncedPointsReload = ({
  config,
  assignments,
  loadKeyQuizFor,
  setLoadedQuizData,
}: UseSyncedPointsReloadArgs) => {
  const shown =
    config.view === 'results' || config.view === 'monitor'
      ? assignments.find((a) => a.id === config.activeAssignmentId)
      : undefined;
  const shownId = shown?.id;
  const pointsKey = shown?.syncedPoints
    ? stableStringify(shown.syncedPoints)
    : undefined;
  const load = useEffectEvent(() =>
    shown ? loadKeyQuizFor(shown) : Promise.resolve(null)
  );
  useEffect(() => {
    if (!shownId || !pointsKey) return;
    let stale = false;
    load()
      .then((fresh) => {
        if (stale || !fresh) return;
        setLoadedQuizData((current) =>
          current && stableStringify(current) !== stableStringify(fresh)
            ? fresh
            : current
        );
      })
      .catch((err: unknown) =>
        logError('useSyncedPointsReload', err, { assignmentId: shownId })
      );
    return () => {
      stale = true;
    };
  }, [shownId, pointsKey, setLoadedQuizData]);
};
