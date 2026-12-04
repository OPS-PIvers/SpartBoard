import { describe, it, expect } from 'vitest';
import { ringCtrlSizes } from './ringGeometry';

describe('ringCtrlSizes row gap', () => {
  it('fits the four-button row inside the ring on a short, wide widget', () => {
    const { center, inCorners, rowGap } = ringCtrlSizes(240, 170);
    expect(inCorners).toBe(false);
    const ringDiameter = (101 / 220) * 0.96 * 170 * 2;
    // Compact spacing alone would make the row about 156px, wider than the ring chord.
    expect(4 * center + 3 * rowGap).toBeLessThan(ringDiameter - 8);
    expect(rowGap).toBeLessThan(44 - center);
  });

  it('never goes below a 2px gap', () => {
    expect(ringCtrlSizes(120, 120).rowGap).toBeGreaterThanOrEqual(2);
  });
});
