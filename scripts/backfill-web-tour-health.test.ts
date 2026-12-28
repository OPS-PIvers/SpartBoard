import { describe, expect, it } from 'vitest';
import { planHealth, resolveProject } from './backfill-web-tour-health.mjs';

const runs = [
  { v: 9, surface: 'web', done: true, misses: ['s1'], weak: [] },
  { v: 9, surface: 'web', done: false, misses: ['s1'], weak: [] },
];
const summary = {
  v: 9,
  runs: 2,
  done: 1,
  steps: { s1: { misses: 2, weak: 0 } },
  alerted: [],
};

describe('planHealth', () => {
  it('writes a summary where there is none', () => {
    expect(planHealth(9, runs, undefined)).toEqual(summary);
    expect(planHealth(9, [], undefined)).toEqual({
      v: 9,
      runs: 0,
      done: 0,
      steps: {},
      alerted: [],
    });
  });

  it('leaves a current summary alone', () => {
    expect(planHealth(9, runs, { ...summary, updatedAt: 1 })).toBeNull();
  });

  it('keeps alerted steps only for the same version', () => {
    const stored = { ...summary, runs: 1, alerted: ['s1'] };
    expect(planHealth(9, runs, stored)).toEqual({
      ...summary,
      alerted: ['s1'],
    });
    expect(planHealth(9, runs, { ...stored, v: 8 })).toEqual(summary);
  });
});

describe('resolveProject', () => {
  it('maps dev and prod and refuses a mismatch', () => {
    expect(resolveProject('dev', undefined)).toBe('spartboard-dev');
    expect(resolveProject('prod', 'spartboard')).toBe('spartboard');
    expect(() => resolveProject('prod', 'spartboard-dev')).toThrow(/disagrees/);
    expect(resolveProject(null, 'spartboard')).toBeNull();
  });
});
