import { useCallback, useSyncExternalStore } from 'react';
import { isWebTourSet } from '@/components/widgets/GuidedLearning/utils/liveTour';
import {
  getToursVersion,
  readPublishedTour,
  watchTours,
} from '@/components/tours/publishedTours';
import { webTourSite } from './tourLinks';

export function useWebTourSites(
  setIds: readonly string[]
): ReadonlyMap<string, string> {
  const key = [...new Set(setIds)].sort().join(',');
  const subscribe = useCallback(
    (onChange: () => void) =>
      key ? watchTours(key.split(','), onChange) : () => undefined,
    [key]
  );
  useSyncExternalStore(subscribe, getToursVersion, getToursVersion);
  const sites = new Map<string, string>();
  for (const id of key ? key.split(',') : []) {
    const set = readPublishedTour(id).tour?.set;
    if (set && isWebTourSet(set)) sites.set(id, webTourSite(set) ?? '');
  }
  return sites;
}
