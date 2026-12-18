import {
  createContext,
  use,
  useCallback,
  useContext,
  useRef,
  useSyncExternalStore,
} from 'react';
import type {
  ClassRoster,
  Dashboard,
  GlobalStyle,
  TourLayoutKeyframe,
} from '@/types';
import { DEFAULT_GLOBAL_STYLE } from '@/types';
import {
  DashboardContext,
  type DashboardContextValue,
} from './DashboardContextValue';

export interface DashboardCanvasState {
  activeDashboard: Dashboard | null;
  selectedWidgetId: string | null;
  selectedWidgetIds: string[];
  groupBuildMode: boolean;
  zoom: number;
  isActiveBoardReadOnly: boolean;
  rosters?: ClassRoster[];
}

export interface DashboardCanvasStore {
  getState: () => DashboardCanvasState;
  subscribe: (listener: () => void) => () => void;
  setStateFromRender: (next: DashboardCanvasState) => void;
  notify: () => void;
}

export function createDashboardCanvasStore(
  initial: DashboardCanvasState
): DashboardCanvasStore {
  let state = initial;
  const listeners = new Set<() => void>();

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setStateFromRender: (next) => {
      if (
        Object.is(state.activeDashboard, next.activeDashboard) &&
        Object.is(state.selectedWidgetId, next.selectedWidgetId) &&
        Object.is(state.selectedWidgetIds, next.selectedWidgetIds) &&
        Object.is(state.groupBuildMode, next.groupBuildMode) &&
        Object.is(state.zoom, next.zoom) &&
        Object.is(state.isActiveBoardReadOnly, next.isActiveBoardReadOnly) &&
        Object.is(state.rosters, next.rosters)
      ) {
        return;
      }
      state = next;
    },
    notify: () => {
      for (const listener of listeners) listener();
    },
  };
}

export type DashboardActions = Pick<
  DashboardContextValue,
  | 'addWidget'
  | 'updateWidget'
  | 'updateWidgets'
  | 'removeWidget'
  | 'undoWidgets'
  | 'recordWidgetSnapshot'
  | 'duplicateWidget'
  | 'bringToFront'
  | 'moveWidgetLayer'
  | 'addToast'
  | 'resetWidgetSize'
  | 'deleteAllWidgets'
  | 'ungroupWidgets'
  | 'groupWidgets'
  | 'setSelectedWidgetId'
  | 'setSelectedWidgetIds'
  | 'setGroupBuildMode'
  | 'setZoom'
  | 'addTourWidget'
  | 'commitTourWidgets'
  | 'discardTourWidgets'
  | 'setTourTransientSpawns'
  | 'updateDashboard'
>;

export const DashboardActionsContext = createContext<DashboardActions | null>(
  null
);

export const DashboardCanvasStoreContext =
  createContext<DashboardCanvasStore | null>(null);

const sliceFromLegacy = (
  value: DashboardContextValue
): DashboardCanvasState => ({
  activeDashboard: value.activeDashboard,
  selectedWidgetId: value.selectedWidgetId,
  selectedWidgetIds: value.selectedWidgetIds,
  groupBuildMode: value.groupBuildMode,
  zoom: value.zoom,
  isActiveBoardReadOnly: value.isActiveBoardReadOnly,
  rosters: value.rosters,
});

const noopSubscribe = (): (() => void) => () => undefined;

const getNullSnapshot = (): null => null;

export function useDashboardActions(): DashboardActions {
  const actions = useContext(DashboardActionsContext);
  if (actions) return actions;
  const legacy = use(DashboardContext);
  if (!legacy)
    throw new Error('useDashboard must be used within DashboardProvider');
  return legacy;
}

export function useDashboardCanvasSelector<T>(
  selector: (s: DashboardCanvasState) => T
): T {
  const store = useContext(DashboardCanvasStoreContext);

  const lastSnapshotRef = useRef<{ value: T } | null>(null);

  const subscribed = useSyncExternalStore<T | null>(
    store ? store.subscribe : noopSubscribe,
    store
      ? () => {
          const next = selector(store.getState());
          const cached = lastSnapshotRef.current;
          if (cached && Object.is(cached.value, next)) return cached.value;
          lastSnapshotRef.current = { value: next };
          return next;
        }
      : getNullSnapshot
  );

  if (store) return subscribed as T;
  const legacy = use(DashboardContext);
  if (!legacy)
    throw new Error('useDashboard must be used within DashboardProvider');
  return selector(sliceFromLegacy(legacy));
}

export function useGlobalStyle(): GlobalStyle {
  return useDashboardCanvasSelector(
    (s) => s.activeDashboard?.globalStyle ?? DEFAULT_GLOBAL_STYLE
  );
}

export function useIsActiveBoardReadOnly(): boolean {
  return useDashboardCanvasSelector((s) => s.isActiveBoardReadOnly);
}

export function useActiveBoardLinkedShareId(): string | null {
  return useDashboardCanvasSelector((s) =>
    s.activeDashboard?.linkedShareEnded
      ? null
      : (s.activeDashboard?.linkedShareId ?? null)
  );
}

export function useActiveBoardLinkedShareHostUid(): string | null {
  return useDashboardCanvasSelector(
    (s) => s.activeDashboard?.linkedShareHostUid ?? null
  );
}

export function useIsWidgetSelected(id: string): boolean {
  return useDashboardCanvasSelector((s) => s.selectedWidgetId === id);
}

export function useDashboardCanvasStateGetter(): () => DashboardCanvasState {
  const store = useContext(DashboardCanvasStoreContext);

  const legacyForFallback = store ? null : (use(DashboardContext) ?? null);

  return useCallback(() => {
    if (store) return store.getState();
    if (!legacyForFallback)
      throw new Error('useDashboard must be used within DashboardProvider');
    return sliceFromLegacy(legacyForFallback);
  }, [store, legacyForFallback]);
}

export type TourLayoutOverride = Omit<TourLayoutKeyframe, 'slot'> & {
  aspectRatio?: number;
};

type TourOverrides = ReadonlyMap<string, TourLayoutOverride>;

let tourOverrides: TourOverrides = new Map();
const tourOverrideListeners = new Set<() => void>();

const sameOverride = (a?: TourLayoutOverride, b?: TourLayoutOverride) =>
  a === b ||
  (!!a &&
    !!b &&
    a.xProp === b.xProp &&
    a.yProp === b.yProp &&
    a.wProp === b.wProp &&
    a.hProp === b.hProp &&
    a.aspectRatio === b.aspectRatio);

export function setTourLayoutOverrides(
  next: ReadonlyMap<string, TourLayoutOverride>
): void {
  const merged = new Map<string, TourLayoutOverride>();
  let changed = next.size !== tourOverrides.size;
  for (const [id, value] of next) {
    const prev = tourOverrides.get(id);
    if (prev && sameOverride(prev, value)) merged.set(id, prev);
    else {
      merged.set(id, value);
      changed = true;
    }
  }
  if (!changed) return;
  tourOverrides = merged;
  tourOverrideListeners.forEach((l) => l());
}

export function clearTourLayoutOverrides(): void {
  setTourLayoutOverrides(new Map());
}

export const getTourLayoutOverrides = (): TourOverrides => tourOverrides;

const subscribeTourOverrides = (listener: () => void) => {
  tourOverrideListeners.add(listener);
  return () => {
    tourOverrideListeners.delete(listener);
  };
};

export function useTourLayoutOverride(
  widgetId: string
): TourLayoutOverride | undefined {
  return useSyncExternalStore(
    subscribeTourOverrides,
    () => tourOverrides.get(widgetId),
    () => undefined
  );
}

export interface TourWidgetPatch {
  z?: number;
  restored?: true;
  hidden?: true;
}

type TourPatches = ReadonlyMap<string, TourWidgetPatch>;

let stepPatches: TourPatches = new Map();
let tourHidden: ReadonlySet<string> = new Set();
let tourPatches: TourPatches = new Map();
const tourPatchListeners = new Set<() => void>();
const tourHiddenListeners = new Set<() => void>();

const samePatch = (a?: TourWidgetPatch, b?: TourWidgetPatch) =>
  a === b ||
  (!!a &&
    !!b &&
    a.z === b.z &&
    a.restored === b.restored &&
    a.hidden === b.hidden);

let releasedRestores = new Set<string>();

const rebuildTourPatches = (): void => {
  const merged = new Map<string, TourWidgetPatch>();
  let changed = false;
  const put = (id: string, value: TourWidgetPatch) => {
    const prev = tourPatches.get(id);
    if (prev && samePatch(prev, value)) merged.set(id, prev);
    else {
      merged.set(id, value);
      changed = true;
    }
  };
  for (const [id, raw] of stepPatches) {
    const value =
      raw.restored && releasedRestores.has(id)
        ? { ...(raw.z === undefined ? {} : { z: raw.z }) }
        : raw;
    put(id, tourHidden.has(id) ? { ...value, hidden: true } : value);
  }
  for (const id of tourHidden) {
    if (!stepPatches.has(id)) put(id, { hidden: true });
  }
  if (!changed && merged.size === tourPatches.size) return;
  tourPatches = merged;
  tourPatchListeners.forEach((l) => l());
};

export function setTourWidgetPatches(
  next: ReadonlyMap<string, TourWidgetPatch>
): void {
  const steps = new Map<string, TourWidgetPatch>();
  for (const [id, { hidden: _hidden, ...rest }] of next) steps.set(id, rest);
  stepPatches = steps;
  rebuildTourPatches();
}

export function clearTourWidgetPatches(): void {
  releasedRestores = new Set();
  setTourWidgetPatches(new Map());
}

export function releaseTourRestore(widgetId: string): void {
  if (!stepPatches.get(widgetId)?.restored) return;
  releasedRestores = new Set(releasedRestores).add(widgetId);
  rebuildTourPatches();
}

export function setTourHidden(ids: Iterable<string>): void {
  const next = new Set(ids);
  if (
    next.size === tourHidden.size &&
    [...next].every((id) => tourHidden.has(id))
  )
    return;
  tourHidden = next;
  tourHiddenListeners.forEach((l) => l());
  rebuildTourPatches();
}

export function clearTourHidden(): void {
  setTourHidden([]);
}

export const getTourHidden = (): ReadonlySet<string> => tourHidden;

const subscribeTourHidden = (listener: () => void) => {
  tourHiddenListeners.add(listener);
  return () => {
    tourHiddenListeners.delete(listener);
  };
};

export function useTourHidden(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribeTourHidden,
    getTourHidden,
    getTourHidden
  );
}

export const getTourWidgetPatches = (): TourPatches => tourPatches;

const subscribeTourPatches = (listener: () => void) => {
  tourPatchListeners.add(listener);
  return () => {
    tourPatchListeners.delete(listener);
  };
};

export function useTourWidgetPatch(
  widgetId: string
): TourWidgetPatch | undefined {
  return useSyncExternalStore(
    subscribeTourPatches,
    () => tourPatches.get(widgetId),
    () => undefined
  );
}
