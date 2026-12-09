import { useMemo } from 'react';
import type {
  MaterialDefinition,
  MaterialsConfig,
  MaterialsGlobalConfig,
  NeedDoPutThenTile,
  WidgetData,
} from '@/types';
import {
  useDashboardActions,
  useDashboardCanvasSelector,
} from '@/context/dashboardCanvasStore';
import { useAuth } from '@/context/useAuth';
import { getMaterialMap } from '@/components/widgets/MaterialsWidget/constants';
import { boardMaterialsSource } from '@/utils/needMaterialsSync';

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

/** Need items from the board's Materials widget, or null when the board has none. */
export const useMaterialsNeedItems = (
  widget: WidgetData
): {
  items: NeedDoPutThenTile[];
  /** The leader's offered materials first, then the rest of the catalog. */
  offered: NeedDoPutThenTile[];
  leaderId: string;
  toggle: (id: string) => void;
} | null => {
  const { updateWidget } = useDashboardActions();
  const leader = useDashboardCanvasSelector((s) =>
    s.activeDashboard?.widgets.some((w) => w.id === widget.id)
      ? boardMaterialsSource(
          s.activeDashboard.widgets,
          s.activeDashboard.connections
        )
      : null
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
    const selected = leaderConfig.selectedItems ?? [];
    const selectedSet = new Set(selected);
    const offeredIds = [
      ...selected,
      ...[...map.keys()].filter((id) => !selectedSet.has(id)),
    ];
    return {
      items: materialsToNeedTiles(leaderConfig, map),
      offered: offeredIds.flatMap((id) => {
        const m = map.get(id);
        return m ? [toTile(m)] : [];
      }),
      leaderId: leader.id,
      // Same toggle as the Materials widget's tray; a catalog pick is offered there too.
      toggle: (id: string) =>
        updateWidget(leader.id, {
          config: active.includes(id)
            ? { activeItems: active.filter((a) => a !== id) }
            : {
                activeItems: [...active, id],
                ...(!selectedSet.has(id) && {
                  selectedItems: [...selected, id],
                }),
              },
        }),
    };
  }, [leader, leaderConfig, adminConfig, customMaterials, updateWidget]);
};
