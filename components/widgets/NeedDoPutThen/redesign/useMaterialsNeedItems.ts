import { useMemo } from 'react';
import type {
  Dashboard,
  MaterialDefinition,
  MaterialsConfig,
  MaterialsGlobalConfig,
  NeedDoPutThenConfig,
  NeedDoPutThenTile,
  WidgetData,
} from '@/types';
import {
  useDashboardActions,
  useDashboardCanvasSelector,
  useDashboardCanvasStateGetter,
} from '@/context/dashboardCanvasStore';
import { useAuth } from '@/context/useAuth';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { followConnection, followLeaderId } from '@/utils/connectionEngine';
import { getMaterialMap } from '@/components/widgets/MaterialsWidget/constants';
import { DEFAULT_NEED_ITEMS } from '../constants';

/** The Materials widget this one Follows, or null. */
export const followedMaterials = (
  board: Pick<Dashboard, 'connections' | 'widgets'> | null | undefined,
  widgetId: string
): WidgetData | null => {
  if (!board) return null;
  const id = followLeaderId(board.connections, board.widgets, widgetId);
  const leader = id ? board.widgets.find((w) => w.id === id) : undefined;
  return leader?.type === 'materials' ? leader : null;
};

const toTile = (m: MaterialDefinition): NeedDoPutThenTile => ({
  id: m.id,
  label: m.label,
  icon: m.icon,
  color: m.color,
});

/** The leader's shown materials as Need tiles, in its order; unknown ids drop out. */
export const materialsToNeedTiles = (
  config: MaterialsConfig,
  map: ReadonlyMap<string, MaterialDefinition>
): NeedDoPutThenTile[] =>
  (config.activeItems ?? []).flatMap((id) => {
    const m = map.get(id);
    return m ? [toTile(m)] : [];
  });

/** Catalog ids whose names match this widget's Need items, so a new Materials widget starts with them. */
export const materialIdsForNeedItems = (
  tiles: readonly NeedDoPutThenTile[],
  map: ReadonlyMap<string, MaterialDefinition>
): string[] => {
  const byLabel = new Map<string, string>();
  for (const m of map.values()) {
    const key = m.label.trim().toLowerCase();
    if (!byLabel.has(key)) byLabel.set(key, m.id);
  }
  const ids = tiles
    .filter((t) => t.checked !== false)
    .map((t) => byLabel.get(t.label.trim().toLowerCase()))
    .filter((id): id is string => !!id);
  return [...new Set(ids)];
};

/** Every material this teacher can pick, as Need tiles. */
export const useMaterialCatalogTiles = (): NeedDoPutThenTile[] => {
  const { featurePermissions, customMaterials } = useAuth();
  const adminConfig = featurePermissions.find(
    (p) => p.widgetType === 'materials'
  )?.config as Partial<MaterialsGlobalConfig> | undefined;
  return useMemo(
    () =>
      [
        ...getMaterialMap(adminConfig, {
          teacherMaterials: customMaterials,
        }).values(),
      ].map(toTile),
    [adminConfig, customMaterials]
  );
};

/** Need items from a Materials widget this one follows, or null when not connected. */
export const useMaterialsNeedItems = (
  widget: WidgetData
): {
  items: NeedDoPutThenTile[];
  /** The leader's offered materials, for the picker. */
  offered: NeedDoPutThenTile[];
  leaderId: string;
  toggle: (id: string) => void;
} | null => {
  const connectionsOn = useConnectionsEnabled();
  const { updateWidget } = useDashboardActions();
  const leader = useDashboardCanvasSelector((s) =>
    connectionsOn ? followedMaterials(s.activeDashboard, widget.id) : null
  );
  const { featurePermissions, customMaterials } = useAuth();
  const adminConfig = featurePermissions.find(
    (p) => p.widgetType === 'materials'
  )?.config as Partial<MaterialsGlobalConfig> | undefined;
  const leaderConfig = leader?.config as MaterialsConfig | undefined;
  return useMemo(() => {
    if (!leader || !leaderConfig) return null;
    const map = getMaterialMap(adminConfig, {
      teacherMaterials: customMaterials,
      snapshots: leaderConfig.customMaterialSnapshots,
    });
    const active = leaderConfig.activeItems ?? [];
    return {
      items: materialsToNeedTiles(leaderConfig, map),
      offered: (leaderConfig.selectedItems ?? []).flatMap((id) => {
        const m = map.get(id);
        return m ? [toTile(m)] : [];
      }),
      leaderId: leader.id,
      // Same toggle as the Materials widget's own tray.
      toggle: (id: string) =>
        updateWidget(leader.id, {
          config: {
            activeItems: active.includes(id)
              ? active.filter((a) => a !== id)
              : [...active, id],
          },
        }),
    };
  }, [leader, leaderConfig, adminConfig, customMaterials, updateWidget]);
};

/** One tap: Follow a free Materials widget on the board, or add one beside this widget. */
export const useLinkMaterials = (
  widget: WidgetData
): { canLink: boolean; link: () => void } => {
  const connectionsOn = useConnectionsEnabled();
  const { addWidget, updateDashboard } = useDashboardActions();
  const readOnly = useDashboardCanvasSelector((s) => s.isActiveBoardReadOnly);
  const following = useDashboardCanvasSelector(
    (s) =>
      !!s.activeDashboard &&
      !!followLeaderId(
        s.activeDashboard.connections,
        s.activeDashboard.widgets,
        widget.id
      )
  );
  const hasBoard = useDashboardCanvasSelector((s) => !!s.activeDashboard);
  const getState = useDashboardCanvasStateGetter();
  const { featurePermissions, customMaterials } = useAuth();
  const canLink = connectionsOn && !readOnly && !following && hasBoard;
  const link = () => {
    const board = getState().activeDashboard;
    if (!canLink || !board) return;
    const existing = board.widgets.find((w) => w.type === 'materials');
    const leaderId = existing?.id ?? crypto.randomUUID();
    if (!existing) {
      const map = getMaterialMap(
        featurePermissions.find((p) => p.widgetType === 'materials')?.config,
        { teacherMaterials: customMaterials }
      );
      const need =
        (widget.config as NeedDoPutThenConfig).needItems ?? DEFAULT_NEED_ITEMS;
      const ids = materialIdsForNeedItems(need, map);
      addWidget('materials', {
        id: leaderId,
        x: widget.x + widget.w + 20,
        y: widget.y,
        ...(ids.length > 0 && {
          config: { selectedItems: ids, activeItems: ids },
        }),
      });
    }
    updateDashboard({
      connections: [
        ...(board.connections ?? []),
        followConnection(leaderId, widget.id),
      ],
    });
  };
  return { canLink, link };
};
