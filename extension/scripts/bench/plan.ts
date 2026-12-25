import type { BenchScenario } from './scenarios.ts';

export function waitPlan(steps: BenchScenario['steps']): (number | null)[] {
  let runStart: number | null = null;
  return steps.map((st, i) => {
    if (st.play === 'skip') {
      runStart ??= i;
      return null;
    }
    const waitFor = runStart ?? i;
    runStart = null;
    return st.play === 'rush' ? null : waitFor;
  });
}

export function redrawnSteps(renders: { current?: number }[]): Set<number> {
  const runs = renders
    .map((m) => m.current)
    .filter((c, i, all): c is number => c !== undefined && all[i - 1] !== c);
  return new Set(runs.filter((c, i) => runs.indexOf(c) !== i));
}

export function shardOf<T>(items: T[], shard: string): T[] {
  if (!shard) return items;
  const match = /^(\d+)\/(\d+)$/.exec(shard);
  const [index, count] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
  if (index < 1 || index > count) {
    throw new Error(`Invalid shard ${shard}: expected I/N with 1 <= I <= N`);
  }
  return items.filter((_, i) => i % count === index - 1);
}
