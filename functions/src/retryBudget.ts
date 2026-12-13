import * as logger from 'firebase-functions/logger';

const MAX_RETRY_AGE_MS = 2 * 60 * 60_000;

/** A failure past this age is logged and dropped, so a bad event cannot retry for days. */
export async function failUnlessStale(
  time: string | undefined,
  run: () => Promise<void>,
  label = 'gradeIndex'
): Promise<void> {
  try {
    await run();
  } catch (err) {
    const at = time ? Date.parse(time) : NaN;
    if (Number.isFinite(at) && Date.now() - at > MAX_RETRY_AGE_MS) {
      logger.error(`${label}: dropping stale event after retries`, {
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    throw err;
  }
}
