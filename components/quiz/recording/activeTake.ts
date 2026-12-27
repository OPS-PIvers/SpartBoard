export interface ActiveTake {
  commitNow: () => Promise<boolean | void>;
}

const COMMIT_WAIT_MS = 10_000;
const COMMIT_ATTEMPTS = 3;
const COMMIT_RETRY_MS = 1_000;

let active: ActiveTake | null = null;
let cutoffLeftUnsaved = false;

export function registerActiveTake(take: ActiveTake): () => void {
  active = take;
  return () => {
    if (active === take) active = null;
  };
}

export const lastCutoffLeftTakeUnsaved = (): boolean => cutoffLeftUnsaved;

export async function commitActiveTake(
  waitMs: number = COMMIT_WAIT_MS
): Promise<void> {
  cutoffLeftUnsaved = false;
  const take = active;
  if (!take) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  const commitUntilSaved = async (): Promise<boolean> => {
    for (let attempt = 1; ; attempt += 1) {
      const saved = await take.commitNow();
      if (saved !== false) return true;
      if (attempt === COMMIT_ATTEMPTS || expired) return false;
      await new Promise((resolve) => setTimeout(resolve, COMMIT_RETRY_MS));
      if (expired || active !== take) return false;
    }
  };
  try {
    const saved = await Promise.race([
      commitUntilSaved(),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), waitMs);
      }),
    ]);
    cutoffLeftUnsaved = !saved;
  } catch (err) {
    cutoffLeftUnsaved = true;
    console.error('[activeTake] commit before cutoff failed:', err);
  } finally {
    expired = true;
    if (timer !== undefined) clearTimeout(timer);
  }
}
