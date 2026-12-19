import React, { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { ToastContainer } from '@/components/common/ToastContainer';
import { DashboardContext } from '@/context/DashboardContextValue';
import { WidgetBuildingOverrideContext } from '@/context/WidgetBuildingContextValue';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import {
  SubShareHostContext,
  type SubShareHostValue,
} from '@/context/SubShareHostContextValue';
import { useSubShareContentLoader } from '@/hooks/useSubShareContentLoader';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { Dashboard, WidgetData, Toast } from '@/types';
import { buildReadOnlyDashboardValue } from './readOnlyDashboardValue';
import { publishSubsTourRosters } from './tours/subsTourRosters';
import {
  SubsControlContext,
  type SubsControlContextValue,
} from './SubsControlContext';
import type { SubstituteShareDoc } from '@/hooks/useSubstituteShares';
import type { SubstituteShareRoster } from '@/types';
import type { SubstituteRosterState } from '@/hooks/useSubstituteRosters';
import {
  mergeWidgetsPII,
  type DashboardPiiSupplement,
} from '@/utils/dashboardPII';

interface SubsDashboardProviderProps {
  share: SubstituteShareDoc;
  rosterState?: SubstituteRosterState;
  boardKey?: string;
  contentShareId?: string;
  contentVersion?: number;
  contentBoardId?: string;
  names?: DashboardPiiSupplement;
  children: React.ReactNode;
}

const NO_SHARED_ROSTERS: SubstituteShareRoster[] = [];

const NO_ROSTERS: SubstituteRosterState = {
  rosters: [],
  status: 'none',
  loadRosters: () => Promise.resolve(),
  names: null,
};

function cloneInitialWidgets(source: WidgetData[]): WidgetData[] {
  return structuredClone(source);
}

export const SubsDashboardProvider: React.FC<SubsDashboardProviderProps> = ({
  share,
  rosterState = NO_ROSTERS,
  boardKey: boardKeyProp,
  contentShareId,
  contentVersion = 0,
  contentBoardId,
  names,
  children,
}) => {
  const { rosters, status: rosterStatus, loadRosters } = rosterState;
  useLayoutEffect(() => {
    publishSubsTourRosters(rosters);
    return () => publishSubsTourRosters(null);
  }, [rosters]);
  const [selectedRosterId, setSelectedRosterId] = useState<string | null>(null);
  const viewerRosterId = rosters.some((r) => r.id === selectedRosterId)
    ? selectedRosterId
    : (rosters[0]?.id ?? null);

  const boardKey = boardKeyProp ?? share.shareId;
  const scrubbedSeed = share.initialState ?? share.widgets ?? [];
  const seed = names ? mergeWidgetsPII(scrubbedSeed, names) : scrubbedSeed;

  const [initialByBoard, setInitialByBoard] = useState<
    ReadonlyMap<string, WidgetData[]>
  >(() => new Map([[boardKey, seed]]));

  const [widgetsByBoard, setWidgetsByBoard] = useState<
    ReadonlyMap<string, WidgetData[]>
  >(() => new Map([[boardKey, cloneInitialWidgets(seed)]]));

  const [fallbackCreatedAt] = useState<number>(() => Date.now());

  const [prev, setPrev] = useState({ shareId: share.shareId, boardKey });
  if (prev.shareId !== share.shareId) {
    setPrev({ shareId: share.shareId, boardKey });
    setInitialByBoard(new Map([[boardKey, seed]]));
    setWidgetsByBoard(new Map([[boardKey, cloneInitialWidgets(seed)]]));
  } else if (prev.boardKey !== boardKey) {
    setPrev({ shareId: share.shareId, boardKey });
    if (!widgetsByBoard.has(boardKey)) {
      setInitialByBoard((m) => new Map(m).set(boardKey, seed));
      setWidgetsByBoard((m) =>
        new Map(m).set(boardKey, cloneInitialWidgets(seed))
      );
    }
  }

  const [prevNames, setPrevNames] = useState(names);
  if (prevNames !== names) {
    setPrevNames(names);
    if (names) {
      const fold = (m: ReadonlyMap<string, WidgetData[]>) => {
        const current = m.get(boardKey);
        if (!current) return m;
        return new Map(m).set(boardKey, mergeWidgetsPII(current, names));
      };
      setInitialByBoard(fold);
      setWidgetsByBoard(fold);
    }
  }

  const widgets = widgetsByBoard.get(boardKey) ?? seed;

  const applyToBoard = useCallback(
    (update: (current: WidgetData[]) => WidgetData[]) => {
      setWidgetsByBoard((m) => {
        const current = m.get(boardKey);
        if (!current) return m;
        return new Map(m).set(boardKey, update(current));
      });
    },
    [boardKey]
  );

  const [toasts, setToasts] = useState<Toast[]>([]);
  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);
  const addToast = useCallback(
    (
      message: string,
      type: Toast['type'] = 'info',
      action?: Toast['action']
    ) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev, { id, message, type, action }]);
      setTimeout(() => removeToast(id), action ? 10000 : 3000);
    },
    [removeToast]
  );

  const resetWidgets = useCallback(() => {
    const base = initialByBoard.get(boardKey);
    if (!base) return;
    applyToBoard(() => cloneInitialWidgets(base));
  }, [applyToBoard, boardKey, initialByBoard]);

  const updateWidget = useCallback(
    (id: string, updates: Partial<WidgetData>) => {
      applyToBoard((current) =>
        current.map((w) => {
          if (w.id !== id) return w;
          const mergedConfig = updates.config
            ? { ...w.config, ...updates.config }
            : w.config;
          return { ...w, ...updates, config: mergedConfig };
        })
      );
    },
    [applyToBoard]
  );

  const bringToFront = useCallback(
    (id: string) => {
      applyToBoard((current) => {
        const maxZ = current.reduce((acc, w) => Math.max(acc, w.z ?? 0), 0);
        return current.map((w) =>
          w.id === id && (w.z ?? 0) < maxZ ? { ...w, z: maxZ + 1 } : w
        );
      });
    },
    [applyToBoard]
  );

  const activeDashboard = useMemo<Dashboard>(
    () => ({
      id: share.shareId,
      name: share.name ?? 'Substitute board',
      background: share.background ?? '',
      widgets,
      createdAt: share.createdAt ?? fallbackCreatedAt,
      settings: share.settings,
      globalStyle: share.globalStyle,
      libraryOrder: share.libraryOrder ?? [],
      sharedGroups: share.sharedGroups,
      annotationOverlay: share.annotationOverlay,
      viewportWidth: share.viewportWidth,
      viewportHeight: share.viewportHeight,
    }),
    [
      share.shareId,
      share.name,
      share.background,
      share.createdAt,
      share.settings,
      share.globalStyle,
      share.libraryOrder,
      share.sharedGroups,
      share.annotationOverlay,
      share.viewportWidth,
      share.viewportHeight,
      fallbackCreatedAt,
      widgets,
    ]
  );

  const value = useMemo<DashboardContextValue>(
    () =>
      buildReadOnlyDashboardValue({
        activeDashboard,
        isActiveBoardReadOnly: true,
        updateWidget,
        bringToFront,
        rosters,
        viewerRosterId,
        setViewerRoster: setSelectedRosterId,
        toasts,
        addToast,
        removeToast,
      }),
    [
      activeDashboard,
      updateWidget,
      bringToFront,
      rosters,
      viewerRosterId,
      toasts,
      addToast,
      removeToast,
    ]
  );

  const buildingOverride = share.buildingId ?? null;
  const shareContent = useSubShareContentLoader(
    contentShareId ?? null,
    contentVersion,
    contentBoardId ?? null,
    share.sharedRosters ?? NO_SHARED_ROSTERS
  );

  const teacherName = share.originalAuthorName?.trim().length
    ? share.originalAuthorName.trim()
    : null;
  const hostValue = useMemo<SubShareHostValue>(
    () => ({ teacherName }),
    [teacherName]
  );

  const controlValue = useMemo<SubsControlContextValue>(
    () => ({ resetWidgets, rosterStatus, loadRosters }),
    [resetWidgets, rosterStatus, loadRosters]
  );

  return (
    <DashboardContext.Provider value={value}>
      <SubsControlContext.Provider value={controlValue}>
        <WidgetBuildingOverrideContext.Provider value={buildingOverride}>
          <SubShareContentContext.Provider value={shareContent}>
            <SubShareHostContext.Provider value={hostValue}>
              {children}
              <ToastContainer />
            </SubShareHostContext.Provider>
          </SubShareContentContext.Provider>
        </WidgetBuildingOverrideContext.Provider>
      </SubsControlContext.Provider>
    </DashboardContext.Provider>
  );
};
