import { stableStringify } from '@/utils/stableStringify';
import type {
  MaterialDefinition,
  MaterialsConfig,
  NeedDoPutThenConfig,
  NeedDoPutThenTile,
  WidgetConnection,
  WidgetData,
} from '@/types';

export const boardMaterialsSource = (
  widgets: readonly WidgetData[],
  connections?: readonly WidgetConnection[]
): WidgetData | null => {
  const materials = widgets.filter(
    (w) => w.type === 'materials' && !w.transient
  );
  if (materials.length === 0) return null;
  const ndptIds = new Set(
    widgets.filter((w) => w.type === 'need-do-put-then').map((w) => w.id)
  );
  for (const c of connections ?? []) {
    if (c.kind !== 'follow' || !ndptIds.has(c.followerId)) continue;
    const leader = materials.find((m) => m.id === c.leaderId);
    if (leader) return leader;
  }
  return materials[0];
};

const toTile = (m: MaterialDefinition): NeedDoPutThenTile => ({
  id: m.id,
  label: m.label,
  icon: m.icon,
  color: m.color,
});

export const materialsToTiles = (
  config: Partial<MaterialsConfig>,
  map: ReadonlyMap<string, MaterialDefinition>
): NeedDoPutThenTile[] => {
  const active = config.activeItems ?? [];
  const activeSet = new Set(active);
  const seen = new Set<string>();
  const tiles: NeedDoPutThenTile[] = [];
  for (const id of active) {
    const m = map.get(id);
    if (!m || seen.has(id)) continue;
    seen.add(id);
    tiles.push(toTile(m));
  }
  for (const id of config.selectedItems ?? []) {
    const m = map.get(id);
    if (!m || seen.has(id) || activeSet.has(id)) continue;
    seen.add(id);
    tiles.push({ ...toTile(m), checked: false });
  }
  return tiles;
};

export const tilesToMaterials = (
  tiles: readonly NeedDoPutThenTile[],
  map: ReadonlyMap<string, MaterialDefinition>
): Pick<
  MaterialsConfig,
  'selectedItems' | 'activeItems' | 'customMaterialSnapshots'
> => {
  const byLabel = new Map<string, string>();
  for (const m of map.values()) {
    const key = m.label.trim().toLowerCase();
    if (!byLabel.has(key)) byLabel.set(key, m.id);
  }
  const selectedItems: string[] = [];
  const activeItems: string[] = [];
  const snapshots: MaterialDefinition[] = [];
  for (const t of tiles) {
    const id = map.has(t.id)
      ? t.id
      : (byLabel.get(t.label.trim().toLowerCase()) ?? t.id);
    if (selectedItems.includes(id)) continue;
    if (!map.has(id)) {
      snapshots.push({
        id,
        label: t.label,
        icon: t.icon ?? 'Package',
        color: t.color ?? '#e2e8f0',
      });
    }
    selectedItems.push(id);
    if (t.checked !== false) activeItems.push(id);
  }
  return {
    selectedItems,
    activeItems,
    ...(snapshots.length > 0 && { customMaterialSnapshots: snapshots }),
  };
};

const sameTiles = (
  a: readonly NeedDoPutThenTile[] | undefined,
  b: readonly NeedDoPutThenTile[]
) => stableStringify(a ?? null) === stableStringify(b);

const unmatchedTiles = (
  tiles: readonly NeedDoPutThenTile[],
  map: ReadonlyMap<string, MaterialDefinition>
): NeedDoPutThenTile[] => {
  const labels = new Set(
    [...map.values()].map((m) => m.label.trim().toLowerCase())
  );
  return tiles.filter(
    (t) => !map.has(t.id) && !labels.has(t.label.trim().toLowerCase())
  );
};

export const syncNeedFromMaterials = (
  widgets: WidgetData[],
  connections: readonly WidgetConnection[] | undefined,
  mapFor: (source: WidgetData) => ReadonlyMap<string, MaterialDefinition>
): WidgetData[] => {
  if (!widgets.some((w) => w.type === 'need-do-put-then' && !w.transient)) {
    return widgets;
  }
  const original = boardMaterialsSource(widgets, connections);
  if (!original) return widgets;
  let source = original;
  let map = mapFor(source);
  const carried = widgets
    .filter(
      (w) =>
        w.type === 'need-do-put-then' &&
        !w.transient &&
        !(w.config as NeedDoPutThenConfig).materialsSynced
    )
    .flatMap((w) =>
      unmatchedTiles((w.config as NeedDoPutThenConfig).needItems ?? [], map)
    );
  if (carried.length > 0) {
    const config = source.config as Partial<MaterialsConfig>;
    const extra = tilesToMaterials(carried, map);
    const selected = config.selectedItems ?? [];
    const active = config.activeItems ?? [];
    const snapshots = config.customMaterialSnapshots ?? [];
    source = {
      ...source,
      version: (source.version ?? 1) + 1,
      config: {
        ...source.config,
        selectedItems: [
          ...selected,
          ...extra.selectedItems.filter((id) => !selected.includes(id)),
        ],
        activeItems: [
          ...active,
          ...extra.activeItems.filter((id) => !active.includes(id)),
        ],
        customMaterialSnapshots: [
          ...snapshots,
          ...(extra.customMaterialSnapshots ?? []).filter(
            (m) => !snapshots.some((s) => s.id === m.id)
          ),
        ],
      },
    };
    map = mapFor(source);
  }
  const tiles = materialsToTiles(
    source.config as Partial<MaterialsConfig>,
    map
  );
  let changed = source !== original;
  const next = widgets.map((w) => {
    if (w.id === source.id) return source;
    if (w.type !== 'need-do-put-then' || w.transient) return w;
    const config = w.config as NeedDoPutThenConfig;
    if (config.materialsSynced && sameTiles(config.needItems, tiles)) return w;
    changed = true;
    return {
      ...w,
      version: (w.version ?? 1) + 1,
      config: { ...config, needItems: tiles, materialsSynced: true },
    };
  });
  return changed ? next : widgets;
};
