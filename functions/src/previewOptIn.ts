// Teachers add or remove only themselves on a preview's Beta list, and only where an admin allowed opt-in.
import './functionsInit';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { isAiTeacherCaller } from './aiCallerGate';
import { isExcludedFrom } from './permissionExclusion';
import { permissionAudienceAllows } from './featureGrant';

/** Most people one opt-in Beta list may hold, so a doc can't grow without bound. */
export const MAX_OPT_IN_BETA_USERS = 3000;

const FEATURE_ID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

export interface OptInRequest {
  featureId: string;
  optIn: boolean;
}

/** The request body, or throws invalid-argument. */
export function parseOptInRequest(data: unknown): OptInRequest {
  const d = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    unknown
  >;
  if (typeof d.featureId !== 'string' || !FEATURE_ID_RE.test(d.featureId))
    throw new HttpsError('invalid-argument', 'Unknown preview.');
  if (typeof d.optIn !== 'boolean')
    throw new HttpsError('invalid-argument', 'optIn must be true or false.');
  return { featureId: d.featureId, optIn: d.optIn };
}

/** True when this saved permission lets teachers join or leave its Beta list. */
export function optInOpen(perm: Record<string, unknown> | undefined): boolean {
  return (
    !!perm &&
    perm.userOptIn === true &&
    perm.enabled === true &&
    perm.accessLevel === 'beta' &&
    perm.graduated !== true
  );
}

export type OptInPlan =
  | { kind: 'write'; betaUsers: string[] }
  | { kind: 'unchanged' }
  | {
      kind: 'deny';
      code: 'failed-precondition' | 'permission-denied' | 'resource-exhausted';
      message: string;
    };

/** The Beta list after this caller joins or leaves it; touches only the caller's own email. */
export function planOptIn(
  perm: Record<string, unknown> | undefined,
  emailLower: string,
  optIn: boolean
): OptInPlan {
  if (!optInOpen(perm))
    return {
      kind: 'deny',
      code: 'failed-precondition',
      message: 'This preview is not open to opt in.',
    };
  const current = Array.isArray(perm?.betaUsers)
    ? perm.betaUsers.filter((e): e is string => typeof e === 'string')
    : [];
  const isMine = (e: string) => e.trim().toLowerCase() === emailLower;
  const listed = current.some(isMine);
  if (optIn) {
    if (isExcludedFrom(perm, emailLower))
      return {
        kind: 'deny',
        code: 'permission-denied',
        message: "You can't join this preview.",
      };
    if (listed) return { kind: 'unchanged' };
    if (current.length >= MAX_OPT_IN_BETA_USERS)
      return {
        kind: 'deny',
        code: 'resource-exhausted',
        message: 'This preview is full.',
      };
    return { kind: 'write', betaUsers: [...current, emailLower] };
  }
  if (!listed) return { kind: 'unchanged' };
  return { kind: 'write', betaUsers: current.filter((e) => !isMine(e)) };
}

export const setPreviewOptInV1 = onCall(
  { memory: '256MiB', timeoutSeconds: 30, cors: ALLOWED_ORIGINS },
  async (request) => {
    await assertViewAsAllowed(request);
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    const db = admin.firestore();
    const token = request.auth.token;
    if (!(await isAiTeacherCaller(db, token)))
      throw new HttpsError('permission-denied', 'Teacher account required.');
    const { featureId, optIn } = parseOptInRequest(request.data);
    const emailLower = (token.email ?? '').trim().toLowerCase();
    const ref = db.collection('global_permissions').doc(featureId);
    if (optIn) {
      // Buildings and tier can't change inside the transaction, so check them once up front.
      const snap = await ref.get();
      const perm = snap.data();
      if (
        optInOpen(perm) &&
        !(await permissionAudienceAllows(
          db,
          perm ?? {},
          emailLower,
          request.auth.uid
        ))
      )
        throw new HttpsError(
          'failed-precondition',
          "You can't join this preview."
        );
    }
    const plan = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const next = planOptIn(snap.data(), emailLower, optIn);
      if (next.kind === 'write') tx.update(ref, { betaUsers: next.betaUsers });
      return next;
    });
    if (plan.kind === 'deny') throw new HttpsError(plan.code, plan.message);
    return { optedIn: optIn };
  }
);
