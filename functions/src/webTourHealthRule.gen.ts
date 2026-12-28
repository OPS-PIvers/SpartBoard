// Generated from components/tours/web/webTourHealthRule.ts by tests/webTourHealthSharedCopy.test.ts; rerun it with UPDATE_WEB_TOUR_HEALTH_COPY=1.
export type WeakClue = 'text' | 'css' | 'score';

export type WeakCounts = Record<WeakClue, number>;

export interface WebTourFieldStats {
  runs: number;
  done: number;
  misses: Map<string, number>;
  weak: Map<string, WeakCounts>;
}

export interface FieldRun {
  v?: unknown;
  surface?: unknown;
  done?: unknown;
  misses?: unknown;
  weak?: unknown;
}

export interface StepHealth {
  misses: number;
  weak: number;
}

export interface TourHealthCounts {
  v: number;
  runs: number;
  done: number;
  steps: Record<string, StepHealth>;
}

export const ALERT_AFTER_RUNS = 1;
export const MAX_HEALTH_STEPS = 200;
export const MAX_HEALTH_STEP_ID = 200;

export type WebStepState = 'ok' | 'weak' | 'missed';

export function stepStateOf(misses: number, weak: number): WebStepState {
  if (misses + weak <= ALERT_AFTER_RUNS) return 'ok';
  return misses > 0 ? 'missed' : 'weak';
}

export function parseWeak(
  entry: string
): { stepId: string; clue: WeakClue } | null {
  const at = entry.lastIndexOf(':');
  if (at <= 0) return null;
  const clue = entry.slice(at + 1);
  if (clue !== 'text' && clue !== 'css' && clue !== 'score') return null;
  return { stepId: entry.slice(0, at), clue };
}

const uniqueStrings = (list: unknown): string[] =>
  Array.isArray(list)
    ? [...new Set(list.filter((s): s is string => typeof s === 'string'))]
    : [];

export function webFieldStatsOf(
  runs: readonly FieldRun[],
  version: number
): WebTourFieldStats {
  const current = runs.filter(
    (run) => run.v === version && run.surface === 'web'
  );
  const misses = new Map<string, number>();
  const weak = new Map<string, WeakCounts>();
  for (const run of current) {
    for (const id of uniqueStrings(run.misses)) {
      misses.set(id, (misses.get(id) ?? 0) + 1);
    }
    for (const entry of uniqueStrings(run.weak)) {
      const parsed = parseWeak(entry);
      if (!parsed) continue;
      const counts = weak.get(parsed.stepId) ?? {
        text: 0,
        css: 0,
        score: 0,
      };
      counts[parsed.clue]++;
      weak.set(parsed.stepId, counts);
    }
  }
  return {
    runs: current.length,
    done: current.filter((run) => run.done === true).length,
    misses,
    weak,
  };
}

const storableStepId = (id: string): boolean =>
  id.length > 0 && id.length <= MAX_HEALTH_STEP_ID && !/^__.*__$/.test(id);

export function healthCountsOf(
  runs: readonly FieldRun[],
  version: number
): TourHealthCounts {
  const stats = webFieldStatsOf(runs, version);
  const steps = [...new Set([...stats.misses.keys(), ...stats.weak.keys()])]
    .filter(storableStepId)
    .map((id) => {
      const w = stats.weak.get(id);
      const health: StepHealth = {
        misses: stats.misses.get(id) ?? 0,
        weak: w ? w.text + w.css + w.score : 0,
      };
      return [id, health] as const;
    })
    .sort(
      ([a, x], [b, y]) =>
        y.misses + y.weak - (x.misses + x.weak) || (a < b ? -1 : 1)
    )
    .slice(0, MAX_HEALTH_STEPS);
  return {
    v: version,
    runs: stats.runs,
    done: stats.done,
    steps: Object.fromEntries(steps),
  };
}
