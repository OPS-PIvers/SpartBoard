import { describe, expect, it } from 'vitest';
import type {
  MaterialDefinition,
  NeedDoPutThenTile,
  WidgetConnection,
  WidgetData,
} from '@/types';
import {
  boardMaterialsSource,
  closeMaterials,
  materialsToTiles,
  syncNeedFromMaterials,
  tilesToMaterials,
} from './needMaterialsSync';
import { DEFAULT_NEED_ITEMS } from '@/components/widgets/NeedDoPutThen/constants';

const w = (
  id: string,
  type: WidgetData['type'],
  config: Record<string, unknown> = {}
): WidgetData =>
  ({ id, type, x: 0, y: 0, w: 100, h: 100, z: 1, config }) as WidgetData;

const map = new Map<string, MaterialDefinition>([
  ['pencil', { id: 'pencil', label: 'Pencil', icon: 'Pencil', color: '#fff' }],
  ['laptop', { id: 'laptop', label: 'Laptop', icon: 'Laptop', color: '#000' }],
  ['glue', { id: 'glue', label: 'Glue', icon: 'Droplet', color: '#eee' }],
]);

describe('boardMaterialsSource', () => {
  const ndpt = w('n', 'need-do-put-then');
  const a = w('a', 'materials');
  const b = w('b', 'materials');

  it('is null without a Materials widget', () => {
    expect(boardMaterialsSource([ndpt], [])).toBeNull();
  });

  it('needs no connection and picks the first Materials widget', () => {
    expect(boardMaterialsSource([ndpt, a, b], undefined)).toBe(a);
  });

  it('keeps an older board on the Materials widget its Need column follows', () => {
    const follow: WidgetConnection = {
      id: 'c',
      kind: 'follow',
      leaderId: 'b',
      followerId: 'n',
    };
    expect(boardMaterialsSource([ndpt, a, b], [follow])).toBe(b);
  });
});

describe('materialsToTiles', () => {
  it('lists shown materials in order, then offered ones hidden, and drops unknown ids', () => {
    expect(
      materialsToTiles(
        {
          selectedItems: ['pencil', 'laptop', 'glue', 'gone'],
          activeItems: ['laptop', 'gone', 'pencil'],
        },
        map
      )
    ).toEqual([
      { id: 'laptop', label: 'Laptop', icon: 'Laptop', color: '#000' },
      { id: 'pencil', label: 'Pencil', icon: 'Pencil', color: '#fff' },
      {
        id: 'glue',
        label: 'Glue',
        icon: 'Droplet',
        color: '#eee',
        checked: false,
      },
    ]);
  });
});

describe('tilesToMaterials', () => {
  it('matches by id or name and keeps a custom item as a snapshot', () => {
    const tiles: NeedDoPutThenTile[] = [
      { id: 'pencil', label: 'Pencil', icon: 'Pencil', color: '#fff' },
      { id: 'x1', label: ' laptop', icon: 'X', color: '#111' },
      { id: 'x2', label: 'Ruler', icon: 'Ruler', color: '#222' },
      {
        id: 'glue',
        label: 'Glue',
        icon: 'Droplet',
        color: '#eee',
        checked: false,
      },
      { id: 'x3', label: 'Pencil', icon: 'Pencil', color: '#fff' },
    ];
    expect(tilesToMaterials(tiles, map)).toEqual({
      selectedItems: ['pencil', 'laptop', 'x2', 'glue'],
      activeItems: ['pencil', 'laptop', 'x2'],
      customMaterialSnapshots: [
        { id: 'x2', label: 'Ruler', icon: 'Ruler', color: '#222' },
      ],
    });
  });

  it('round-trips through materialsToTiles', () => {
    const config = {
      selectedItems: ['pencil', 'laptop', 'glue'],
      activeItems: ['glue', 'pencil'],
    };
    const back = tilesToMaterials(materialsToTiles(config, map), map);
    expect(back.activeItems).toEqual(config.activeItems);
    expect(new Set(back.selectedItems)).toEqual(new Set(config.selectedItems));
  });
});

describe('syncNeedFromMaterials', () => {
  const mapFor = () => map;

  it('copies the Materials list into every Need column', () => {
    const widgets = [
      w('m', 'materials', {
        selectedItems: ['pencil', 'laptop'],
        activeItems: ['laptop'],
      }),
      w('n1', 'need-do-put-then', { needItems: [] }),
      w('n2', 'need-do-put-then'),
    ];
    const next = syncNeedFromMaterials(widgets, undefined, mapFor);
    const expected = materialsToTiles(
      { selectedItems: ['pencil', 'laptop'], activeItems: ['laptop'] },
      map
    );
    expect(
      next.filter((x) => x.type === 'need-do-put-then').map((x) => x.config)
    ).toEqual([
      { needItems: expected, materialsSynced: true },
      { needItems: expected, materialsSynced: true },
    ]);
    expect(next[0]).toBe(widgets[0]);
  });

  it('returns the same array when nothing changes', () => {
    const widgets = [w('n', 'need-do-put-then')];
    expect(syncNeedFromMaterials(widgets, undefined, mapFor)).toBe(widgets);
    const synced = syncNeedFromMaterials(
      [w('m', 'materials', { selectedItems: [], activeItems: [] }), ...widgets],
      undefined,
      mapFor
    );
    expect(syncNeedFromMaterials(synced, undefined, mapFor)).toBe(synced);
  });
});

describe('syncNeedFromMaterials edge cases', () => {
  const mapFor = (source: WidgetData) => {
    const snaps =
      (source.config as { customMaterialSnapshots?: MaterialDefinition[] })
        .customMaterialSnapshots ?? [];
    return new Map([...map, ...snaps.map((m) => [m.id, m] as const)]);
  };
  const ruler = { id: 'r1', label: 'Ruler', icon: 'Ruler', color: '#222' };

  it('leaves Materials alone and keeps a custom Need item until it closes', () => {
    const widgets = [
      w('m', 'materials', {
        selectedItems: ['pencil'],
        activeItems: ['pencil'],
      }),
      w('n', 'need-do-put-then', { needItems: [ruler] }),
    ];
    expect(syncNeedFromMaterials(widgets, undefined, mapFor)).toBe(widgets);
    const closed = closeMaterials(widgets, undefined, mapFor, new Set(['m']));
    expect(closed[0]).toBe(widgets[0]);
    expect(closed[1].config).toEqual({
      materialsSynced: false,
      needItems: [
        { id: 'pencil', label: 'Pencil', icon: 'Pencil', color: '#fff' },
        ruler,
      ],
    });
  });

  it('does not bring back an item removed after the first sync', () => {
    const widgets = [
      w('m', 'materials', {
        selectedItems: ['pencil'],
        activeItems: ['pencil'],
      }),
      w('n', 'need-do-put-then', { needItems: [ruler], materialsSynced: true }),
    ];
    const next = syncNeedFromMaterials(widgets, undefined, mapFor);
    expect(next[0]).toBe(widgets[0]);
    expect((next[1].config as { needItems: unknown[] }).needItems).toEqual([
      { id: 'pencil', label: 'Pencil', icon: 'Pencil', color: '#fff' },
    ]);
  });

  it('ignores a tour Materials widget', () => {
    const tour = {
      ...w('t', 'materials', {
        selectedItems: ['glue'],
        activeItems: ['glue'],
      }),
      transient: true,
    };
    const widgets = [tour, w('n', 'need-do-put-then', { needItems: [] })];
    expect(boardMaterialsSource(widgets, undefined)).toBeNull();
    expect(syncNeedFromMaterials(widgets, undefined, mapFor)).toBe(widgets);
  });

  const tile = (id: string, label: string) => ({
    id,
    label,
    icon: 'Package',
    color: '#123456',
  });
  const needLabels = (widget: WidgetData | undefined) =>
    (widget?.config as { needItems: NeedDoPutThenTile[] }).needItems
      .filter((t) => t.checked !== false)
      .map((t) => t.label);
  const legacyNeed = [
    tile('tile-1', 'Red folder'),
    tile('pencil', 'Pencil'),
    tile('laptop', 'Laptop'),
  ];

  const close = (widgets: WidgetData[], id = 'm') =>
    closeMaterials(widgets, undefined, mapFor, new Set([id]));

  it('keeps catalog tiles a never-synced Need list had when Materials closes', () => {
    const next = close([
      w('m', 'materials', { selectedItems: ['glue'], activeItems: ['glue'] }),
      w('n', 'need-do-put-then', { needItems: legacyNeed }),
    ]);
    expect(needLabels(next[1]).sort()).toEqual([
      'Glue',
      'Laptop',
      'Pencil',
      'Red folder',
    ]);
  });

  it('keeps a Need tile that Materials offered but had not lit', () => {
    const next = close([
      w('m', 'materials', { selectedItems: ['pencil'], activeItems: [] }),
      w('n', 'need-do-put-then', { needItems: [tile('pencil', 'Pencil')] }),
    ]);
    expect(needLabels(next[1])).toEqual(['Pencil']);
  });

  it('keeps a material off once the teacher turned it off in Materials', () => {
    const need = w('n', 'need-do-put-then', { needItems: legacyNeed });
    const pencilOff = w('m', 'materials', {
      selectedItems: ['pencil'],
      activeItems: [],
    });
    const next = syncNeedFromMaterials([pencilOff, need], undefined, mapFor, [
      w('m', 'materials', {
        selectedItems: ['pencil'],
        activeItems: ['pencil'],
      }),
      need,
    ]);
    expect(next[0]).toBe(pencilOff);
    expect(needLabels(next[1])).toEqual(['Red folder', 'Laptop']);
    const closed = close(next);
    expect(needLabels(closed[1])).toEqual(['Red folder', 'Laptop']);
    expect(
      (closed[1].config as { needItems: unknown[] }).needItems
    ).toHaveLength(3);
  });

  it('leaves out a starting list the teacher never changed', () => {
    const materials = w('m', 'materials', {
      selectedItems: ['glue'],
      activeItems: ['glue'],
    });
    const next = syncNeedFromMaterials(
      [
        materials,
        w('n', 'need-do-put-then', { needItems: DEFAULT_NEED_ITEMS }),
      ],
      undefined,
      mapFor
    );
    expect(next[0]).toBe(materials);
    expect(needLabels(next[1])).toEqual(['Glue']);
  });

  it('hands the list to a second Materials widget when the first closes', () => {
    const first = w('a', 'materials', {
      selectedItems: ['pencil'],
      activeItems: ['pencil'],
    });
    const second = w('b', 'materials', {
      selectedItems: ['glue'],
      activeItems: ['glue'],
    });
    const synced = syncNeedFromMaterials(
      [first, second, w('n', 'need-do-put-then', { needItems: [] })],
      undefined,
      mapFor
    );
    const closed = closeMaterials(
      synced,
      undefined,
      mapFor,
      new Set(['a'])
    ).filter((x) => x.id !== 'a');
    expect(needLabels(closed[1])).toEqual(['Pencil']);
    const next = close(syncNeedFromMaterials(closed, undefined, mapFor), 'b');
    expect(needLabels(next[1]).sort()).toEqual(['Glue', 'Pencil']);
  });

  it('changes nothing when a Materials widget the Need list ignores closes', () => {
    const widgets = [
      w('a', 'materials', { selectedItems: ['pencil'], activeItems: [] }),
      w('b', 'materials', { selectedItems: ['glue'], activeItems: ['glue'] }),
      w('n', 'need-do-put-then', { needItems: legacyNeed }),
    ];
    expect(closeMaterials(widgets, undefined, mapFor, new Set(['b']))).toBe(
      widgets
    );
  });
});
