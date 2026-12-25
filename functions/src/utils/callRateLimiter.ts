const WINDOW_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 5_000;

export function createCallRateLimiter(globalMaxCalls: number) {
  const callCounts = new Map<string, number[]>();
  let globalCallTimes: number[] = [];

  return function isRateLimited(
    uid: string,
    now: number,
    maxCalls: number
  ): boolean {
    globalCallTimes = globalCallTimes.filter((t) => now - t < WINDOW_MS);
    if (globalCallTimes.length >= globalMaxCalls) return true;

    const calls = (callCounts.get(uid) ?? []).filter(
      (t) => now - t < WINDOW_MS
    );
    callCounts.set(uid, calls);
    for (const [key, times] of callCounts) {
      if (key !== uid && times.every((t) => now - t >= WINDOW_MS)) {
        callCounts.delete(key);
      }
    }
    while (callCounts.size > MAX_ENTRIES) {
      const oldestKey = callCounts.keys().next().value;
      if (oldestKey === undefined) break;
      callCounts.delete(oldestKey);
    }
    if (calls.length >= maxCalls) return true;
    globalCallTimes.push(now);
    calls.push(now);
    return false;
  };
}
