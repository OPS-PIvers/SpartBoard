/** Keeps the last tour loads briefly, so View steps then Start fetches pictures once. */
export function createTourLoadCache(
  now: () => number,
  ttlMs = 120_000,
  max = 3
) {
  const kept = new Map<string, { at: number; value: unknown }>();
  return {
    get(setId: string): unknown {
      const hit = kept.get(setId);
      if (!hit) return undefined;
      if (now() - hit.at > ttlMs) {
        kept.delete(setId);
        return undefined;
      }
      return hit.value;
    },
    put(setId: string, value: unknown) {
      kept.delete(setId);
      kept.set(setId, { at: now(), value });
      for (const oldest of kept.keys()) {
        if (kept.size <= max) break;
        kept.delete(oldest);
      }
    },
  };
}
