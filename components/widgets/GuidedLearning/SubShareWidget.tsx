import React, { Suspense, lazy, useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { Compass, Lock } from 'lucide-react';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SubLaunchPanel } from '@/components/subs/SubLaunchPanel';
import { useShareKey } from '@/hooks/useShareContent';
import { normalizeGuidedLearningSet } from './utils/setMigration';
import type {
  GuidedLearningConfig,
  GuidedLearningSet,
  SubShareGuidedLearningPayload,
  WidgetData,
} from '@/types';
import { Spinner } from '@/components/common/Spinner';

const LazySpinner: React.FC = () => (
  <div className="h-full flex items-center justify-center">
    <Spinner
      size="ml"
      style={{ width: 'min(32px, 8cqmin)', height: 'min(32px, 8cqmin)' }}
      className="text-indigo-400"
    />
  </div>
);

const GuidedLearningPlayer = lazy(() =>
  import('./components/GuidedLearningPlayer').then((m) => ({
    default: m.GuidedLearningPlayer,
  }))
);

function useBuildingSet(setId: string | null | undefined, when: boolean) {
  const wanted = when && setId ? setId : null;
  const [state, setState] = useState<{
    id: string | null;
    set: GuidedLearningSet | null;
    loading: boolean;
  }>({ id: null, set: null, loading: false });

  if (state.id !== wanted) {
    setState({ id: wanted, set: null, loading: wanted !== null });
  }

  useEffect(() => {
    if (!wanted) return;
    let live = true;
    getDoc(doc(db, 'building_guided_learning', wanted))
      .then((snap) => {
        if (!live) return;
        setState({
          id: wanted,
          set: snap.exists()
            ? normalizeGuidedLearningSet(snap.data() as GuidedLearningSet)
            : null,
          loading: false,
        });
      })
      .catch((err: unknown) => {
        logError('SubShareGuidedLearningWidget.buildingSet', err, {
          setId: wanted,
        });
        if (live) setState({ id: wanted, set: null, loading: false });
      });
    return () => {
      live = false;
    };
  }, [wanted]);

  return state.id === wanted
    ? { set: state.set, loading: state.loading }
    : { set: null, loading: wanted !== null };
}

export const SubShareGuidedLearningWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const config = widget.config as GuidedLearningConfig;
  const { status, payload } = useShareKey<SubShareGuidedLearningPayload>(
    'guidedLearning',
    config.playerSetId
  );
  const building = useBuildingSet(
    config.playerSetId,
    status === 'missing' || status === 'denied'
  );

  const set = payload?.set ?? building.set;
  if (set) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1">
          <Suspense fallback={<LazySpinner />}>
            <GuidedLearningPlayer
              set={set as GuidedLearningSet}
              revealAnswers
            />
          </Suspense>
        </div>
        {/* A building set has no library copy to start from, so no Launch. */}
        {payload?.set && !payload.building && (
          <SubLaunchPanel
            kind="guidedLearning"
            widgetId={widget.id}
            itemId={config.playerSetId ?? null}
            label="guided activity"
          />
        )}
      </div>
    );
  }
  if (building.loading) {
    return (
      <ScaledEmptyState icon={Compass} title="Loading the guided activity" />
    );
  }
  if (status === 'denied') {
    return (
      <ScaledEmptyState
        icon={Lock}
        title="Not shared with you"
        subtitle="Shared with other substitutes only."
      />
    );
  }
  if (status === 'loading') {
    return (
      <ScaledEmptyState icon={Compass} title="Loading the guided activity" />
    );
  }
  return (
    <ScaledEmptyState
      icon={Compass}
      title="No guided activity"
      subtitle="Your teacher did not leave one open on this widget."
    />
  );
};
