import { describe, expect, it } from 'vitest';
import { parseDateKey, zonedParts, zonedTimeToEpoch } from './plcHomeTime';

describe('plcHomeTime', () => {
  it('round-trips Chicago wall-clock times across both DST seasons', () => {
    for (const [m, d] of [
      [1, 15],
      [7, 15],
      [11, 2],
    ] as const) {
      const ms = zonedTimeToEpoch(2026, m, d, 15, 15);
      expect(zonedParts(ms)).toMatchObject({
        year: 2026,
        month: m,
        day: d,
        hour: 15,
        minute: 15,
      });
    }
    expect(new Date(zonedTimeToEpoch(2026, 1, 15, 12)).getUTCHours()).toBe(18);
    expect(new Date(zonedTimeToEpoch(2026, 7, 15, 12)).getUTCHours()).toBe(17);
  });

  it('parseDateKey rejects dates that do not exist on the calendar', () => {
    expect(parseDateKey('2026-02-31')).toBeNull();
    expect(parseDateKey('2026-13-01')).toBeNull();
    expect(parseDateKey('2026-00-10')).toBeNull();
    expect(parseDateKey('2026-04-31')).toBeNull();
    expect(parseDateKey('2026-02-29')).toBeNull();
    expect(parseDateKey('2028-02-29')).toEqual({
      year: 2028,
      month: 2,
      day: 29,
    });
  });
});
