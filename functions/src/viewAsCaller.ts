import { HttpsError } from 'firebase-functions/v2/https';

export function verifiedCallerEmail(request: {
  auth?: { token?: Record<string, unknown> } | null;
}): string {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  const token = request.auth.token ?? {};
  const email = typeof token.email === 'string' ? token.email : '';
  if (!email || token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'A verified email is required.');
  }
  return email.toLowerCase();
}
