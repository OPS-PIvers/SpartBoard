import type {
  MaterialDefinition,
  MaterialsConfig,
  NeedDoPutThenConfig,
  NeedDoPutThenTile,
  WidgetConnection,
  WidgetData,
} from '@/types';

// One list per board: the Materials widget holds it, and each Need column keeps a copy for when it is closed.

/** The Materials widget a board's Need columns match: the one a Need column follows, else the first. */
export const boardMaterialsSource = (
  widgets: readonly WidgetData[],
  connections?: readonly WidgetConnection[]
): WidgetData | null => {
  const materials = widgets.filter((w) => w.type === 'materials');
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

/** A Materials list as Need tiles: shown ones in their order, then offered-but-hidden ones unchecked. */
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

/** Need tiles as a Materials list; a tile not in the catalog is matched by name or kept as a snapshot. */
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
) => JSON.stringify(a ?? null) === JSON.stringify(b);

/** Copies the board's Materials list into every Need column; returns the same array when nothing changed. */
export const syncNeedFromMaterials = (
  widgets: WidgetData[],
  connections: readonly WidgetConnection[] | undefined,
  mapFor: (source: WidgetData) => ReadonlyMap<string, MaterialDefinition>
): WidgetData[] => {
  if (!widgets.some((w) => w.type === 'need-do-put-then')) return widgets;
  const source = boardMaterialsSource(widgets, connections);
  if (!source) return widgets;
  const tiles = materialsToTiles(
    source.config as Partial<MaterialsConfig>,
    mapFor(source)
  );
  let changed = false;
  const next = widgets.map((w) => {
    if (w.type !== 'need-do-put-then') return w;
    const config = w.config as NeedDoPutThenConfig;
    if (sameTiles(config.needItems, tiles)) return w;
    changed = true;
    return {
      ...w,
      version: (w.version ?? 1) + 1,
      config: { ...config, needItems: tiles },
    };
  });
  return changed ? next : widgets;
};
