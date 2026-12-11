// Stamps the caller's district (from the verified email domain) on the Auth account as the `orgId` custom claim.
import type * as admin from './firebaseAdmin';
import type { Firestore } from 'firebase-admin/firestore';
import {
  DEACTIVATED_CLAIM,
  OPERATOR_ORG_ID,
  isRevokedMemberStatus,
} from './authz';
import {
  applyDeactivationClaim,
  holdsRevokedMember,
} from './memberDeactivationClaim';

export const ORG_ID_CLAIM = 'orgId';

type ClaimAuth = Pick<
  admin.auth.Auth,
  'getUser' | 'getUserByEmail' | 'setCustomUserClaims' | 'revokeRefreshTokens'
>;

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
  if (orgId === null) delete claims[ORG_ID_CLAIM];
  else claims[ORG_ID_CLAIM] = orgId;
  await auth.setCustomUserClaims(uid, claims);
  // A deactivation that landed between the read and the write would be lost; put it back.
  if (
    claims[DEACTIVATED_CLAIM] !== true &&
    (await hasRevokedOperatorMemberDoc(db, user))
  ) {
    await applyDeactivationClaim(
      auth,
      user.email?.toLowerCase() ?? '',
      uid,
      'set',
      undefined,
      (u) => holdsRevokedMember(db, OPERATOR_ORG_ID, u)
    );
  }
  return true;
}

/** True when an operator-org member doc for this address or uid is revoked, the state the deactivation trigger stamps. */
async function hasRevokedOperatorMemberDoc(
  db: Firestore,
  user: Pick<admin.auth.UserRecord, 'uid' | 'email'>
): Promise<boolean> {
  const members = db.collection(`organizations/${OPERATOR_ORG_ID}/members`);
  const email = user.email?.toLowerCase() ?? '';
  const [byEmail, byUid] = await Promise.all([
    email ? members.doc(email).get() : Promise.resolve(null),
    members.where('uid', '==', user.uid).get(),
  ]);
  if (byEmail?.exists && isRevokedMemberStatus(byEmail.get('status'))) {
    return true;
  }
  return byUid.docs.some((d) => isRevokedMemberStatus(d.get('status')));
}
