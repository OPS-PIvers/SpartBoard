import { useMemo } from 'react';
import type {
  Dashboard,
  MaterialDefinition,
  MaterialsConfig,
  MaterialsGlobalConfig,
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

/** The leader's shown materials as Need tiles, in its order; unknown ids drop out. */
export const materialsToNeedTiles = (
  config: MaterialsConfig,
  map: ReadonlyMap<string, MaterialDefinition>
): NeedDoPutThenTile[] =>
  (config.activeItems ?? []).flatMap((id) => {
    const m = map.get(id);
    return m
      ? [{ id: m.id, label: m.label, icon: m.icon, color: m.color }]
      : [];
  });

/** Need items from a Materials widget this one follows, or null when not connected. */
export const useMaterialsNeedItems = (
  widget: WidgetData
): { items: NeedDoPutThenTile[]; leaderId: string } | null => {
  const connectionsOn = useConnectionsEnabled();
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
    return {
      items: materialsToNeedTiles(leaderConfig, map),
      leaderId: leader.id,
    };
  }, [leader, leaderConfig, adminConfig, customMaterials]);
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
  const canLink = connectionsOn && !readOnly && !following && hasBoard;
  const link = () => {
    const board = getState().activeDashboard;
    if (!canLink || !board) return;
    const existing = board.widgets.find((w) => w.type === 'materials');
    const leaderId = existing?.id ?? crypto.randomUUID();
    if (!existing) {
      addWidget('materials', {
        id: leaderId,
        x: widget.x + widget.w + 20,
        y: widget.y,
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
