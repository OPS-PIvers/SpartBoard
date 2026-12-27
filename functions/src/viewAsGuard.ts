import { HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { hasDeactivatedClaim, isStrictSuperAdmin } from './authz';

export const VIEW_AS_SESSIONS = 'view_as_sessions';

export interface ViewAsClaim {
  by: string;
  sid: string;
  ro: boolean;
  adminTarget: boolean;
  exp: number;
  student?: boolean;
}

interface RequestWithAuth {
  auth?: { uid?: string; token?: unknown } | null;
  data?: unknown;
}

export interface ViewAsGuardOptions {
  read?: boolean;
  outward?: boolean;
  allowDeactivated?: boolean;
}

export function readViewAsClaim(request: RequestWithAuth): ViewAsClaim | null {
  const token = request.auth?.token;
  if (!token || typeof token !== 'object') return null;
  const raw = (token as Record<string, unknown>).viewAs;
  if (raw === undefined || raw === null) return null;
  const c = (typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    by: typeof c.by === 'string' ? c.by : '',
    sid: typeof c.sid === 'string' ? c.sid : '',
    ro: c.ro !== false,
    adminTarget: c.adminTarget !== false,
    exp: typeof c.exp === 'number' ? c.exp : 0,
    ...(c.student === true ? { student: true } : {}),
  };
}

export const LEGACY_PIN_TOKEN_GRACE_MS = 12 * 60 * 60 * 1000;

export function assertPinLoginSession(
  request: RequestWithAuth,
  now: number = Date.now()
): void {
  const token = request.auth?.token;
  if (!token || typeof token !== 'object') return;
  const claims = token as Record<string, unknown>;
  if (claims.pinLogin !== true) return;
  if (
    claims.pinSessionId === undefined &&
    typeof claims.auth_time === 'number' &&
    now < claims.auth_time * 1000 + LEGACY_PIN_TOKEN_GRACE_MS
  ) {
    return;
  }
  const data = request.data;
  const sessionId =
    data && typeof data === 'object'
      ? (data as Record<string, unknown>).sessionId
      : undefined;
  if (sessionId !== undefined && sessionId !== claims.pinSessionId) {
    throw new HttpsError(
      'permission-denied',
      'Join this activity with your PIN.'
    );
  }
}

export function sessionEnded(): HttpsError {
  return new HttpsError('permission-denied', 'This View as session has ended.');
}

function toMillis(value: unknown): number {
  if (typeof value === 'number') return value;
  const t = value as { toMillis?: () => unknown } | null;
  return typeof t?.toMillis === 'function' ? Number(t.toMillis()) : 0;
}

async function assertSessionLive(
  claim: ViewAsClaim,
  uid: string | undefined,
  now: number
): Promise<void> {
  const db = admin.firestore();
  const [sessionSnap, superAdmin] = await Promise.all([
    db.doc(`${VIEW_AS_SESSIONS}/${claim.sid}`).get(),
    isStrictSuperAdmin(db, claim.by),
  ]);
  const s = sessionSnap.exists ? (sessionSnap.data() ?? {}) : null;
  if (
    !s ||
    (s.endedAt !== null && s.endedAt !== undefined) ||
    s.by !== claim.by ||
    (!claim.student && s.targetUid !== uid) ||
    now >= toMillis(s.expiresAt) ||
    !superAdmin
  ) {
    throw sessionEnded();
  }
}

export async function assertViewAsAllowed(
  request: RequestWithAuth,
  options: ViewAsGuardOptions = {},
  now: number = Date.now()
): Promise<ViewAsClaim | null> {
  assertPinLoginSession(request, now);
  if (!options.allowDeactivated && hasDeactivatedClaim(request.auth?.token)) {
    throw new HttpsError(
      'permission-denied',
      'This account has been deactivated.'
    );
  }
  const claim = readViewAsClaim(request);
  if (!claim) return null;
  if (!claim.sid || !claim.by || now >= claim.exp) throw sessionEnded();
  if (!options.read || options.outward) {
    if (claim.ro) {
      throw new HttpsError('permission-denied', 'Unlock edits to do this.');
    }
  }
  await assertSessionLive(claim, request.auth?.uid, now);
  return claim;
}
