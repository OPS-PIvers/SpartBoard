export async function withDeadline<T>(
  work: Promise<T>,
  ms: number
): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<{ timedOut: true }>((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), ms);
  });
  try {
    return await Promise.race([
      work.then((value) => ({ timedOut: false as const, value })),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function readWithin<T>(
  work: () => Promise<T>,
  { untilMs, maxMs }: { untilMs: number; maxMs: number }
): Promise<T> {
  const ms = Math.min(maxMs, untilMs - Date.now());
  if (ms <= 0) throw new Error('no time left to read');
  const result = await withDeadline(work(), ms);
  if (result.timedOut) throw new Error(`timed out after ${ms} ms`);
  return result.value;
}
