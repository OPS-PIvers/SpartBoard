import { isDocumentId } from './utils/ids';
import { HttpsError } from 'firebase-functions/v2/https';

export function sessionIdOf(data: unknown): string {
  const id = (data as { sessionId?: unknown } | null)?.sessionId;
  if (!isDocumentId(id))
    throw new HttpsError('invalid-argument', 'sessionId is required.');
  return id;
}
