import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { redrawnSteps, shardOf, waitPlan } from './plan.ts';
import { SCENARIOS } from './scenarios.ts';

describe('bench play plan', () => {
  it('waits for every step of an ordinary tour', () => {
    expect(waitPlan([{ target: 'a' }, { target: 'b' }])).toEqual([0, 1]);
  });

  it('clicks ahead from the first skipped step and rushes without waiting', () => {
    expect(
      waitPlan([
        { target: 'a' },
        { target: 'b', play: 'skip' },
        { target: 'c', play: 'skip' },
        { target: 'd' },
        { target: 'e', play: 'rush' },
        { target: 'f' },
      ])
    ).toEqual([0, null, null, 1, null, 5]);
  });

  it('keeps every click-ahead in the ahead scenario within three steps', () => {
    const ahead = SCENARIOS.find((s) => s.name === 'ahead')!;
    waitPlan(ahead.steps).forEach((w, i) => {
      if (w !== null) expect(i - w).toBeLessThanOrEqual(3);
    });
  });
});

describe('tips drawn twice', () => {
  it('counts a step whose tip comes back after another step', () => {
    const renders = [1, 1, 2, 2, 3, 2, 4].map((current) => ({ current }));
    expect([...redrawnSteps(renders)]).toEqual([2]);
  });

  it('does not count repeated renders of the same step', () => {
    const renders = [1, 1, 1, 2, 3, 3].map((current) => ({ current }));
    expect(redrawnSteps(renders).size).toBe(0);
  });
});

describe('shardOf', () => {
  const names = SCENARIOS.map((s) => s.name);

  it('puts every scenario in exactly one shard', () => {
    for (const count of [1, 3, 4, 5]) {
      const shards = Array.from({ length: count }, (_, i) =>
        shardOf(names, `${i + 1}/${count}`)
      );
      expect(shards.flat().sort()).toEqual([...names].sort());
      expect(shards.every((s) => s.length > 0)).toBe(true);
    }
  });

  it('plays everything without a shard and rejects a bad one', () => {
    expect(shardOf(names, '')).toEqual(names);
    for (const bad of ['0/3', '4/3', 'a/b', '2'])
      expect(() => shardOf(names, bad)).toThrow(/Invalid shard/);
  });

  it('matches the matrix in pr-validation.yml', () => {
    const yaml = readFileSync(
      resolve(
        import.meta.dirname,
        '../../../.github/workflows/pr-validation.yml'
      ),
      'utf-8'
    );
    const job = yaml.slice(yaml.indexOf('\n  extension-bench:'));
    const count = Number(
      /--shard=\$\{\{ matrix\.shard \}\}\/(\d+)/.exec(job)?.[1]
    );
    expect(
      /shard: \[([\d, ]+)\]/.exec(job)?.[1].split(',').map(Number)
    ).toEqual(Array.from({ length: count }, (_, i) => i + 1));
  });
});
