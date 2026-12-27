import type * as admin from './firebaseAdmin';
import type { Firestore } from 'firebase-admin/firestore';
import { DEACTIVATED_CLAIM, OPERATOR_ORG_ID, isLiveAdmin } from './authz';
import { hasRevokedOperatorMemberDoc } from './orgIdClaim';
import { safeErr } from './safeLog';
import type { DeactivationClaimChange } from './memberDeactivationClaim';

export const SIGN_IN_ALLOWLIST_SETTINGS_DOC =
  'admin_settings/sign_in_allowlist';

export const UNLICENSED_CLAIM = 'unlicensed';

const LICENSED_ORG_STATUSES: readonly string[] = ['active', 'trial'];

export function isLicensedOrgStatus(status: unknown): boolean {
  return typeof status === 'string' && LICENSED_ORG_STATUSES.includes(status);
}

export interface SignInLicenseInput {
  enforced: boolean;
  orgId: string | null;
  orgStatus: unknown;
  isLiveAdmin: boolean;
}

export function isSignInLicensed(input: SignInLicenseInput): boolean {
  if (!input.enforced) return true;
  if (input.orgId === OPERATOR_ORG_ID) return true;
  if (input.isLiveAdmin) return true;
  return input.orgId !== null && isLicensedOrgStatus(input.orgStatus);
}

export function isAllowlistEnforced(data: unknown): boolean {
  return (
    !!data &&
    typeof data === 'object' &&
    (data as Record<string, unknown>).enabled === true
  );
}

const SWITCH_TTL_MS = 60_000;
let switchCache: { at: number; enforced: boolean } | null = null;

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

export function resetAllowlistCacheForTest(): void {
  switchCache = null;
}

export function hasUnlicensedClaim(token: unknown): boolean {
  return (
    !!token &&
    typeof token === 'object' &&
    (token as Record<string, unknown>)[UNLICENSED_CLAIM] === true
  );
}

type ClaimAuth = Pick<admin.auth.Auth, 'getUser' | 'setCustomUserClaims'>;

export async function applyUnlicensedClaim(
  auth: ClaimAuth,
  db: Pick<Firestore, 'doc'>,
  uid: string,
  change: DeactivationClaimChange
): Promise<boolean> {
  const user = await auth.getUser(uid);
  const claims: Record<string, unknown> = { ...(user.customClaims ?? {}) };
  if (claims[DEACTIVATED_CLAIM] === true) return false;
  const has = claims[UNLICENSED_CLAIM] === true;
  if (change === 'set' ? has : !has) return false;
  if (change === 'set') claims[UNLICENSED_CLAIM] = true;
  else delete claims[UNLICENSED_CLAIM];
  await auth.setCustomUserClaims(uid, claims);
  if (await hasRevokedOperatorMemberDoc(db as Firestore, user.email)) {
    const fresh = await auth.getUser(uid);
    await auth.setCustomUserClaims(uid, {
      ...(fresh.customClaims ?? {}),
      [DEACTIVATED_CLAIM]: true,
    });
  }
  return true;
}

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
  refused: boolean;
  claimCleared: boolean;
}

export async function enforceSignInLicense(
  db: Firestore,
  auth: ClaimAuth,
  uid: string,
  token: { email?: string; email_verified?: boolean; [claim: string]: unknown },
  orgId: string | null
): Promise<SignInLicenseResult> {
  const ok: SignInLicenseResult = { refused: false, claimCleared: false };
  const email = token.email?.trim().toLowerCase() ?? '';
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
