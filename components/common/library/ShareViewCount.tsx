import React from 'react';
import { useAuth } from '@/context/useAuth';
import {
  useSessionViewCount,
  type ViewTrackingCollection,
} from '@/hooks/useSessionViewCount';
import { ViewCountBadge } from './ViewCountBadge';

export const ShareViewCount: React.FC<{
  collection: ViewTrackingCollection;
  sessionId: string;
}> = ({ collection, sessionId }) => {
  const { canAccessFeature } = useAuth();
  const trackingEnabled = canAccessFeature('share-link-tracking');
  const { count } = useSessionViewCount(collection, sessionId, trackingEnabled);
  return trackingEnabled ? <ViewCountBadge count={count} /> : null;
};
