export interface ActiveTake {
  commitNow: () => Promise<void>;
}

const COMMIT_WAIT_MS = 10_000;

let active: ActiveTake | null = null;

export function registerActiveTake(take: ActiveTake): () => void {
  active = take;
  return () => {
    if (active === take) active = null;
  };
}

export async function commitActiveTake(
  waitMs: number = COMMIT_WAIT_MS
): Promise<void> {
  const take = active;
  if (!take) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      take.commitNow(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, waitMs);
      }),
    ]);
  } catch (err) {
    console.error('[activeTake] commit before cutoff failed:', err);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
