import { describe, expect, it } from 'vitest';
import {
  addToTally,
  fitGrid,
  readSetup,
  restingRotation,
  spinRotation,
  tallyHits,
  tallyKey,
  tallyOutcomes,
} from './chanceMath';

describe('fitGrid', () => {
  it('puts 6 dice in 3x2 on a wide box and 2x3 on a tall one', () => {
    expect(fitGrid(6, 600, 300, 10)).toMatchObject({ cols: 3, rows: 2 });
    expect(fitGrid(6, 300, 600, 10)).toMatchObject({ cols: 2, rows: 3 });
  });

  it('never lets items plus gaps overflow the box', () => {
    for (const [w, h] of [
      [120, 80],
      [400, 120],
      [90, 500],
      [1000, 1000],
    ]) {
      for (let n = 1; n <= 6; n++) {
        const { cols, rows, size } = fitGrid(n, w, h, 8);
        expect(cols * size + (cols - 1) * 8).toBeLessThanOrEqual(w);
        expect(rows * size + (rows - 1) * 8).toBeLessThanOrEqual(h);
      }
    }
  });

  it('puts 2 dice side by side in a square box', () => {
    expect(fitGrid(2, 300, 300, 10)).toMatchObject({ cols: 2, rows: 1 });
  });
});

describe('readSetup', () => {
  it('reads each mode count from its own key', () => {
    expect(readSetup({ count: 3 }).count).toBe(3);
    expect(readSetup({ count: 3, mode: 'coin', coinCount: 2 }).count).toBe(2);
    expect(
      readSetup({ count: 3, mode: 'spinner', spinnerSections: 8 }).count
    ).toBe(8);
  });

  it('clamps bad values and orders the number range', () => {
    const s = readSetup({
      count: 40,
      sides: 7,
      mode: 'number',
      numberMin: 50,
      numberMax: 5,
    });
    expect(s.sides).toBe(6);
    expect(s.min).toBe(5);
    expect(s.max).toBe(50);
    expect(readSetup({ count: 40 }).count).toBe(6);
  });
});

describe('tally', () => {
  it('counts dice totals and resets when the setup changes', () => {
    const s = readSetup({ count: 2 });
    const key = tallyKey(s) ?? '';
    expect(tallyOutcomes(s)).toHaveLength(11);
    let t = addToTally(undefined, key, tallyHits('dice', [3, 4]));
    t = addToTally(t, key, tallyHits('dice', [6, 1]));
    expect(t.counts).toEqual({ '7': 2 });
    expect(addToTally(t, 'dice:3d6', ['9']).counts).toEqual({ '9': 1 });
  });

  it('counts each coin', () => {
    expect(tallyHits('coin', ['heads', 'tails', 'heads'])).toEqual([
      'heads',
      'tails',
      'heads',
    ]);
    expect(tallyKey(readSetup({ count: 1, mode: 'number' }))).toBeNull();
  });
});

describe('spinner rotation', () => {
  const underPointer = (rotation: number, sections: number) => {
    const step = 360 / sections;
    const a = (((-rotation % 360) + 360) % 360) / step;
    return Math.floor(a) + 1;
  };

  it('lands on the picked section after whole turns', () => {
    for (const sections of [2, 5, 12]) {
      for (let n = 1; n <= sections; n++) {
        const r = spinRotation(123, n, sections, 5, 0.9);
        expect(r).toBeGreaterThan(123 + 5 * 360 - 1);
        expect(underPointer(r, sections)).toBe(n);
      }
      expect(underPointer(restingRotation(2, sections), sections)).toBe(2);
    }
  });
});
