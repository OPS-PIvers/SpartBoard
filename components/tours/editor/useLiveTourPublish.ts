import { useContext, useState } from 'react';
import type { GuidedLearningSet } from '@/types';
import { AuthContext } from '@/context/AuthContextValue';
import { logError } from '@/utils/logError';
import {
  publishTour,
  usePublishedTour,
} from '@/components/tours/publishedTours';
import {
  tourPublishStatus,
  type TourPublishStatus,
} from '@/components/tours/tourSnapshot';
import {
  tourHealthOf,
  type TourStepHealth,
} from '@/components/tours/tourHealth';
import { getTourEdit } from './tourEditStore';
import {
  LIVE_TOUR_FRESHSERVICE_FEATURE,
  refreshLiveTourArticle,
} from '@/components/tours/web/freshservice';
import type { TourEditorSession } from './useTourEditorSession';

export interface LiveTourPublish {
  status: TourPublishStatus | null;
  publishedAt: number | null;
  publishedSet: GuidedLearningSet | null | undefined;
  publishing: boolean;
  failed: boolean;
  broken: TourStepHealth[];
  confirming: boolean;
  publish: () => void;
  cancel: () => void;
}

export function useLiveTourPublish(
  session: TourEditorSession
): LiveTourPublish {
  const auth = useContext(AuthContext);
  const uid = auth?.user?.uid;
  const fresh =
    auth?.isAdmin === true &&
    auth.canAccessFeature(LIVE_TOUR_FRESHSERVICE_FEATURE);
  const { set } = session;
  const { loaded, tour } = usePublishedTour(set.id);
  const [confirming, setConfirming] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [failed, setFailed] = useState(false);
  const broken = tourHealthOf(set).filter((h) => h.problem !== null);

  const run = async () => {
    if (!uid) return;
    setConfirming(false);
    setPublishing(true);
    setFailed(false);
    try {
      const saved = await session.flush();
      const latest = getTourEdit()?.set;
      if (saved && latest) {
        await publishTour(latest, uid, tour?.audience);
        if (fresh) void refreshLiveTourArticle(latest.id);
      }
    } catch (err) {
      logError('useLiveTourPublish', err, { setId: set.id });
      setFailed(true);
    } finally {
      setPublishing(false);
    }
  };

  return {
    status: loaded && uid ? tourPublishStatus(set, tour) : null,
    publishedAt: tour && tour.publishedAt > 0 ? tour.publishedAt : null,
    publishedSet: loaded ? (tour?.set ?? null) : undefined,
    publishing,
    failed,
    broken,
    confirming,
    publish: () => (broken.length > 0 ? setConfirming(true) : void run()),
    cancel: () => setConfirming(false),
  };
}
