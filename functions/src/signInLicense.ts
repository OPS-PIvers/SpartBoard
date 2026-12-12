// Licensed-domains sign-in allowlist: once enforced, a verified Google sign-in from a district without an active license is refused.
import type * as admin from './firebaseAdmin';
import type { Firestore } from 'firebase-admin/firestore';
import { DEACTIVATED_CLAIM, OPERATOR_ORG_ID, isLiveAdmin } from './authz';
import { hasRevokedOperatorMemberDoc } from './orgIdClaim';
import { safeErr } from './safeLog';

/** Kill switch; ships off and is turned on only with the move to External Google sign-in. */
export const SIGN_IN_ALLOWLIST_SETTINGS_DOC =
  'admin_settings/sign_in_allowlist';

/** Custom claim on a refused account; rules ownsUser/ownsUserTeacher and storage liveToken() deny it (isOrgMember doesn't yet). */
export const UNLICENSED_CLAIM = 'unlicensed';

/** Org statuses that hold a license (OrgRecord.status). */
const LICENSED_ORG_STATUSES: readonly string[] = ['active', 'trial'];

/** True when an org status holds a license; a missing or unknown status does not. */
export function isLicensedOrgStatus(status: unknown): boolean {
  return typeof status === 'string' && LICENSED_ORG_STATUSES.includes(status);
}

export interface SignInLicenseInput {
  enforced: boolean;
  orgId: string | null;
  orgStatus: unknown;
  isLiveAdmin: boolean;
}

/** True when the caller may sign in. The operator org (Orono) and site admins always pass, and nothing is refused while the switch is off. */
export function isSignInLicensed(input: SignInLicenseInput): boolean {
  if (!input.enforced) return true;
  if (input.orgId === OPERATOR_ORG_ID) return true;
  if (input.isLiveAdmin) return true;
  return input.orgId !== null && isLicensedOrgStatus(input.orgStatus);
}

/** True when the switch doc says enforce; a missing doc or a read failure never enforces. */
export function isAllowlistEnforced(data: unknown): boolean {
  return (
    !!data &&
    typeof data === 'object' &&
    (data as Record<string, unknown>).enabled === true
  );
}

const SWITCH_TTL_MS = 60_000;
let switchCache: { at: number; enforced: boolean } | null = null;

/** Reads the switch with a one-minute cache; fails open so an outage never locks anyone out. */
export async function readAllowlistEnforced(
  db: Pick<Firestore, 'doc'>,
  now = Date.now()
): Promise<boolean> {
  if (switchCache && now - switchCache.at < SWITCH_TTL_MS) {
    return switchCache.enforced;
  }
  try {
    const snap = await db.doc(SIGN_IN_ALLOWLIST_SETTINGS_DOC).get();
    const enforced = isAllowlistEnforced(snap.exists ? snap.data() : null);
    switchCache = { at: now, enforced };
    return enforced;
  } catch (err) {
    console.error(
      '[signInLicense] switch read failed; not enforcing:',
      safeErr(err)
    );
    return false;
  }
}

/** Test hook: forget the cached switch. */
export function resetAllowlistCacheForTest(): void {
  switchCache = null;
}

/** True when an ID token carries the unlicensed claim. */
export function hasUnlicensedClaim(token: unknown): boolean {
  return (
    !!token &&
    typeof token === 'object' &&
    (token as Record<string, unknown>)[UNLICENSED_CLAIM] === true
  );
}

type ClaimAuth = Pick<admin.auth.Auth, 'getUser' | 'setCustomUserClaims'>;

/** Sets or clears the unlicensed claim, keeping every other claim; true when the account changed. The new token shows it at the next refresh. */
export async function applyUnlicensedClaim(
  auth: ClaimAuth,
  db: Pick<Firestore, 'doc'>,
  uid: string,
  change: 'set' | 'clear'
): Promise<boolean> {
  const user = await auth.getUser(uid);
  const claims: Record<string, unknown> = { ...(user.customClaims ?? {}) };
  // A deactivated account waits: a stale copy written now could undo a reactivation that lands mid-write.
  if (claims[DEACTIVATED_CLAIM] === true) return false;
  const has = claims[UNLICENSED_CLAIM] === true;
  if (change === 'set' ? has : !has) return false;
  if (change === 'set') claims[UNLICENSED_CLAIM] = true;
  else delete claims[UNLICENSED_CLAIM];
  await auth.setCustomUserClaims(uid, claims);
  // A deactivation that landed between the read and the write would be lost; put it back.
  if (await hasRevokedOperatorMemberDoc(db as Firestore, user.email)) {
    const fresh = await auth.getUser(uid);
    await auth.setCustomUserClaims(uid, {
      ...(fresh.customClaims ?? {}),
      [DEACTIVATED_CLAIM]: true,
    });
  }
  return true;
}

/** An Orono member on an outside address (an invited sub or a personal account) keeps signing in. */
async function isLiveOperatorMember(
  db: Pick<Firestore, 'doc'>,
  email: string
): Promise<boolean> {
  const snap = await db
    .doc(`organizations/${OPERATOR_ORG_ID}/members/${email}`)
    .get();
  return (
    snap.exists &&
    ['active', 'invited'].includes(String(snap.get('status') ?? 'active')) &&
    snap.get('roleId') !== 'student'
  );
}

export interface SignInLicenseResult {
  /** The caller's district has no license: the resolver answers with no org. */
  refused: boolean;
  /** A stale unlicensed claim was lifted, so the client refreshes its ID token. */
  claimCleared: boolean;
}

/** Applies the allowlist after org resolution; Orono callers without the claim cost no reads. */
export async function enforceSignInLicense(
  db: Firestore,
  auth: ClaimAuth,
  uid: string,
  token: { email?: string; email_verified?: boolean; [claim: string]: unknown },
  orgId: string | null
): Promise<SignInLicenseResult> {
  const ok: SignInLicenseResult = { refused: false, claimCleared: false };
  const email = token.email?.trim().toLowerCase() ?? '';
  // Students and anonymous sessions have no verified email and are never refused here.
  if (!email || token.email_verified !== true) return ok;
  if (token.studentRole === true || token.pinLogin === true) return ok;
  const claimed = hasUnlicensedClaim(token);
  if (orgId === OPERATOR_ORG_ID && !claimed) return ok;

  const enforced =
    orgId === OPERATOR_ORG_ID ? false : await readAllowlistEnforced(db);
  const orgStatus: unknown =
    enforced && orgId
      ? (await db.doc(`organizations/${orgId}`).get()).get('status')
      : undefined;
  const licensedByOrg = isSignInLicensed({
    enforced,
    orgId,
    orgStatus,
    isLiveAdmin: false,
  });
  const licensed =
    licensedByOrg ||
    (await isLiveAdmin(db, email, token)) ||
    (await isLiveOperatorMember(db, email));

  if (!licensed) {
    await applyUnlicensedClaim(auth, db, uid, 'set');
    return { refused: true, claimCleared: false };
  }
  if (claimed) {
    return {
      refused: false,
      claimCleared: await applyUnlicensedClaim(auth, db, uid, 'clear'),
    };
  }
  return ok;
}
