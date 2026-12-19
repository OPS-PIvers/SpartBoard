const REFUSED_MESSAGES = new Set([
  'This quiz is not for you.',
  'Not your response.',
]);

export function isDrawRefused(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  const denied =
    e?.code === 'functions/permission-denied' ||
    e?.code === 'permission-denied';
  return denied && REFUSED_MESSAGES.has(e?.message ?? '');
}

interface BankDrawRun {
  draw: () => Promise<string[]>;
  onDrawn: (ids: string[]) => void;
  onRefused: () => void;
  onFailure: (err: unknown, n: number) => boolean;
  delayMs?: (n: number) => number;
}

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
