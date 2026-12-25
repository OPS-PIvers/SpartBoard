import { HttpsError } from 'firebase-functions/v2/https';

export const refuse = (reason: string) =>
  new HttpsError('failed-precondition', 'Cannot do that now.', { reason });
