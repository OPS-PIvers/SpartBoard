import { describe, expect, it } from 'vitest';
import {
  moveUpPatches,
  nextLibraryOrder,
} from '@/components/admin/libraryOrder';

describe('libraryOrder', () => {
  it('gives a new item an order past the max', () => {
    expect(nextLibraryOrder([])).toBe(0);
    expect(
      nextLibraryOrder([
        { id: 'a', order: 0 },
        { id: 'b', order: 5 },
      ])
    ).toBe(6);
  });

  it('swaps two items when no orders tie', () => {
    expect(
      moveUpPatches(
        [
          { id: 'a', order: 0 },
          { id: 'b', order: 1 },
        ],
        1
      )
    ).toEqual([
      { id: 'b', order: 0 },
      { id: 'a', order: 1 },
    ]);
  });

  it('renumbers when a tie elsewhere would survive the swap', () => {
    const patches = moveUpPatches(
      [
        { id: 'a', order: 1 },
        { id: 'b', order: 1 },
        { id: 'c', order: 2 },
      ],
      2
    );
    expect(patches).toEqual([
      { id: 'a', order: 0 },
      { id: 'c', order: 1 },
      { id: 'b', order: 2 },
    ]);
  });

  it('returns nothing for the first item', () => {
    expect(moveUpPatches([{ id: 'a', order: 0 }], 0)).toEqual([]);
  });
});
