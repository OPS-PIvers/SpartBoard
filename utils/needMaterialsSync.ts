import { stableStringify } from '@/utils/stableStringify';
import { DEFAULT_NEED_ITEMS } from '@/components/widgets/NeedDoPutThen/constants';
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

export const toTile = (m: MaterialDefinition): NeedDoPutThenTile => ({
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

const ownNeedTiles = (
  config: Partial<NeedDoPutThenConfig>
): readonly NeedDoPutThenTile[] => {
  const items = config.needItems ?? [];
  if (config.materialsSynced) return [];
  const untouched =
    config.materialsSynced === undefined &&
    sameTiles(items, DEFAULT_NEED_ITEMS);
  return untouched ? [] : items;
};

const withNeedTiles = (
  config: Partial<MaterialsConfig>,
  tiles: readonly NeedDoPutThenTile[],
  map: ReadonlyMap<string, MaterialDefinition>
): Partial<MaterialsConfig> => {
  if (tiles.length === 0) return config;
  const extra = tilesToMaterials(tiles, map);
  const selected = config.selectedItems ?? [];
  const active = config.activeItems ?? [];
  const snapshots = config.customMaterialSnapshots ?? [];
  const addSelected = extra.selectedItems.filter(
    (id) => !selected.includes(id)
  );
  const addActive = extra.activeItems.filter((id) => !active.includes(id));
  const selectedItems = [...selected, ...addSelected];
  const activeItems = [...active, ...addActive];
  const addSnapshots = (extra.customMaterialSnapshots ?? []).filter(
    (m) =>
      (selectedItems.includes(m.id) || activeItems.includes(m.id)) &&
      !snapshots.some((s) => s.id === m.id)
  );
  if (addSelected.length + addActive.length + addSnapshots.length === 0) {
    return config;
  }
  return {
    ...config,
    selectedItems,
    activeItems,
    ...(addSnapshots.length > 0 && {
      customMaterialSnapshots: [...snapshots, ...addSnapshots],
    }),
  };
};

const turnedOff = (
  config: Partial<MaterialsConfig>,
  previous: Partial<MaterialsConfig> | undefined
): ReadonlySet<string> => {
  const active = new Set(config.activeItems ?? []);
  const selected = new Set(config.selectedItems ?? []);
  return new Set([
    ...(previous?.activeItems ?? []).filter((id) => !active.has(id)),
    ...(previous?.selectedItems ?? []).filter((id) => !selected.has(id)),
  ]);
};

const withTilesOff = (
  tiles: readonly NeedDoPutThenTile[],
  off: ReadonlySet<string>,
  map: ReadonlyMap<string, MaterialDefinition>
): NeedDoPutThenTile[] =>
  tiles.map((t) =>
    t.checked !== false && off.has(tilesToMaterials([t], map).selectedItems[0])
      ? { ...t, checked: false }
      : t
  );

const withNeedConfig = (
  w: WidgetData,
  update: Partial<NeedDoPutThenConfig>
): WidgetData => ({
  ...w,
  version: (w.version ?? 1) + 1,
  config: { ...(w.config as NeedDoPutThenConfig), ...update },
});

export const releaseNeedFromMaterials = (widgets: WidgetData[]): WidgetData[] =>
  widgets.map((w) =>
    w.type === 'need-do-put-then' &&
    !w.transient &&
    (w.config as NeedDoPutThenConfig).materialsSynced
      ? withNeedConfig(w, { materialsSynced: false })
      : w
  );

export const closeMaterials = (
  widgets: WidgetData[],
  connections: readonly WidgetConnection[] | undefined,
  mapFor: (source: WidgetData) => ReadonlyMap<string, MaterialDefinition>,
  closing: ReadonlySet<string>
): WidgetData[] => {
  const source = boardMaterialsSource(widgets, connections);
  if (!source || !closing.has(source.id)) return widgets;
  const config = source.config as Partial<MaterialsConfig>;
  return widgets.map((w) => {
    if (w.type !== 'need-do-put-then' || w.transient) return w;
    const need = w.config as NeedDoPutThenConfig;
    const merged = withNeedTiles(config, ownNeedTiles(need), mapFor(source));
    const map = mapFor({ ...source, config: { ...source.config, ...merged } });
    return withNeedConfig(w, {
      needItems: materialsToTiles(merged, map),
      materialsSynced: false,
    });
  });
};

export const syncNeedFromMaterials = (
  widgets: WidgetData[],
  connections: readonly WidgetConnection[] | undefined,
  mapFor: (source: WidgetData) => ReadonlyMap<string, MaterialDefinition>,
  previousWidgets?: readonly WidgetData[]
): WidgetData[] => {
  if (!widgets.some((w) => w.type === 'need-do-put-then' && !w.transient)) {
    return widgets;
  }
  const source = boardMaterialsSource(widgets, connections);
  if (!source) return widgets;
  const config = source.config as Partial<MaterialsConfig>;
  const map = mapFor(source);
  const tiles = materialsToTiles(config, map);
  const off = turnedOff(
    config,
    previousWidgets?.find((w) => w.id === source.id)?.config as
      Partial<MaterialsConfig> | undefined
  );
  let changed = false;
  const next = widgets.map((w) => {
    if (w.type !== 'need-do-put-then' || w.transient) return w;
    const need = w.config as NeedDoPutThenConfig;
    const own = withTilesOff(ownNeedTiles(need), off, map);
    const onlyInNeed = withNeedTiles(config, own, map) !== config;
    const needItems = onlyInNeed ? own : tiles;
    const materialsSynced = onlyInNeed ? need.materialsSynced : true;
    if (
      need.materialsSynced === materialsSynced &&
      sameTiles(need.needItems, needItems)
    )
      return w;
    changed = true;
    return withNeedConfig(
      w,
      onlyInNeed ? { needItems } : { needItems, materialsSynced: true }
    );
  });
  return changed ? next : widgets;
};
