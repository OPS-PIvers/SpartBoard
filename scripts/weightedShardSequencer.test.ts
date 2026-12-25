import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { heavyFiles, msByPath, SUITES } from './recordTestDurations.mjs';
import { assignShards, recordedMs } from './weightedShardSequencer.ts';

const recorded = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'test-durations.json'), 'utf-8')
) as Record<
  'root' | 'rules',
  { defaultMs: number; files: Record<string, number> }
>;

describe('assignShards', () => {
  const ms: Record<string, number> = { a: 90, b: 50, c: 40, d: 10, e: 10 };
  const msOf = (path: string) => ms[path];

  it('puts every file in exactly one shard', () => {
    for (const count of [1, 2, 3, 5, 8]) {
      const shards = assignShards(Object.keys(ms), count, msOf);
      expect(shards).toHaveLength(count);
      expect(shards.flat().sort()).toEqual(Object.keys(ms));
    }
  });

  it('evens out the recorded time, not the file count', () => {
    const total = (paths: string[]) =>
      paths.reduce((sum, path) => sum + msOf(path), 0);
    expect(assignShards(Object.keys(ms), 2, msOf).map(total)).toEqual([
      100, 100,
    ]);
  });

  it('gives every runner the same split whatever order the files arrive in', () => {
    const paths = Object.keys(ms);
    expect(assignShards([...paths].reverse(), 3, msOf)).toEqual(
      assignShards(paths, 3, msOf)
    );
  });
});

describe('recorded durations', () => {
  it('gives a file with no record the suite default', () => {
    expect(recordedMs('root')('new.test.ts')).toBe(recorded.root.defaultMs);
    expect(recorded.root.defaultMs).toBe(SUITES.root.defaultMs);
    expect(recorded.rules.defaultMs).toBe(SUITES.rules.defaultMs);
  });
});

describe('recordTestDurations', () => {
  it('keeps only slow files, by repo path', () => {
    const report = {
      testResults: [
        { name: '/ci/tests/slow.test.ts', startTime: 0, endTime: 9040 },
        { name: '/ci/tests/quick.test.ts', startTime: 0, endTime: 40 },
      ],
    };
    expect(heavyFiles(msByPath(report, '/ci'), SUITES.rules)).toEqual({
      'tests/slow.test.ts': 9000,
    });
  });
});
