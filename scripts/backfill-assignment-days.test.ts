import { describe, expect, it } from 'vitest';
import {
  dateSteps,
  parseArgs,
  totalsByType,
} from './backfill-assignment-days.mjs';

describe('backfill-assignment-days', () => {
  it('is a dry run unless --apply is passed', () => {
    const range = ['--org', 'o', '--from', '2026-08-01', '--to', '2026-08-02'];
    expect(parseArgs(range).apply).toBe(false);
    expect(parseArgs([...range, '--apply']).apply).toBe(true);
    expect(() => parseArgs(['--org', 'o'])).toThrow('--from');
    expect(() => parseArgs([...range, '--force'])).toThrow('Unknown');
  });

  it('covers the range once with no gap', () => {
    expect(dateSteps('2026-12-01', '2026-12-30')).toEqual([
      ['2026-12-01', '2026-12-14'],
      ['2026-12-15', '2026-12-28'],
      ['2026-12-29', '2026-12-30'],
    ]);
  });

  it('adds up the all-buildings row only', () => {
    const day = (created: number) => ({
      buildings: {
        _all: { quiz: { created, started: 1, submitted: 0 } },
        high: { quiz: { created, started: 1, submitted: 0 } },
      },
    });
    expect(totalsByType([day(2), day(3)])).toEqual({
      quiz: { created: 5, started: 2, submitted: 0 },
    });
  });
});
