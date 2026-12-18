declare const __SPART_BENCH__: boolean | undefined;

export const BENCH = typeof __SPART_BENCH__ !== 'undefined' && __SPART_BENCH__;

export function benchMark(name: string, data: Record<string, unknown> = {}) {
  if (!BENCH) return;
  // eslint-disable-next-line no-console -- the harness reads these lines
  console.debug(
    `[sbbench] ${JSON.stringify({ name, t: performance.timeOrigin + performance.now(), ...data })}`
  );
}
