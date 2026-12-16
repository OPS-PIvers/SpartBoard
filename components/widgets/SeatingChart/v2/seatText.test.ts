import { describe, expect, it } from 'vitest';
import type { FurnitureItem } from '@/types';
import {
  fitLine,
  linesAt,
  nameCaps,
  occupantLayout,
  type SeatOccupant,
} from './seatText';

describe('seat name sizing', () => {
  it('keeps a short name on one line at the largest size', () => {
    expect(fitLine('Kai', 90, 16)).toBe(16);
    expect(linesAt('Kai', 16, 90)).toBe(1);
  });

  it('wraps a long name at hyphens instead of shrinking it to nothing', () => {
    const px = fitLine('Vanderbilt-Oyelaran-Castellanos', 90, 12);
    expect(px).toBeGreaterThanOrEqual(7);
    expect(linesAt('Vanderbilt-Oyelaran-Castellanos', px, 90)).toBe(3);
  });

  it('drops the photo when a long name needs the room', () => {
    const short = occupantLayout(
      { first: 'Kai', last: 'Patel', photoUrl: 'p' },
      90,
      70,
      false,
      true
    );
    expect(short.avatar).toBeGreaterThan(16);
    const long = occupantLayout(
      {
        first: 'Maximiliana-Josephine',
        last: 'Vanderbilt-Oyelaran-Castellanos',
        photoUrl: 'p',
      },
      90,
      70,
      false,
      true
    );
    expect(long.avatar).toBe(0);
    const wide = occupantLayout(
      { first: 'Kai', last: 'Patel', photoUrl: 'p' },
      180,
      80,
      false,
      true
    );
    expect(wide.row).toBe(true);
    expect(wide.avatar).toBeGreaterThan(short.avatar);
  });

  it('never shows a photo when photos are off', () => {
    expect(
      occupantLayout({ first: 'Kai', last: 'Patel' }, 90, 70, false, false)
        .avatar
    ).toBe(0);
  });

  it('shows names alone when a student has no photo', () => {
    const out = occupantLayout(
      { first: 'Kai', last: 'Patel' },
      90,
      70,
      false,
      true
    );
    expect(out.avatar).toBe(0);
    expect(out.firstPx).toBeGreaterThan(18);
  });

  it('gives every name-only seat the size of the tightest one', () => {
    const desk = (id: string) =>
      ({
        id,
        type: 'desk',
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        rotation: 0,
      }) as FurnitureItem;
    const people: Record<string, SeatOccupant[]> = {
      a: [{ id: '1', first: 'Kirk', last: 'Cousins', photoKey: '1' }],
      b: [{ id: '2', first: 'Jimeny', last: 'Cricket', photoKey: '2' }],
    };
    const caps = nameCaps(
      [desk('a'), desk('b')],
      (id) => people[id] ?? [],
      true
    );
    const kirk = occupantLayout(people.a[0], 90, 70, false, true, caps.single);
    const jim = occupantLayout(people.b[0], 90, 70, false, true, caps.single);
    expect(kirk.firstPx).toBe(jim.firstPx);
  });
});
