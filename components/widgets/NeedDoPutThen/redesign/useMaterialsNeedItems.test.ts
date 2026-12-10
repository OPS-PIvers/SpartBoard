import { describe, expect, it } from 'vitest';
import type { MaterialDefinition, MaterialsConfig } from '@/types';
import { materialsToNeedTiles } from './useMaterialsNeedItems';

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
