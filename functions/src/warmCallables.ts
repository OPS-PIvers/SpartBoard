import * as logger from 'firebase-functions/logger';
import { safeErr } from './safeLog';

const WARM_CALLABLES = ['getPseudonymsForAssignmentV1'];
const WARM_TIMEOUT_MS = 30_000;

export async function keepCallablesWarm(): Promise<void> {
  const project = process.env.GCLOUD_PROJECT;
  if (!project || process.env.FUNCTIONS_EMULATOR === 'true') return;
  await Promise.all(
    WARM_CALLABLES.map(async (name) => {
      try {
        await fetch(
          `https://us-central1-${project}.cloudfunctions.net/${name}`,
          { method: 'OPTIONS', signal: AbortSignal.timeout(WARM_TIMEOUT_MS) }
        );
      } catch (err) {
        logger.warn('[keepCallablesWarm] ping failed', {
          name,
          err: safeErr(err),
        });
      }
    })
  );
}
