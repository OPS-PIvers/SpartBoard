/**
 * resolveOrgForUser — dynamic email-domain → orgId resolution for the client.
 *
 * The client (AuthContext) needs to know which organization a signed-in user
 * belongs to so it can read the correct `/organizations/{orgId}/members/{email}`
 * doc, subscribe to that org's buildings, and derive the user's tier. The
 * domain→org mapping lives in `/organizations/{orgId}/domains` which is
 * readable only by org members (firestore.rules), so a brand-new external user
 * — who is not yet a member of anything — cannot resolve it client-side.
 *
 * This callable closes that gap. It runs the same verified-domain lookup that
 * `studentLoginV1` already uses ({@link resolveOrgIdForDomain}) against the
 * caller's OWN verified token, and returns just the resolved orgId (or null).
 * It exposes no other org's data and takes no client-supplied domain — the
 * domain is read from the verified Firebase Auth token only, so a caller can
 * never probe for an org they don't belong to.
 *
 * Returns `{ orgId: null }` (not an error) when the domain isn't registered to
 * any org, so the client can cleanly fall back to the free/no-org tier instead
 * of treating "unregistered domain" as a failure.
 *
 * AUTO-ENROLLMENT: resolving an org for a verified-email caller who has no
 * member doc also CREATES `/organizations/{orgId}/members/{emailLower}` as an
 * active teacher. Historically member docs only came from the 2026-04-19
 * backfill (a since-removed script) or invite acceptance, so a
 * registered-domain teacher signing in for the first time silently landed in
 * the free tier with ClassLink and every org surface hidden. Students share
 * the staff domain, so enrollment needs a positive staff signal: ClassLink
 * lists the address with a staff role, or it is on the SpartBoard admin list
 * (/admins). A domain's `staff` role is the admin panel's default, so it is
 * not a signal. Numeric-local (student-ID) emails, student-only domains and
 * any address ClassLink or a mock class lists as a student are skipped,
 * existing docs keep their role and buildings (admin roles and 'inactive'
 * lockouts survive; an 'invited' staff doc only flips to active; a self-enrolled
 * teacher doc ClassLink now lists as a student is demoted to 'student'), the email
 * claim must be verified, and an org can opt out via
 * `autoEnrollDomainUsers: false` on its org doc. Anyone else joins by invite.
 * Enrollment failures are logged but never fail resolution.
 */
import {
  onCall,
  HttpsError,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import {
  isSafeEmailForOneRosterFilter,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
} from './classlinkShared';
import {
  fetchOneRosterUsersByEmail,
  isOneRosterStaff,
  isOneRosterStudent,
} from './studentEmailIdentity';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
} from './secrets';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  DEACTIVATED_CLAIM,
  OPERATOR_ORG_ID,
  hasDeactivatedClaim,
  isLiveAdmin,
  isRevokedMemberStatus,
} from './authz';
import {
  applyDeactivationClaim,
  holdsRevokedMember,
} from './memberDeactivationClaim';
import { safeErr } from './safeLog';
import { syncOrgIdClaim, tokenOrgId } from './orgIdClaim';
import {
  enforceSignInLicense,
  isLicensedOrgStatus,
  readAllowlistEnforced,
} from './signInLicense';

if (!admin.apps.length) {
  admin.initializeApp();
}

export interface ResolveOrgForUserResponse {
  /** Resolved organization id, or null when the domain isn't registered. */
  orgId: string | null;
  /** Set when enrollment failed, so the client skips its session cache and retries next load. */
  enrollFailed?: true;
  /** Set when ClassLink or a mock class lists a caller with no member doc as a student. */
  rosterStudent?: true;
  /** Set when a stale deactivation claim was lifted, so the client refreshes its ID token. */
  claimCleared?: true;
  /** Set when the caller's district has no license (signInLicense.ts); orgId is then null. */
  unlicensed?: true;
  /** Set when the token's orgId claim is behind a non-Orono result, so the client refreshes its ID token before the rules read it. */
  orgIdClaimSet?: true;
}

/** True when the caller's token carried a deactivation claim that the account no longer has. */
async function claimWasCleared(uid: string, token: unknown): Promise<boolean> {
  if (!hasDeactivatedClaim(token)) return false;
  try {
    const user = await admin.auth().getUser(uid);
    return user.customClaims?.[DEACTIVATED_CLAIM] !== true;
  } catch {
    return false;
  }
}

/**
 * Builds the ordered list of domains (`@example.com`, lowercased) to try, in
 * precedence order: the Workspace-issued `hd` claim first, then the email
 * suffix. This mirrors `studentLoginV1`, which resolves the `hd` domain and
 * FALLS BACK to the email domain when `hd` isn't registered (the `hd` claim is
 * not guaranteed on every Workspace configuration, and a user's primary email
 * domain can differ from `hd`). Duplicates are dropped so a typical user
 * (where `hd` == email domain) costs a single lookup. Pure so the precedence
 * is unit-testable without the Admin SDK.
 */
export function resolveDomainCandidates(
  hd: string | undefined,
  email: string | undefined
): string[] {
  const candidates: string[] = [];
  const hdDomain =
    typeof hd === 'string' && hd.trim().length > 0
      ? '@' + hd.trim().toLowerCase()
      : null;
  if (hdDomain) candidates.push(hdDomain);
  const emailDomain =
    typeof email === 'string' && email.length > 0
      ? normalizeEmailDomain(email)
      : null;
  if (emailDomain && !candidates.includes(emailDomain)) {
    candidates.push(emailDomain);
  }
  return candidates;
}

/**
 * True when an email is eligible for auto-enrollment as a teacher: non-empty
 * local part that is not all digits (numeric locals are student accounts,
 * the first of several student rails). Pure so it's unit-testable.
 */
export function isAutoEnrollableEmail(email: string): boolean {
  const local = email.split('@')[0] ?? '';
  return local.length > 0 && !/^\d+$/.test(local);
}

export type RosterRole = 'staff' | 'student' | 'unknown';

const AUTO_ENROLL_SOURCE = 'auto-enroll:resolveOrgForUser';

/** ClassLink's answer for an address, staff winning over a mock-class entry; throws when ClassLink can't answer unless rosterOptional. */
export async function lookupRosterRole(
  db: admin.firestore.Firestore,
  orgId: string,
  emailLower: string,
  opts: { rosterOptional: boolean; classLinkOnly?: boolean }
): Promise<RosterRole> {
  const mock = opts.classLinkOnly
    ? null
    : await db
        .collection(`organizations/${orgId}/testClasses`)
        .where('memberEmails', 'array-contains', emailLower)
        .limit(1)
        .get();
  const fallback: RosterRole = !mock || mock.empty ? 'unknown' : 'student';
  // ClassLink can't be asked about an address with a quote.
  if (!isSafeEmailForOneRosterFilter(emailLower)) return fallback;
  try {
    const secrets = {
      classlinkClientId: CLASSLINK_CLIENT_ID.value(),
      classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
      tenantUrl: CLASSLINK_TENANT_URL.value(),
    };
    if (
      !secrets.classlinkClientId ||
      !secrets.classlinkClientSecret ||
      !secrets.tenantUrl
    ) {
      throw new Error('ClassLink is not configured.');
    }
    // Under this callable's 15 s limit.
    const users = await fetchOneRosterUsersByEmail(emailLower, secrets, 8000);
    if (users.some(isOneRosterStaff)) return 'staff';
    if (users.some(isOneRosterStudent)) return 'student';
    return fallback;
  } catch (err) {
    // The dev project has placeholder ClassLink secrets and only mock-class students.
    if ((mock && !mock.empty) || opts.rosterOptional) return fallback;
    throw err;
  }
}

/** True when any verified doc for the matched domain registers it for students. */
async function isStudentDomain(
  db: admin.firestore.Firestore,
  orgId: string,
  domainWithAt: string
): Promise<boolean> {
  const snap = await db
    .collection(`organizations/${orgId}/domains`)
    .where('domain', '==', domainWithAt)
    .where('status', '==', 'verified')
    .get();
  return snap.docs.some((d) => d.get('role') === 'student');
}

/**
 * Upserts nothing — strictly CREATES the caller's member doc when absent.
 * Existing docs keep role and buildings (only 'invited' flips to active) so this can never
 * demote an admin or resurrect a deactivated member. Uses `create()` so a
 * concurrent duplicate loses cleanly (ALREADY_EXISTS is swallowed).
 */
async function autoEnrollMember(
  db: admin.firestore.Firestore,
  orgId: string,
  domainWithAt: string,
  uid: string,
  token: {
    email?: string;
    email_verified?: boolean;
    name?: string;
    [claim: string]: unknown;
  }
): Promise<'student' | undefined> {
  const email = token.email?.trim().toLowerCase() ?? '';
  if (!email || token.email_verified !== true) return;
  if (!isAutoEnrollableEmail(email)) return;

  const memberRef = db.doc(`organizations/${orgId}/members/${email}`);
  const memberSnap = await memberRef.get();
  if (memberSnap.exists) {
    // A deactivation from before the claim existed (or missed by the trigger) is stamped on the account now.
    if (
      orgId === OPERATOR_ORG_ID &&
      isRevokedMemberStatus(memberSnap.get('status')) &&
      !hasDeactivatedClaim(token)
    ) {
      await applyDeactivationClaim(
        admin.auth(),
        email,
        uid,
        'set',
        undefined,
        (user) => holdsRevokedMember(db, orgId, user)
      );
      return;
    }
    // A claim left by a failed clear is lifted once the member is live again, unless the account still holds a revoked doc.
    if (
      orgId === OPERATOR_ORG_ID &&
      !isRevokedMemberStatus(memberSnap.get('status')) &&
      hasDeactivatedClaim(token)
    ) {
      await applyDeactivationClaim(
        admin.auth(),
        email,
        uid,
        'clear',
        undefined,
        (user) => holdsRevokedMember(db, orgId, user)
      );
      // The token still carries the claim, so nothing is activated until the next sign-in.
      return;
    }
    if (
      await demoteRosterStudent(db, orgId, email, memberRef, memberSnap, token)
    ) {
      return 'student';
    }
    await activateInvitedMember(db, orgId, email, memberRef, memberSnap, uid);
    return;
  }

  // Per-org opt-out: only read the org doc on the rare doc-missing path.
  const orgSnap = await db.doc(`organizations/${orgId}`).get();
  if (orgSnap.get('autoEnrollDomainUsers') === false) return;
  // An unlicensed district never gets new member docs once the allowlist is on.
  if (
    orgId !== OPERATOR_ORG_ID &&
    !isLicensedOrgStatus(orgSnap.get('status')) &&
    (await readAllowlistEnforced(db))
  )
    return;
  if (await isStudentDomain(db, orgId, domainWithAt)) return;
  // A student must never get a member doc; a ClassLink failure throws, so the next load retries.
  const rosterRole = await lookupRosterRole(db, orgId, email, {
    rosterOptional: process.env.GCLOUD_PROJECT === 'spartboard-dev',
  });
  if (rosterRole === 'student') {
    // An admin in a mock class (or during a ClassLink outage) keeps the teacher app.
    return (await isLiveAdmin(db, email, token)) ? undefined : 'student';
  }
  // Students share the staff domain, so an address nobody vouches for as staff joins by invite instead.
  if (rosterRole !== 'staff' && !(await isLiveAdmin(db, email, token))) {
    return;
  }

  // An admin's "Remove from org" tombstone keeps staff out until re-added by hand.
  if (
    (await db.doc(`organizations/${orgId}/removedMembers/${email}`).get())
      .exists
  )
    return;

  // A deactivated account never gets a fresh member doc; an admin re-adds it by hand.
  if (hasDeactivatedClaim(token)) return;

  try {
    await memberRef.create({
      email,
      orgId,
      roleId: 'teacher',
      buildingIds: [],
      status: 'active',
      name: typeof token.name === 'string' ? token.name : '',
      uid,
      addedBySource: AUTO_ENROLL_SOURCE,
    });
  } catch (err) {
    // gRPC 6 = ALREADY_EXISTS: a concurrent call won the create race.
    if ((err as { code?: number }).code !== 6) throw err;
  }
}

/** Re-checks a self-enrolled teacher doc against ClassLink until it confirms staff; a ClassLink student is demoted to roleId 'student'. */
async function demoteRosterStudent(
  db: admin.firestore.Firestore,
  orgId: string,
  email: string,
  memberRef: admin.firestore.DocumentReference,
  memberSnap: admin.firestore.DocumentSnapshot,
  token: { email?: string; [claim: string]: unknown }
): Promise<boolean> {
  if (
    memberSnap.get('addedBySource') !== AUTO_ENROLL_SOURCE ||
    memberSnap.get('roleId') !== 'teacher' ||
    memberSnap.get('rosterRole') === 'staff'
  ) {
    return false;
  }
  // Only ClassLink's own answer counts here, so a teacher in a mock class or a ClassLink outage keeps the doc.
  const role = await lookupRosterRole(db, orgId, email, {
    rosterOptional: true,
    classLinkOnly: true,
  });
  if (role === 'unknown') return false;
  if (role === 'student' && (await isLiveAdmin(db, email, token))) {
    return false;
  }
  const patch =
    role === 'student'
      ? { roleId: 'student', demotedBy: 'resolveOrgForUser' }
      : { rosterRole: 'staff' };
  try {
    await memberRef.update(patch, { lastUpdateTime: memberSnap.updateTime });
  } catch (err) {
    // gRPC 9 = FAILED_PRECONDITION: an admin edited the doc mid-call; the next sign-in retries.
    if ((err as { code?: number }).code !== 9) throw err;
    return false;
  }
  return role === 'student';
}

/** Signing in with the invited address claims the invite: only status, uid and lastActive change, and only on an unchanged 'invited' doc. */
async function activateInvitedMember(
  db: admin.firestore.Firestore,
  orgId: string,
  email: string,
  memberRef: admin.firestore.DocumentReference,
  memberSnap: admin.firestore.DocumentSnapshot,
  uid: string
): Promise<void> {
  if (memberSnap.get('status') !== 'invited') return;
  if (memberSnap.get('roleId') === 'student') return;
  const tokens = await db
    .collection(`organizations/${orgId}/invitations`)
    .where('email', '==', email)
    .get();
  const now = new Date();
  const live = tokens.docs.filter(
    (t) =>
      !t.get('claimedAt') &&
      new Date(String(t.get('expiresAt'))).getTime() >= now.getTime()
  );
  const nowIso = now.toISOString();
  const batch = db.batch();
  batch.update(
    memberRef,
    { status: 'active', uid, lastActive: nowIso },
    { lastUpdateTime: memberSnap.updateTime }
  );
  // Claim the open links so a later deactivation can't be undone with one.
  for (const t of live) {
    batch.update(t.ref, { claimedAt: nowIso, claimedByUid: uid });
  }
  try {
    await batch.commit();
  } catch (err) {
    // gRPC 9 = FAILED_PRECONDITION: an admin edited the doc mid-call; the next sign-in retries.
    if ((err as { code?: number }).code !== 9) throw err;
  }
}

export const resolveOrgForUser = onCall(
  {
    // 256MiB: the nodejs24 + firebase-admin cold-start footprint is ~135-144MiB,
    // which OOMs a 128MiB instance during the startup readiness check (the
    // instance never starts → every call returns `internal`). 256MiB is the
    // codebase standard and leaves comfortable headroom.
    memory: '256MiB',
    timeoutSeconds: 15,
    secrets: [
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
  },
  async (request): Promise<ResolveOrgForUserResponse> => {
    const viewAs = await assertViewAsAllowed(request, {
      read: true,
      allowDeactivated: true,
    });
    let result = await resolveForCaller(request, viewAs);
    // View as never changes the target's account; a claim failure never fails resolution.
    if (!viewAs && request.auth) {
      try {
        const license = await enforceSignInLicense(
          admin.firestore(),
          admin.auth(),
          request.auth.uid,
          request.auth.token,
          result.orgId
        );
        if (license.refused)
          result = {
            orgId: null,
            unlicensed: true,
            ...(result.claimCleared ? { claimCleared: true as const } : {}),
          };
        else if (license.claimCleared)
          result = { ...result, claimCleared: true };
      } catch (err) {
        console.error(
          '[resolveOrgForUser] sign-in license check failed:',
          safeErr(err)
        );
      }
      try {
        await syncOrgIdClaim(
          admin.auth(),
          admin.firestore(),
          request.auth.uid,
          request.auth.token,
          result.orgId
        );
        // A token behind the account's claim refreshes (a new claim, a failed refresh, another device); Orono's never needs it.
        if (
          result.orgId !== OPERATOR_ORG_ID &&
          tokenOrgId(request.auth.token) !== result.orgId
        )
          result = { ...result, orgIdClaimSet: true };
      } catch (err) {
        console.error(
          '[resolveOrgForUser] orgId claim sync failed:',
          safeErr(err)
        );
      }
    }
    return result;
  }
);

async function resolveForCaller(
  request: CallableRequest,
  viewAs: unknown
): Promise<ResolveOrgForUserResponse> {
  if (!request.auth) {
    throw new HttpsError(
      'unauthenticated',
      'The function must be called while authenticated.'
    );
  }

  // Read the domain from the verified token ONLY — never from request.data —
  // so the resolution is always scoped to the caller's own identity.
  const token = request.auth.token as {
    email?: string;
    hd?: string;
    email_verified?: boolean;
    name?: string;
  };
  const candidates = resolveDomainCandidates(token.hd, token.email);
  if (candidates.length === 0) {
    // No usable domain (e.g. anonymous/SSO-student token with no email
    // claim). No org to resolve — free tier.
    return { orgId: null };
  }
  // Unverified claims can't prove domain ownership (email/password sign-in allows a self-reported address) — same rail as studentLoginV1/isExternalCaller.
  if (token.email_verified !== true) {
    return { orgId: null };
  }

  const db = admin.firestore();
  // Try `hd` first, then the email domain — first registered match wins.
  // At most two sequential lookups (usually one after dedup).
  for (const domain of candidates) {
    const orgId = await resolveOrgIdForDomain(db, domain);
    if (orgId) {
      // First-sign-in provisioning; a failure here must not fail resolution
      // (the client would fall back to the operator org and lose the
      // resolved orgId entirely). The next app load retries.
      try {
        // View as never provisions the target (ADMIN_VIEW_AS.md D6).
        if (!viewAs) {
          const enrolled = await autoEnrollMember(
            db,
            orgId,
            domain,
            request.auth.uid,
            token
          );
          const cleared = await claimWasCleared(request.auth.uid, token);
          const extra = cleared ? { claimCleared: true as const } : {};
          if (enrolled === 'student') {
            return { orgId, rosterStudent: true, ...extra };
          }
          return { orgId, ...extra };
        }
      } catch (err) {
        console.error(
          `[resolveOrgForUser] auto-enroll failed for org ${orgId}:`,
          safeErr(err)
        );
        const cleared = await claimWasCleared(request.auth.uid, token);
        return {
          orgId,
          enrollFailed: true,
          ...(cleared ? { claimCleared: true as const } : {}),
        };
      }
      return { orgId };
    }
  }
  return { orgId: null };
}
