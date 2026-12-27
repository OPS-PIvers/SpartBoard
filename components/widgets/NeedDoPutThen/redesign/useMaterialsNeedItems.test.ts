import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type {
  MaterialDefinition,
  MaterialsConfig,
  NeedDoPutThenTile,
  WidgetData,
} from '@/types';
import {
  materialsToNeedTiles,
  useMaterialsNeedItems,
} from './useMaterialsNeedItems';

const updateWidget = vi.fn();
const board = { widgets: [] as WidgetData[] };

vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({ updateWidget }),
  useDashboardCanvasSelector: (
    select: (s: { activeDashboard: typeof board }) => unknown
  ) => select({ activeDashboard: board }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => auth,
}));
const auth = { featurePermissions: [], customMaterials: [] };

const map = new Map<string, MaterialDefinition>([
  ['pencil', { id: 'pencil', label: 'Pencil', icon: 'Pencil', color: '#fff' }],
  ['laptop', { id: 'laptop', label: 'Laptop', icon: 'Laptop', color: '#000' }],
]);

describe('materialsToNeedTiles', () => {
  it('keeps the leader order and drops unknown ids', () => {
    const config: MaterialsConfig = {
      selectedItems: ['pencil', 'laptop'],
      activeItems: ['laptop', 'gone', 'pencil'],
    };
    expect(materialsToNeedTiles(config, map)).toEqual([
      { id: 'laptop', label: 'Laptop', icon: 'Laptop', color: '#000' },
      { id: 'pencil', label: 'Pencil', icon: 'Pencil', color: '#fff' },
    ]);
  });

  it('is empty when nothing is shown', () => {
    expect(
      materialsToNeedTiles({ selectedItems: [], activeItems: [] }, map)
    ).toEqual([]);
  });
});

describe('useMaterialsNeedItems with an older Need list', () => {
  const redFolder: NeedDoPutThenTile = {
    id: 'tile-1',
    label: 'Red folder',
    icon: 'Folder',
    color: '#ef4444',
  };
  const setup = () => {
    updateWidget.mockClear();
    const need = {
      id: 'n',
      type: 'need-do-put-then',
      config: { needItems: [redFolder] },
    } as unknown as WidgetData;
    board.widgets = [
      need,
      {
        id: 'm',
        type: 'materials',
        config: { selectedItems: ['calculator'], activeItems: ['calculator'] },
      } as unknown as WidgetData,
    ];
    return renderHook(() => useMaterialsNeedItems(need)).result;
  };

  it('shows only what Materials has on, as before', () => {
    expect(setup().current?.items.map((t) => t.label)).toEqual(['Calculator']);
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('turns a Materials item off in the Materials widget', () => {
    setup().current?.toggle('calculator');
    expect(updateWidget).toHaveBeenCalledExactlyOnceWith('m', {
      config: { activeItems: [] },
    });
  });
});
