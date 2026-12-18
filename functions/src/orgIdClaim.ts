import type * as admin from './firebaseAdmin';
import type { Firestore } from 'firebase-admin/firestore';
import {
  DEACTIVATED_CLAIM,
  OPERATOR_ORG_ID,
  isRevokedMemberStatus,
} from './authz';

export const ORG_ID_CLAIM = 'orgId';

type ClaimAuth = Pick<admin.auth.Auth, 'getUser' | 'setCustomUserClaims'>;

export function tokenOrgId(token: Record<string, unknown>): string | null {
  const value = token[ORG_ID_CLAIM];
  return typeof value === 'string' && value ? value : null;
}

export async function syncOrgIdClaim(
  auth: ClaimAuth,
  db: Firestore,
  uid: string,
  token: Record<string, unknown>,
  orgId: string | null
): Promise<boolean> {
  if (token.studentRole === true) return false;
  if (tokenOrgId(token) === orgId) return false;
  const user = await auth.getUser(uid);
  const claims: Record<string, unknown> = { ...(user.customClaims ?? {}) };
  const stored =
    typeof claims[ORG_ID_CLAIM] === 'string' ? claims[ORG_ID_CLAIM] : null;
  if (stored === orgId) return false;
  if (claims[DEACTIVATED_CLAIM] === true) return false;
  if (orgId === null) delete claims[ORG_ID_CLAIM];
  else claims[ORG_ID_CLAIM] = orgId;
  await auth.setCustomUserClaims(uid, claims);
  if (
    (await hasRevokedOperatorMemberDoc(db, user.email)) ||
    (orgId !== null &&
      orgId !== OPERATOR_ORG_ID &&
      (await hasRevokedMemberDoc(db, orgId, user.email)))
  ) {
    const fresh = await auth.getUser(uid);
    await auth.setCustomUserClaims(uid, {
      ...(fresh.customClaims ?? {}),
      [DEACTIVATED_CLAIM]: true,
    });
  }
  return true;
}

export async function hasRevokedOperatorMemberDoc(
  db: Firestore,
  email: string | undefined
): Promise<boolean> {
  return hasRevokedMemberDoc(db, OPERATOR_ORG_ID, email);
}

export async function hasRevokedMemberDoc(
  db: Firestore,
  orgId: string,
  email: string | undefined
): Promise<boolean> {
  const emailLower = email?.toLowerCase() ?? '';
  if (!emailLower) return false;
  const snap = await db
    .doc(`organizations/${orgId}/members/${emailLower}`)
    .get();
  return snap.exists && isRevokedMemberStatus(snap.get('status'));
}
