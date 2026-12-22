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
import { googleProfileName } from './staffName';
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
  orgId: string | null;
  enrollFailed?: true;
  rosterStudent?: true;
  claimCleared?: true;
  unlicensed?: true;
  orgIdClaimSet?: true;
}

async function claimWasCleared(uid: string, token: unknown): Promise<boolean> {
  if (!hasDeactivatedClaim(token)) return false;
  try {
    const user = await admin.auth().getUser(uid);
    return user.customClaims?.[DEACTIVATED_CLAIM] !== true;
  } catch {
    return false;
  }
}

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

export function isAutoEnrollableEmail(email: string): boolean {
  const local = email.split('@')[0] ?? '';
  return local.length > 0 && !/^\d+$/.test(local);
}

export type RosterRole = 'staff' | 'student' | 'unknown';

const AUTO_ENROLL_SOURCE = 'auto-enroll:resolveOrgForUser';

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
    const users = await fetchOneRosterUsersByEmail(emailLower, secrets, 8000);
    if (users.some(isOneRosterStaff)) return 'staff';
    if (users.some(isOneRosterStudent)) return 'student';
    return fallback;
  } catch (err) {
    if ((mock && !mock.empty) || opts.rosterOptional) return fallback;
    throw err;
  }
}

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

  const orgSnap = await db.doc(`organizations/${orgId}`).get();
  if (orgSnap.get('autoEnrollDomainUsers') === false) return;
  if (
    orgId !== OPERATOR_ORG_ID &&
    !isLicensedOrgStatus(orgSnap.get('status')) &&
    (await readAllowlistEnforced(db))
  )
    return;
  if (await isStudentDomain(db, orgId, domainWithAt)) return;
  const rosterRole = await lookupRosterRole(db, orgId, email, {
    rosterOptional: process.env.GCLOUD_PROJECT === 'spartboard-dev',
  });
  if (rosterRole === 'student') {
    return (await isLiveAdmin(db, email, token)) ? undefined : 'student';
  }
  if (rosterRole !== 'staff' && !(await isLiveAdmin(db, email, token))) {
    return;
  }

  if (
    (await db.doc(`organizations/${orgId}/removedMembers/${email}`).get())
      .exists
  )
    return;

  if (hasDeactivatedClaim(token)) return;

  try {
    await memberRef.create({
      email,
      orgId,
      roleId: 'teacher',
      buildingIds: [],
      status: 'active',
      name: googleProfileName(
        await Promise.resolve()
          .then(() => admin.auth().getUser(uid))
          .catch(() => null)
      ),
      uid,
      addedBySource: AUTO_ENROLL_SOURCE,
    });
  } catch (err) {
    if ((err as { code?: number }).code !== 6) throw err;
  }
}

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
    if ((err as { code?: number }).code !== 9) throw err;
    return false;
  }
  return role === 'student';
}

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
  for (const t of live) {
    batch.update(t.ref, { claimedAt: nowIso, claimedByUid: uid });
  }
  try {
    await batch.commit();
  } catch (err) {
    if ((err as { code?: number }).code !== 9) throw err;
  }
}

export const resolveOrgForUser = onCall(
  {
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

  const token = request.auth.token as {
    email?: string;
    hd?: string;
    email_verified?: boolean;
    name?: string;
  };
  const candidates = resolveDomainCandidates(token.hd, token.email);
  if (candidates.length === 0) {
    return { orgId: null };
  }
  if (token.email_verified !== true) {
    return { orgId: null };
  }

  const db = admin.firestore();
  for (const domain of candidates) {
    const orgId = await resolveOrgIdForDomain(db, domain);
    if (orgId) {
      try {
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
