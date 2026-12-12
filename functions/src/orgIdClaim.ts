// Stamps the caller's district (from the verified email domain) on the Auth account as the `orgId` custom claim.
import type * as admin from './firebaseAdmin';
import type { Firestore } from 'firebase-admin/firestore';
import {
  DEACTIVATED_CLAIM,
  OPERATOR_ORG_ID,
  isRevokedMemberStatus,
} from './authz';

export const ORG_ID_CLAIM = 'orgId';

type ClaimAuth = Pick<admin.auth.Auth, 'getUser' | 'setCustomUserClaims'>;

/** The claim value a token already carries, or null. */
export function tokenOrgId(token: Record<string, unknown>): string | null {
  const value = token[ORG_ID_CLAIM];
  return typeof value === 'string' && value ? value : null;
}

/** Sets (or clears, for null) the orgId claim when the account's stored claim differs; true when it wrote. */
export async function syncOrgIdClaim(
  auth: ClaimAuth,
  db: Firestore,
  uid: string,
  token: Record<string, unknown>,
  orgId: string | null
): Promise<boolean> {
  // Student tokens carry their own orgId from studentLoginV1 and never reach this path.
  if (token.studentRole === true) return false;
  if (tokenOrgId(token) === orgId) return false;
  const user = await auth.getUser(uid);
  const claims: Record<string, unknown> = { ...(user.customClaims ?? {}) };
  const stored =
    typeof claims[ORG_ID_CLAIM] === 'string' ? claims[ORG_ID_CLAIM] : null;
  if (stored === orgId) return false;
  // A deactivated account waits: a stale copy written now could undo a reactivation that lands mid-write.
  if (claims[DEACTIVATED_CLAIM] === true) return false;
  if (orgId === null) delete claims[ORG_ID_CLAIM];
  else claims[ORG_ID_CLAIM] = orgId;
  await auth.setCustomUserClaims(uid, claims);
  // A deactivation that landed between the read and the write would be lost; put the claim back (the trigger already ends sessions).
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

/** True when the operator-org member doc for this address is revoked, the same check sign-in already makes. */
export async function hasRevokedOperatorMemberDoc(
  db: Firestore,
  email: string | undefined
): Promise<boolean> {
  return hasRevokedMemberDoc(db, OPERATOR_ORG_ID, email);
}

/** True when this district's member doc for the address is revoked. */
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
