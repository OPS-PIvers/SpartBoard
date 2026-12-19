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

export function deactivationClaimTarget(
  current: MemberStatusFields | null
): DeactivationClaimChange | null {
  if (current === null) return null;
  return isRevokedMemberStatus(current.status) ? 'set' : 'clear';
}

const SKIPPABLE_LOOKUP_CODES = [
  'auth/user-not-found',
  'auth/invalid-email',
  'auth/invalid-uid',
];
function isUserNotFound(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code;
  return typeof code === 'string' && SKIPPABLE_LOOKUP_CODES.includes(code);
}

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
      if (await holdsRevoked(user)) continue;
      delete claims[DEACTIVATED_CLAIM];
      await auth.setCustomUserClaims(user.uid, claims);
      changed.push(user.uid);
    }
  }
  return changed;
}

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
