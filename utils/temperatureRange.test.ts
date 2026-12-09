import { describe, expect, it } from 'vitest';
import { matchTemperatureRanges } from './temperatureRange';

// The prod Weather ranges on 2026-12-07.
const ranges = [
  { id: 'cold', min: 0, max: 24, type: 'below' as const },
  { id: 'cool', min: 25, max: 43 },
  { id: 'mild', min: 44, max: 59 },
  { id: 'warm', min: 60, max: 100, type: 'above' as const },
];
const ids = (temp: number) =>
  matchTemperatureRanges(ranges, temp).map((r) => r.id);

describe('matchTemperatureRanges', () => {
  it.each([
    [10, 'cold'],
    [23.9, 'cold'],
    [24, 'cold'],
    [24.3, 'cold'],
    [24.6, 'cool'],
    [25, 'cool'],
    [43.5, 'cool'],
    [59.4, 'mild'],
    [60, 'warm'],
    [60.2, 'warm'],
    [95, 'warm'],
  ])('puts a %s° reading in the %s range', (temp, id) => {
    expect(ids(temp)).toEqual([id]);
  });

  it('leaves a reading far outside every range unmatched', () => {
    expect(matchTemperatureRanges([{ min: 25, max: 43 }], 10)).toHaveLength(0);
  });

  it('keeps every exact match for overlapping ranges', () => {
    expect(
      matchTemperatureRanges(
        [
          { min: 0, max: 40 },
          { min: 30, max: 50 },
        ],
        35
      )
    ).toHaveLength(2);
  });

  it('gives a bound reading to the range that includes it, not the open "below" one', () => {
    expect(
      matchTemperatureRanges(
        [
          { id: 'cold', min: 0, max: 32, type: 'below' as const },
          { id: 'cool', min: 32, max: 50 },
          { id: 'warm', min: 50, max: 100, type: 'above' as const },
        ],
        32
      ).map((r) => r.id)
    ).toEqual(['cool']);
    expect(
      matchTemperatureRanges(
        [
          { id: 'cool', min: 32, max: 50 },
          { id: 'warm', min: 50, max: 100, type: 'above' as const },
        ],
        50
      ).map((r) => r.id)
    ).toEqual(['cool']);
  });
});
