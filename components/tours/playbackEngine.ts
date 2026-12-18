export const LOOKAHEAD_STEPS = 3;
export const SETTLE_QUIET_MS = 120;
export const SETTLE_CAP_MS = 1000;
export const TICK_MS = 200;
export const GLIDE_MS = 300;
export const WAITING_AFTER_MS = 3000;
export const WEB_WAITING_AFTER_MS = 4000;

export const LIVE_TICK_MS = 350;
export const LIVE_GLIDE_MS = 200;

export const rhythmOf = (reducedMotion: boolean, live = false) =>
  reducedMotion
    ? { tickMs: 0, glideMs: 0 }
    : live
      ? { tickMs: LIVE_TICK_MS, glideMs: LIVE_GLIDE_MS }
      : { tickMs: TICK_MS, glideMs: GLIDE_MS };

export interface EngineStep {
  id: string;
}

export interface RunProgress {
  index: number;
  skipped?: readonly string[];
}

export function lookaheadIndices(
  current: number,
  total: number,
  lookahead = LOOKAHEAD_STEPS
): number[] {
  const out: number[] = [];
  for (let i = Math.max(0, current); i < total && i <= current + lookahead; i++)
    out.push(i);
  return out;
}

export function matchLookahead<S>(
  steps: readonly S[],
  current: number,
  hit: (step: S, index: number) => boolean,
  lookahead = LOOKAHEAD_STEPS
): number | null {
  for (const i of lookaheadIndices(current, steps.length, lookahead))
    if (hit(steps[i], i)) return i;
  return null;
}

export function matchPageAhead<S>(
  steps: readonly S[],
  current: number,
  url: string,
  onPage: (step: S, url: string) => boolean,
  leadsAway: (step: S) => boolean = () => true,
  lookahead = LOOKAHEAD_STEPS
): number | null {
  if (!steps[current] || onPage(steps[current], url)) return null;
  return matchLookahead(
    steps,
    current,
    (step, i) =>
      leadsAway(step) &&
      !onPage(step, url) &&
      i + 1 < steps.length &&
      onPage(steps[i + 1], url),
    lookahead
  );
}

const skippedOf = (run: RunProgress): readonly string[] => run.skipped ?? [];

export function catchUp<R extends RunProgress>(
  run: R,
  steps: readonly EngineStep[],
  matched: number
): R & { skipped: string[] } {
  const passed = steps
    .slice(Math.max(0, run.index), Math.max(0, matched))
    .map((s) => s.id);
  const skipped = [...skippedOf(run)];
  for (const id of passed) if (!skipped.includes(id)) skipped.push(id);
  const done = steps[matched]?.id;
  return {
    ...run,
    index: matched + 1,
    skipped: skipped.filter((id) => id !== done),
  };
}

export function enterRun<R extends RunProgress>(
  run: R,
  steps: readonly EngineStep[],
  index: number
): R {
  const id = steps[index]?.id;
  const had = skippedOf(run);
  if (!id || !had.includes(id)) return { ...run, index };
  return { ...run, index, skipped: had.filter((s) => s !== id) };
}

export function skippedIndices(
  run: RunProgress,
  steps: readonly EngineStep[]
): number[] {
  const skipped = new Set(skippedOf(run));
  return steps.flatMap((s, i) => (skipped.has(s.id) ? [i] : []));
}

export function previousSkipped(
  run: RunProgress,
  steps: readonly EngineStep[]
): number | null {
  const before = skippedIndices(run, steps).filter((i) => i < run.index);
  return before.length > 0 ? before[before.length - 1] : null;
}

export function backTarget(
  run: RunProgress,
  steps: readonly EngineStep[]
): number {
  return previousSkipped(run, steps) ?? Math.max(0, run.index - 1);
}

export function takeBackUrl(
  urlPattern: string,
  visited: readonly string[],
  current: string,
  matches: (pattern: string, url: string) => boolean
): string | null {
  const trim = (u: string) => u.replace(/\/$/, '');
  const exact = !urlPattern.includes('*') ? urlPattern : null;
  const url =
    exact ?? [...visited].reverse().find((u) => matches(urlPattern, u)) ?? null;
  return url && trim(url) !== trim(current) ? url : null;
}

export interface SettleOptions {
  quietMs?: number;
  capMs?: number;
}

export type SettleReason = 'quiet' | 'cap';

export interface SettleTracker {
  readonly startedAt: number;
  change(now: number): void;
  due(now: number): number;
  settled(now: number): SettleReason | null;
}

export function createSettle(
  now: number,
  { quietMs = SETTLE_QUIET_MS, capMs = SETTLE_CAP_MS }: SettleOptions = {}
): SettleTracker {
  let last = now;
  const settled = (at: number): SettleReason | null =>
    at - last >= quietMs ? 'quiet' : at - now >= capMs ? 'cap' : null;
  return {
    startedAt: now,
    change(at) {
      last = Math.max(last, at);
    },
    due(at) {
      if (settled(at)) return 0;
      return Math.max(0, Math.min(last + quietMs, now + capMs) - at);
    },
    settled,
  };
}

export interface SettleHost {
  now(): number;
  setTimer(ms: number, cb: () => void): () => void;
  watch(onChange: () => void): () => void;
}

export interface SettleWait {
  done: Promise<SettleReason>;
  cancel(): void;
}

export function waitForSettle(
  host: SettleHost,
  opts: SettleOptions = {}
): SettleWait {
  const tracker = createSettle(host.now(), opts);
  let stopTimer: (() => void) | null = null;
  let unwatch: (() => void) | null = null;
  let finished = false;
  let resolve: (r: SettleReason) => void = () => undefined;
  const done = new Promise<SettleReason>((r) => {
    resolve = r;
  });
  const end = () => {
    finished = true;
    stopTimer?.();
    stopTimer = null;
    unwatch?.();
    unwatch = null;
  };
  const check = () => {
    if (finished) return;
    const at = host.now();
    const reason = tracker.settled(at);
    if (reason) {
      end();
      resolve(reason);
      return;
    }
    stopTimer?.();
    stopTimer = host.setTimer(Math.max(1, tracker.due(at)), check);
  };
  unwatch = host.watch(() => {
    if (!finished) tracker.change(host.now());
  });
  check();
  return { done, cancel: end };
}
