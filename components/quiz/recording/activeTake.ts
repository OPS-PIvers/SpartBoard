export interface ActiveTake {
  commitNow: () => Promise<boolean | void>;
}

const COMMIT_WAIT_MS = 10_000;
const COMMIT_ATTEMPTS = 3;
const COMMIT_RETRY_MS = 1_000;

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
  let expired = false;
  const commitUntilSaved = async () => {
    for (let attempt = 1; ; attempt += 1) {
      const saved = await take.commitNow();
      if (saved !== false || attempt === COMMIT_ATTEMPTS || expired) return;
      await new Promise((resolve) => setTimeout(resolve, COMMIT_RETRY_MS));
      if (expired || active !== take) return;
    }
  };
  try {
    await Promise.race([
      commitUntilSaved(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, waitMs);
      }),
    ]);
  } catch (err) {
    console.error('[activeTake] commit before cutoff failed:', err);
  } finally {
    expired = true;
    if (timer !== undefined) clearTimeout(timer);
  }
}
