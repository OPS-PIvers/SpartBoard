// Mirrors any district's member deactivation onto the Auth account (uid-keyed claim plus refresh-token revocation).
import type * as admin from './firebaseAdmin';
import type { Firestore } from 'firebase-admin/firestore';
import {
  DEACTIVATED_CLAIM,
  OPERATOR_ORG_ID,
  isRevokedMemberStatus,
} from './authz';
import { normalizeEmailDomain, resolveOrgIdForDomain } from './classlinkShared';

export type DeactivationClaimChange = 'set' | 'clear';

interface MemberStatusFields {
  status?: unknown;
}

/** True when a member-doc write may change the claim: any create or delete, or a revoked-status flip. */
export function deactivationClaimSyncNeeded(
  orgId: string,
  before: MemberStatusFields | null,
  after: MemberStatusFields | null
): boolean {
  if (!orgId) return false;
  if (before === null || after === null) return true;
  return (
    isRevokedMemberStatus(before.status) !== isRevokedMemberStatus(after.status)
  );
}

/** The claim the live doc calls for; a missing doc leaves the claim (null) so a removed member stays locked out. */
export function deactivationClaimTarget(
  current: MemberStatusFields | null
): DeactivationClaimChange | null {
  if (current === null) return null;
  return isRevokedMemberStatus(current.status) ? 'set' : 'clear';
}

// Unmappable lookups (no such account, malformed email or uid) never succeed on retry.
const SKIPPABLE_LOOKUP_CODES = [
  'auth/user-not-found',
  'auth/invalid-email',
  'auth/invalid-uid',
];
function isUserNotFound(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code;
  return typeof code === 'string' && SKIPPABLE_LOOKUP_CODES.includes(code);
}

/** Sets or clears the claim on the member's linked uid and the account holding the address; 'set' also ends live sessions. Returns the uids changed. */
export async function applyDeactivationClaim(
  auth: Pick<
    admin.auth.Auth,
    'getUser' | 'getUserByEmail' | 'setCustomUserClaims' | 'revokeRefreshTokens'
  >,
  emailLower: string,
  uidHint: unknown,
  change: DeactivationClaimChange,
  isLiveMember: ((emailLower: string) => Promise<boolean>) | undefined,
  holdsRevoked: (user: admin.auth.UserRecord) => Promise<boolean>,
  inDistrict?: (user: admin.auth.UserRecord) => Promise<boolean>
): Promise<string[]> {
  const users: admin.auth.UserRecord[] = [];
  const lookups: Array<() => Promise<admin.auth.UserRecord | null>> = [];
  if (typeof uidHint === 'string' && uidHint) {
    lookups.push(async () => {
      const user = await auth.getUser(uidHint);
      const current = user.email?.toLowerCase() ?? '';
      // A linked account that moved to another live member address is that member now, not this one.
      // Only a verified address counts as a move; anyone can type an unverified one.
      const movedToLive =
        change === 'set' &&
        !!isLiveMember &&
        !!current &&
        user.emailVerified === true &&
        current !== emailLower &&
        (await isLiveMember(current));
      return movedToLive ? null : user;
    });
  }
  if (emailLower) lookups.push(() => auth.getUserByEmail(emailLower));
  for (const lookup of lookups) {
    try {
      const user = await lookup();
      if (user && !users.some((u) => u.uid === user.uid)) users.push(user);
    } catch (err) {
      if (!isUserNotFound(err)) throw err;
    }
  }
  const changed: string[] = [];
  for (const user of users) {
    // Another district may only lock or unlock accounts that are its own, never an Orono or third-district account it invited.
    if (inDistrict && !(await inDistrict(user))) continue;
    const claims: Record<string, unknown> = { ...(user.customClaims ?? {}) };
    const has = claims[DEACTIVATED_CLAIM] === true;
    if (change === 'set') {
      if (!has) {
        claims[DEACTIVATED_CLAIM] = true;
        await auth.setCustomUserClaims(user.uid, claims);
      }
      await auth.revokeRefreshTokens(user.uid);
      changed.push(user.uid);
    } else if (has) {
      // 'clear' never lifts an account that is still another revoked member's.
      if (await holdsRevoked(user)) continue;
      delete claims[DEACTIVATED_CLAIM];
      await auth.setCustomUserClaims(user.uid, claims);
      changed.push(user.uid);
    }
  }
  return changed;
}

/** True when a verified account belongs to this district: its orgId claim, or its email domain is one of the district's verified domains. */
export async function accountInDistrict(
  db: Firestore,
  orgId: string,
  user: Pick<admin.auth.UserRecord, 'email' | 'emailVerified' | 'customClaims'>
): Promise<boolean> {
  if (user.customClaims?.orgId === orgId) return true;
  if (user.emailVerified !== true || !user.email) return false;
  const domain = normalizeEmailDomain(user.email);
  return !!domain && (await resolveOrgIdForDomain(db, domain)) === orgId;
}

/** True when the account is revoked in this district, the operator district or the district its orgId claim names; 'clear' never lifts another district's lock. */
export async function holdsRevokedInDistricts(
  db: Firestore,
  orgId: string,
  user: Pick<admin.auth.UserRecord, 'uid' | 'email' | 'customClaims'>
): Promise<boolean> {
  const claim: unknown = user.customClaims?.orgId;
  const orgs = new Set([orgId, OPERATOR_ORG_ID]);
  if (typeof claim === 'string' && claim) orgs.add(claim);
  for (const org of orgs)
    if (await holdsRevokedMember(db, org, user)) return true;
  return false;
}

/** True when the account's current address is revoked or removed, or its uid has a removal tombstone or a revoked member doc. */
export async function holdsRevokedMember(
  db: Firestore,
  orgId: string,
  user: Pick<admin.auth.UserRecord, 'uid' | 'email'>
): Promise<boolean> {
  const email = user.email?.toLowerCase() ?? '';
  if (email) {
    const [snap, removed] = await Promise.all([
      db.doc(`organizations/${orgId}/members/${email}`).get(),
      db.doc(`organizations/${orgId}/removedMembers/${email}`).get(),
    ]);
    if (removed.exists) return true;
    if (snap.exists && isRevokedMemberStatus(snap.get('status'))) return true;
  }
  const [linked, removedUid] = await Promise.all([
    db
      .collection(`organizations/${orgId}/members`)
      .where('uid', '==', user.uid)
      .get(),
    db
      .collection(`organizations/${orgId}/removedMembers`)
      .where('uid', '==', user.uid)
      .get(),
  ]);
  if (!removedUid.empty) return true;
  return linked.docs.some((d) => isRevokedMemberStatus(d.get('status')));
}
