import { describe, expect, it } from 'vitest';
import {
  healthCountsOf,
  MAX_HEALTH_STEPS,
  stepStateOf,
  webFieldStatsOf,
} from '@/functions/src/shared/tour/webTourHealthRule';

const run = (misses: string[], weak: string[] = [], done = false) => ({
  v: 7,
  surface: 'web',
  done,
  misses,
  weak,
});

describe('stepStateOf', () => {
  it('flags a step once more than one run struggled with it', () => {
    expect(stepStateOf(1, 0)).toBe('ok');
    expect(stepStateOf(1, 1)).toBe('missed');
    expect(stepStateOf(0, 2)).toBe('weak');
  });
});

describe('healthCountsOf', () => {
  it('counts what the tour list counts', () => {
    const runs = [
      run(['a'], ['b:text', 'b:css'], true),
      run(['a'], ['b:score', 'bad', 'c:role']),
      { ...run(['a']), v: 6 },
      { ...run(['a']), surface: undefined },
    ];
    expect(healthCountsOf(runs, 7)).toEqual({
      v: 7,
      runs: 2,
      done: 1,
      steps: { a: { misses: 2, weak: 0 }, b: { misses: 0, weak: 3 } },
    });
    expect(webFieldStatsOf(runs, 7).misses.get('a')).toBe(2);
  });

  it('leaves out ids a map field cannot hold', () => {
    const runs = [run(['', '__proto__', 'x'.repeat(201), 7 as never, 'ok'])];
    expect(Object.keys(healthCountsOf(runs, 7).steps)).toEqual(['ok']);
  });

  it('keeps the worst steps when there are more than a tour can have', () => {
    const junk = Array.from({ length: MAX_HEALTH_STEPS }, (_, i) => `j${i}`);
    const counts = healthCountsOf([run(junk), run(['real']), run(['real'])], 7);
    expect(Object.keys(counts.steps)).toHaveLength(MAX_HEALTH_STEPS);
    expect(counts.steps.real).toEqual({ misses: 2, weak: 0 });
  });
});
