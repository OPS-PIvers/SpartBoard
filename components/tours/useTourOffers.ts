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

export const useCanUseWidget = ():
  ((type: WidgetType) => boolean) | undefined =>
  useContext(AuthContext)?.canAccessWidget;

export const useLiveTourSet = (
  items: readonly HelpResourceItem[]
): string | null => useFirstLiveSet(guideSetIds(items));

export const useHasLiveTour = (setId: string | undefined): boolean =>
  useFirstLiveSet(setId ? [setId] : []) !== null;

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
