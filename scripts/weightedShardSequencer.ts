import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { BaseSequencer } from 'vitest/node';
import type { TestSpecification } from 'vitest/node';

const recorded = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'test-durations.json'), 'utf-8')
) as Record<
  'root' | 'rules',
  { defaultMs: number; files: Record<string, number> }
>;

export function assignShards(
  paths: string[],
  count: number,
  msOf: (path: string) => number
): string[][] {
  const shards = Array.from({ length: count }, () => ({
    ms: 0,
    paths: [] as string[],
  }));
  const heaviestFirst = [...paths].sort(
    (a, b) => msOf(b) - msOf(a) || (a < b ? -1 : 1)
  );
  for (const path of heaviestFirst) {
    const lightest = shards.reduce((best, shard) =>
      shard.ms < best.ms ? shard : best
    );
    lightest.ms += msOf(path);
    lightest.paths.push(path);
  }
  return shards.map((shard) => shard.paths);
}

export const recordedMs =
  (suite: keyof typeof recorded) =>
  (path: string): number =>
    recorded[suite].files[path] ?? recorded[suite].defaultMs;

export function weightedShardSequencer(suite: keyof typeof recorded) {
  return class WeightedShardSequencer extends BaseSequencer {
    override shard(files: TestSpecification[]): Promise<TestSpecification[]> {
      const { shard, root } = this.ctx.config;
      if (!shard) return Promise.resolve(files);
      const pathOf = (spec: TestSpecification) =>
        relative(root, spec.moduleId).split('\\').join('/');
      const paths = [...new Set(files.map(pathOf))];
      const mine = new Set(
        assignShards(paths, shard.count, recordedMs(suite))[shard.index - 1]
      );
      return Promise.resolve(files.filter((spec) => mine.has(pathOf(spec))));
    }
  };
}
