/** True when the server refused this student's draw, which a retry or refresh can't fix. */
export function isDrawRefused(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  const denied =
    e?.code === 'functions/permission-denied' ||
    e?.code === 'permission-denied';
  // The join write can reach the server after the first draw call, so that denial is retried.
  return denied && e?.message !== 'Join the quiz first.';
}

interface BankDrawRun {
  draw: () => Promise<string[]>;
  onDrawn: (ids: string[]) => void;
  /** The server refused the draw; no retry follows. */
  onRefused: () => void;
  /** Return true to stop retrying; `n` counts failures so far, from 0. */
  onFailure: (err: unknown, n: number) => boolean;
  delayMs?: (n: number) => number;
}

/** Draws once, retrying with backoff until it lands, a failure handler stops it, or the draw is refused. */
export function runBankDraw(run: BankDrawRun): () => void {
  const delayMs = run.delayMs ?? ((n) => Math.min(1000 * 2 ** n, 15000));
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const attempt = (n: number) => {
    run
      .draw()
      .then((ids) => {
        if (cancelled) return;
        if (ids.length === 0) throw new Error('Empty draw');
        run.onDrawn(ids);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isDrawRefused(err)) {
          run.onRefused();
          return;
        }
        if (run.onFailure(err, n)) return;
        timer = setTimeout(() => attempt(n + 1), delayMs(n));
      });
  };
  attempt(0);
  return () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
  };
}
