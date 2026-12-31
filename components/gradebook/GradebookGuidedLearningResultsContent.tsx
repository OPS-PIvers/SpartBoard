import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { GuidedLearningSet } from '@/types';
import { useAuth } from '@/context/useAuth';
import { loadBuildingSet, useGuidedLearning } from '@/hooks/useGuidedLearning';
import { useGuidedLearningAssignments } from '@/hooks/useGuidedLearningAssignments';
import { normalizeGuidedLearningSet } from '@/components/widgets/GuidedLearning/utils/setMigration';
import { withFrozenAnswerKeys } from '@/components/widgets/GuidedLearning/utils/resultsScoring';
import { logError } from '@/utils/logError';
import { Spinner } from '@/components/common/Spinner';
import type { ResultsClass } from '@/utils/gradebook/resultsView';
import { lazyNamed } from '@/utils/lazyNamed';

const GuidedLearningResults = lazyNamed(
  () =>
    import('@/components/widgets/GuidedLearning/components/GuidedLearningResults'),
  'GuidedLearningResults'
);

interface Props {
  sessionId: string;
  initialClass?: ResultsClass | null;
  onClose: () => void;
}

const Centered: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="h-full flex items-center justify-center gap-2 text-slate-300">
    {children}
  </div>
);

export const GradebookGuidedLearningResultsContent: React.FC<Props> = ({
  sessionId,
  initialClass,
  onClose,
}) => {
  const { user, canAccessFeature } = useAuth();
  const { sets, buildingSets, loading, buildingLoading, loadSetData } =
    useGuidedLearning(user?.uid);
  const { assignments, loading: assignmentsLoading } =
    useGuidedLearningAssignments(user?.uid, canAccessFeature('assigned-tab'));
  const assignment = assignments.find((a) => a.sessionId === sessionId);
  const [loaded, setLoaded] = useState<{
    setId: string;
    set: GuidedLearningSet | null;
  } | null>(null);

  const ready = !loading && !buildingLoading && !assignmentsLoading;
  const setId = assignment?.setId ?? null;
  const driveFileId = sets.find((s) => s.id === setId)?.driveFileId;
  const buildingEntry = buildingSets.find((s) => s.id === setId);

  useEffect(() => {
    if (!ready || !setId) return;
    let cancelled = false;
    const load = buildingEntry
      ? loadBuildingSet(setId)
      : driveFileId
        ? loadSetData(driveFileId).then(normalizeGuidedLearningSet)
        : Promise.resolve(null);
    load
      .then((set) => {
        if (!cancelled) setLoaded({ setId, set: set ?? null });
      })
      .catch((err: unknown) => {
        logError('GradebookGuidedLearningResults.loadSet', err, { sessionId });
        if (!cancelled) setLoaded({ setId, set: null });
      });
    return () => {
      cancelled = true;
    };
  }, [ready, setId, driveFileId, buildingEntry, loadSetData, sessionId]);

  const answerKeys = assignment?.answerKeys;
  const set = useMemo(
    () =>
      loaded?.setId === setId && loaded.set
        ? withFrozenAnswerKeys(loaded.set, answerKeys)
        : null,
    [loaded, setId, answerKeys]
  );

  if (ready && !setId) {
    return (
      <Centered>
        <AlertTriangle className="w-4 h-4" aria-hidden />
        Assignment not found.
      </Centered>
    );
  }
  if (loaded?.setId === setId && !loaded.set) {
    return (
      <Centered>
        <AlertTriangle className="w-4 h-4" aria-hidden />
        Could not load this activity.
      </Centered>
    );
  }
  if (!set) {
    return (
      <Centered>
        <Spinner size="md" />
      </Centered>
    );
  }
  return (
    <Suspense
      fallback={
        <Centered>
          <Spinner size="md" />
        </Centered>
      }
    >
      <GuidedLearningResults
        set={set}
        sessionId={sessionId}
        initialClass={initialClass?.key}
        onClose={onClose}
        ended={assignment?.status === 'archived'}
      />
    </Suspense>
  );
};
