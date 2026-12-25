import { LEGACY_PIN_TOKEN_GRACE_MS } from './viewAsGuard';
import { nonEmptyStringsIn } from './utils/guards';

function sessionClassesOf(session: Record<string, unknown>): string[] {
  const listed = nonEmptyStringsIn(session.classIds);
  return listed.length ? listed : nonEmptyStringsIn([session.classId]);
}

const sharesClass = (
  session: Record<string, unknown>,
  claims: Record<string, unknown>
): boolean => {
  const tokenClasses = nonEmptyStringsIn(claims.classIds);
  return sessionClassesOf(session).some((c) => tokenClasses.includes(c));
};

export function pinTokenReachesSession(
  claims: Record<string, unknown>,
  sessionId: string,
  session: Record<string, unknown>,
  now: number
): boolean {
  if (claims.pinLogin !== true) return true;
  if (claims.pinSessionId !== undefined) {
    return claims.pinSessionId === sessionId;
  }
  if (
    typeof claims.auth_time !== 'number' ||
    now >= claims.auth_time * 1000 + LEGACY_PIN_TOKEN_GRACE_MS
  ) {
    return false;
  }
  return sharesClass(session, claims);
}

export function studentTokenReachesSession(
  claims: Record<string, unknown>,
  sessionId: string,
  session: Record<string, unknown>,
  now: number
): boolean {
  if (claims.pinLogin === true) {
    return pinTokenReachesSession(claims, sessionId, session, now);
  }
  if (claims.studentRole !== true) return true;
  if (sessionClassesOf(session).length === 0) return true;
  return sharesClass(session, claims);
}
