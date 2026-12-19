import * as admin from './firebaseAdmin';
import axios from 'axios';
import {
  ONEROSTER_BASE,
  computeStudentUid,
  getOAuthHeaders,
  isSafeEmailForOneRosterFilter,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
  type ClassLinkUser,
  computeTestStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from './classlinkShared';
import { OPERATOR_ORG_ID } from './authz';
import { isLicensedOrgStatus, readAllowlistEnforced } from './signInLicense';

export const STUDENT_LOGIN_CLASS_IDS_MAX = 20;

export interface OneRosterUserWithRole extends ClassLinkUser {
  role?: string;
  roles?: Array<{ role?: string; roleType?: string }>;
}

const ONEROSTER_STAFF_ROLES = new Set([
  'teacher',
  'administrator',
  'aide',
  'proctor',
  'principal',
  'counselor',
  'districtadministrator',
  'siteadministrator',
  'systemadministrator',
]);

function oneRosterRoleNames(user: OneRosterUserWithRole): string[] {
  const names = typeof user.role === 'string' ? [user.role] : [];
  for (const r of Array.isArray(user.roles) ? user.roles : []) {
    if (typeof r?.role === 'string') names.push(r.role);
  }
  return names.map((n) => n.toLowerCase());
}

export function isOneRosterStudent(user: OneRosterUserWithRole): boolean {
  if (oneRosterRoleNames(user).includes('student')) return true;
  return (
    Array.isArray(user.roles) &&
    user.roles.some(
      (r) => !r?.role && (r?.roleType ?? '').toLowerCase() === 'primary'
    )
  );
}

export function isOneRosterStaff(user: OneRosterUserWithRole): boolean {
  return oneRosterRoleNames(user).some((r) => ONEROSTER_STAFF_ROLES.has(r));
}

export interface StudentLookupSecrets {
  hmacSecret: string;
  classlinkClientId: string;
  classlinkClientSecret: string;
  tenantUrl: string;
}

export type ResolvedStudent =
  | { kind: 'test'; orgId: string; uid: string; mockClassIds: string[] }
  | { kind: 'roster'; orgId: string; uid: string; sourcedId: string };

export type StudentLookupFailure =
  | 'malformed-email'
  | 'rejected-domain'
  | 'unlicensed'
  | 'not-in-roster'
  | 'roster-unavailable';

export class StudentLookupError extends Error {
  constructor(readonly reason: StudentLookupFailure) {
    super(reason);
  }
}

export async function resolveStudentByEmail(
  db: admin.firestore.Firestore,
  verified: { email: string; hd?: string },
  secrets: StudentLookupSecrets,
  logTag: string
): Promise<ResolvedStudent> {
  const { email, hd } = verified;
  const emailDomain = normalizeEmailDomain(email);
  if (!emailDomain) throw new StudentLookupError('malformed-email');
  const hdDomain = hd ? '@' + hd.toLowerCase() : null;
  let orgId = hdDomain ? await resolveOrgIdForDomain(db, hdDomain) : null;
  if (!orgId) orgId = await resolveOrgIdForDomain(db, emailDomain);
  if (!orgId) {
    console.warn(`[${logTag}] students_rejected_domain`);
    throw new StudentLookupError('rejected-domain');
  }
  if (orgId !== OPERATOR_ORG_ID && (await readAllowlistEnforced(db))) {
    const orgSnap = await db.doc(`organizations/${orgId}`).get();
    if (!isLicensedOrgStatus(orgSnap.get('status')))
      throw new StudentLookupError('unlicensed');
  }

  const emailLower = email.toLowerCase();
  const testClassSnap = await db
    .collection(`organizations/${orgId}/testClasses`)
    .where('memberEmails', 'array-contains', emailLower)
    .limit(STUDENT_LOGIN_CLASS_IDS_MAX)
    .get();
  if (!testClassSnap.empty) {
    if (await hasStaffEvidence(db, emailLower, secrets, logTag)) {
      console.warn(`[${logTag}] test_bypass_staff_refused`, { orgId });
      throw new StudentLookupError('not-in-roster');
    }
    console.warn(`[${logTag}] test_bypass_used`, { orgId });
    return {
      kind: 'test',
      orgId,
      uid: computeTestStudentUid(emailLower, secrets.hmacSecret),
      mockClassIds: testClassSnap.docs.map((d) => d.id),
    };
  }

  if (!isSafeEmailForOneRosterFilter(email)) {
    console.warn(`[${logTag}] students_not_in_roster`);
    throw new StudentLookupError('not-in-roster');
  }
  let users: OneRosterUserWithRole[];
  try {
    users = await fetchOneRosterUsersByEmail(email, secrets);
  } catch (err) {
    if (axios.isAxiosError(err)) {
      console.error(
        `[${logTag}] ClassLink request failed:`,
        err.response?.status
      );
    } else {
      console.error(`[${logTag}] ClassLink request failed.`);
    }
    throw new StudentLookupError('roster-unavailable');
  }
  const studentUser = users.find(isOneRosterStudent);
  if (!studentUser) {
    console.warn(`[${logTag}] students_not_in_roster`);
    throw new StudentLookupError('not-in-roster');
  }
  return {
    kind: 'roster',
    orgId,
    uid: computeStudentUid(
      studentUser.sourcedId,
      secrets.hmacSecret,
      DEFAULT_CLASSLINK_ORG_ID
    ),
    sourcedId: studentUser.sourcedId,
  };
}

export async function hasStaffEvidence(
  db: admin.firestore.Firestore,
  emailLower: string,
  secrets: Pick<
    StudentLookupSecrets,
    'classlinkClientId' | 'classlinkClientSecret' | 'tenantUrl'
  >,
  logTag: string
): Promise<boolean> {
  if ((await db.doc(`admins/${emailLower}`).get()).exists) return true;
  if (
    !isSafeEmailForOneRosterFilter(emailLower) ||
    !secrets.classlinkClientId ||
    !secrets.classlinkClientSecret ||
    !secrets.tenantUrl
  )
    return false;
  try {
    const users = await fetchOneRosterUsersByEmail(emailLower, secrets, 8000);
    return users.some(isOneRosterStaff);
  } catch {
    console.warn(`[${logTag}] staff check unavailable for a mock-class member`);
    return false;
  }
}

export async function fetchOneRosterUsersByEmail(
  email: string,
  secrets: Pick<
    StudentLookupSecrets,
    'classlinkClientId' | 'classlinkClientSecret' | 'tenantUrl'
  >,
  timeoutMs = 20000
): Promise<OneRosterUserWithRole[]> {
  const usersBaseUrl = `${secrets.tenantUrl.replace(/\/$/, '')}${ONEROSTER_BASE}/users`;
  const userParams = { filter: `email='${email}'` };
  const userHeaders = getOAuthHeaders(
    usersBaseUrl,
    userParams,
    'GET',
    secrets.classlinkClientId,
    secrets.classlinkClientSecret
  );
  const userResp = await axios.get<{ users: OneRosterUserWithRole[] }>(
    usersBaseUrl,
    { params: userParams, headers: { ...userHeaders }, timeout: timeoutMs }
  );
  return userResp.data.users ?? [];
}
