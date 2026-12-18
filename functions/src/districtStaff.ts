import * as admin from './firebaseAdmin';
import { isRevokedMemberStatus } from './authz';
import {
  isSafeEmailForOneRosterFilter,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
} from './classlinkShared';
import {
  fetchOneRosterUsersByEmail,
  isOneRosterStaff,
  isOneRosterStudent,
  type StudentLookupSecrets,
} from './studentEmailIdentity';

type Firestore = admin.firestore.Firestore;

export function isStaffMemberData(
  data: admin.firestore.DocumentData | undefined
): boolean {
  return (
    !!data &&
    !isRevokedMemberStatus(data.status) &&
    (data.roleId ?? '') !== 'student'
  );
}

export async function isDistrictStaffEmail(
  db: Firestore,
  email: string
): Promise<boolean> {
  const emailLower = email.trim().toLowerCase();
  const domain = normalizeEmailDomain(emailLower);
  if (!domain) return false;
  const orgId = await resolveOrgIdForDomain(db, domain);
  if (!orgId) return false;
  const member = await db
    .doc(`organizations/${orgId}/members/${emailLower}`)
    .get();
  return isStaffMemberData(member.data());
}

export async function isDistrictStaffToken(
  db: Firestore,
  token: {
    email?: string;
    email_verified?: boolean;
    studentRole?: unknown;
    pinLogin?: unknown;
  }
): Promise<boolean> {
  if (
    token.email_verified !== true ||
    typeof token.email !== 'string' ||
    !token.email ||
    token.studentRole === true ||
    token.pinLogin === true
  ) {
    return false;
  }
  return isDistrictStaffEmail(db, token.email);
}

export async function isKnownStudentEmail(
  db: Firestore,
  orgId: string,
  email: string,
  secrets: Pick<
    StudentLookupSecrets,
    'classlinkClientId' | 'classlinkClientSecret' | 'tenantUrl'
  >,
  opts: { rosterOptional?: boolean } = {}
): Promise<boolean> {
  const emailLower = email.trim().toLowerCase();
  const mock = await db
    .collection(`organizations/${orgId}/testClasses`)
    .where('memberEmails', 'array-contains', emailLower)
    .limit(1)
    .get();
  if (!isSafeEmailForOneRosterFilter(emailLower)) return !mock.empty;
  try {
    if (
      !secrets.classlinkClientId ||
      !secrets.classlinkClientSecret ||
      !secrets.tenantUrl
    ) {
      throw new Error('ClassLink is not configured.');
    }
    const users = await fetchOneRosterUsersByEmail(emailLower, secrets, 8000);
    if (users.some(isOneRosterStaff)) return false;
    return !mock.empty || users.some(isOneRosterStudent);
  } catch (err) {
    if (!mock.empty || opts.rosterOptional) return !mock.empty;
    throw err;
  }
}
