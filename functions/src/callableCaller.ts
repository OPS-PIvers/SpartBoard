import type { CallableRequest } from 'firebase-functions/v2/https';
import type { SubShareCaller } from './subShareAccess';

export function subShareCallerOf(
  request: CallableRequest
): SubShareCaller | null {
  const auth = request.auth;
  if (!auth) return null;
  return {
    uid: auth.uid,
    email: auth.token.email ?? null,
    emailVerified: auth.token.email_verified === true,
    anonymous: auth.token.firebase?.sign_in_provider === 'anonymous',
    studentRole: auth.token.studentRole === true,
  };
}

export function callerWithClaims(request: CallableRequest) {
  const caller = subShareCallerOf(request);
  return caller && { ...caller, claims: request.auth?.token };
}
