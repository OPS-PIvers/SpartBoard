import { serverTimestamp } from 'firebase/firestore';
import type { FlashcardProgressWrite } from './adapters';

/** Swaps the 'server' start marker for a Firestore server-timestamp sentinel. */
export const toProgressDoc = (
  payload: FlashcardProgressWrite
): Record<string, unknown> => ({
  ...payload,
  ...(payload.attemptStartedAt ? { attemptStartedAt: serverTimestamp() } : {}),
});
