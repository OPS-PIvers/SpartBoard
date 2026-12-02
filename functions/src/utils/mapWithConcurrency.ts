// Runs `fn` over `items` with at most `limit` calls in flight.
export async function mapWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, () =>
    (async () => {
      while (next < items.length) {
        const item = items[next];
        next += 1;
        await fn(item);
      }
    })()
  );
  await Promise.all(workers);
}
