import { describe, expect, it } from 'vitest';
import type { FurnitureItem } from '@/types';
import { buildRoomPrint } from './printRoom';
import { normalizeFurniture } from './roomModel';

const PAYLOAD = '1px"><img src=x onerror=alert(1)><div style="';

const job = (furniture: unknown[]) =>
  buildRoomPrint({
    title: 'Room',
    date: new Date(2026, 0, 1),
    room: { w: 1000, h: 700 },
    furniture: furniture as FurnitureItem[],
    showPhotos: false,
    pages: [{ occupantsBySeat: new Map() }],
  });

describe('buildRoomPrint', () => {
  it('never emits non-numeric furniture geometry', () => {
    const { body } = job([
      {
        id: 'a',
        type: 'desk',
        x: PAYLOAD,
        y: PAYLOAD,
        width: PAYLOAD,
        height: { toString: () => PAYLOAD },
        rotation: PAYLOAD,
      },
      { id: 'b', type: 'desk', x: NaN, y: Infinity, width: 100, height: 80 },
    ]);
    expect(body).not.toContain('onerror');
    expect(body).not.toContain('<img');
    expect(body).not.toContain('NaN');
    expect(body).not.toContain('Infinity');
    expect(body).toContain('left:0px;top:0px;width:100px;height:80px');
  });

  it('skips pieces with an unknown type or a non-string id', () => {
    const { body } = job([
      { id: 'a', type: PAYLOAD, x: 0, y: 0, width: 10, height: 10 },
      { id: 'b', type: '__proto__', x: 0, y: 0, width: 10, height: 10 },
      { id: { x: 1 }, type: 'desk', x: 0, y: 0, width: 10, height: 10 },
      null,
      'desk',
    ]);
    expect(body).not.toContain('position:absolute');
    expect(body).not.toContain('onerror');
  });
});

describe('normalizeFurniture', () => {
  it('keeps valid pieces and drops non-string labels', () => {
    expect(
      normalizeFurniture([
        {
          id: 'a',
          type: 'rug',
          x: 5,
          y: 6,
          width: 7,
          height: 8,
          rotation: 90,
          label: 'Reading',
        },
        { id: 'b', type: 'desk', x: 1, y: 2, label: { bad: true } },
      ])
    ).toEqual([
      {
        id: 'a',
        type: 'rug',
        x: 5,
        y: 6,
        width: 7,
        height: 8,
        rotation: 90,
        label: 'Reading',
      },
      {
        id: 'b',
        type: 'desk',
        x: 1,
        y: 2,
        width: 100,
        height: 80,
        rotation: 0,
      },
    ]);
    expect(normalizeFurniture('nope')).toEqual([]);
  });
});
