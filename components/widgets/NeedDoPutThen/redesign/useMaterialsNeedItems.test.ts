import { describe, expect, it } from 'vitest';
import type {
  MaterialDefinition,
  MaterialsConfig,
  WidgetConnection,
  WidgetData,
} from '@/types';
import {
  followedMaterials,
  materialsToNeedTiles,
} from './useMaterialsNeedItems';
import { connectionDefFor } from '@/config/widgetConnections';

const w = (id: string, type: WidgetData['type']): WidgetData =>
  ({ id, type, x: 0, y: 0, w: 100, h: 100, z: 1, config: {} }) as WidgetData;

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

describe('followedMaterials', () => {
  const ndpt = w('n', 'need-do-put-then');
  const materials = w('m', 'materials');
  const follow: WidgetConnection = {
    id: 'c',
    kind: 'follow',
    leaderId: 'm',
    followerId: 'n',
  };

  it('finds the followed Materials widget', () => {
    expect(
      followedMaterials(
        { widgets: [ndpt, materials], connections: [follow] },
        'n'
      )
    ).toBe(materials);
  });

  it('is null without a connection', () => {
    expect(
      followedMaterials({ widgets: [ndpt, materials], connections: [] }, 'n')
    ).toBeNull();
  });

  it('is null when the leader is gone', () => {
    expect(
      followedMaterials({ widgets: [ndpt], connections: [follow] }, 'n')
    ).toBeNull();
  });

  it('is a registered Follow pair', () => {
    expect(connectionDefFor('need-do-put-then')?.follows).toEqual([
      'materials',
    ]);
  });
});
