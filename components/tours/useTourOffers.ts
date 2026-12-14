import { useCallback, useContext, useSyncExternalStore } from 'react';
import type { WidgetType } from '@/types';
import type { HelpResourceItem } from '@/types/helpCenter';
import { AuthContext } from '@/context/AuthContextValue';
import { tourStepsOf } from './tourSession';
import {
  canUseTourWidgets,
  getToursVersion,
  isTourRunnable,
  loadRunnableTour,
  watchTours,
} from './publishedTours';

/** Reads the published snapshot fresh each time, so a newly published tour is offered without a reload. */
export const checkLiveTour = (
  setId: string,
  canUse?: (type: WidgetType) => boolean
): Promise<boolean> =>
  loadRunnableTour(setId)
    .then(
      (set) =>
        !!set && tourStepsOf(set).length > 0 && canUseTourWidgets(set, canUse)
    )
    .catch(() => false);

/** Building-set ids behind a widget type's Guided Learning help items. */
export const guideSetIds = (
  items: readonly HelpResourceItem[],
  widgetType?: WidgetType
): string[] =>
  items.flatMap((item) =>
    item.kind === 'guided-learning' &&
    item.setId &&
    (!widgetType || item.widgetTypes.includes(widgetType))
      ? [item.setId]
      : []
  );

/** The teacher's widget gate, read without useAuth for the same reason. */
export const useCanUseWidget = ():
  ((type: WidgetType) => boolean) | undefined =>
  useContext(AuthContext)?.canAccessWidget;

/** The first of these help items whose set has a live tour, once known. */
export const useLiveTourSet = (
  items: readonly HelpResourceItem[]
): string | null => useFirstLiveSet(guideSetIds(items));

/** Whether this building set has a live tour, once known. */
export const useHasLiveTour = (setId: string | undefined): boolean =>
  useFirstLiveSet(setId ? [setId] : []) !== null;

/** The first of these building sets with a runnable published tour, once known; null while disabled. */
export function useFirstRunnableTour(
  ids: readonly string[],
  enabled: boolean
): string | null {
  const idsKey = enabled ? ids.join(',') : '';
  const subscribe = useCallback(
    (onChange: () => void) =>
      idsKey ? watchTours(idsKey.split(','), onChange) : () => undefined,
    [idsKey]
  );
  useSyncExternalStore(subscribe, getToursVersion, getToursVersion);
  const canUse = useCanUseWidget();
  if (!idsKey) return null;
  return ids.find((id) => isTourRunnable(id, canUse) === true) ?? null;
}

const EMPTY_IDS: ReadonlySet<string> = new Set();

/** The subset of these building sets with a runnable published tour. */
export function useRunnableTourIds(
  ids: readonly string[]
): ReadonlySet<string> {
  const idsKey = [...ids].sort().join(',');
  const subscribe = useCallback(
    (onChange: () => void) =>
      idsKey ? watchTours(idsKey.split(','), onChange) : () => undefined,
    [idsKey]
  );
  useSyncExternalStore(subscribe, getToursVersion, getToursVersion);
  const canUse = useCanUseWidget();
  if (!idsKey) return EMPTY_IDS;
  return new Set(
    idsKey.split(',').filter((id) => isTourRunnable(id, canUse) === true)
  );
}

function useFirstLiveSet(ids: readonly string[]): string | null {
  return useFirstRunnableTour(ids, true);
}
