import { serverTimestamp } from 'firebase/firestore';
import type { FlashcardProgressWrite } from './adapters';

export const toProgressDoc = (
  payload: FlashcardProgressWrite
): Record<string, unknown> => ({
  ...payload,
  ...(payload.attemptStartedAt ? { attemptStartedAt: serverTimestamp() } : {}),
});
