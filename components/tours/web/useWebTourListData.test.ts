import { describe, expect, it } from 'vitest';
import { fieldStatsOfHealth } from './useWebTourListData';
import { parseTourHealth } from './webTourListSources';
import { healthCountsOf } from '@/functions/src/shared/tour/webTourHealthRule';
import { webStepState } from './webTourHealth';

const run = (misses: string[], weak: string[] = []) => ({
  v: 5,
  surface: 'web',
  done: true,
  misses,
  weak,
});

describe('web tour list summaries', () => {
  it('flags the same steps from a summary as from the runs', () => {
    const counts = healthCountsOf(
      [run(['a'], ['b:text']), run(['a'], ['b:css']), run([])],
      5
    );
    const stored = parseTourHealth({ ...counts, alerted: [], updatedAt: 1 });
    const stats = stored && fieldStatsOfHealth(stored, 5);
    expect(stats?.runs).toBe(3);
    expect(webStepState('a', stats)).toBe('missed');
    expect(webStepState('b', stats)).toBe('weak');
  });

  it('counts no runs for a summary of another version', () => {
    const stats = fieldStatsOfHealth(healthCountsOf([run(['a'])], 5), 6);
    expect(stats.runs).toBe(0);
    expect(stats.misses.size).toBe(0);
  });

  it('reads a missing summary as none', () => {
    expect(parseTourHealth(undefined)).toBeNull();
    expect(parseTourHealth({ v: 5 })).toBeNull();
  });
});
