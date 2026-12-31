import { OPERATOR_ORG_ID } from './shared/organization';
import type * as admin from './firebaseAdmin';

export function isSuperAdminRoleId(roleId: unknown, orgId?: unknown): boolean {
  if (typeof roleId !== 'string') return true;
  if (typeof orgId === 'string' && orgId !== OPERATOR_ORG_ID) return false;
  return roleId === 'super_admin' || roleId === 'domain_admin';
}

export async function isSiteWideAdmin(
  db: admin.firestore.Firestore,
  emailLower: string,
  roleId: unknown,
  orgId: unknown
): Promise<boolean> {
  const snap = await db
    .doc(`organizations/${OPERATOR_ORG_ID}/members/${emailLower}`)
    .get();
  const data = snap.exists
    ? (snap.data() as { roleId?: unknown; status?: unknown } | undefined)
    : undefined;
  if (data && isRevokedMemberStatus(data.status)) return false;
  if (isSuperAdminRoleId(roleId, orgId)) return true;
  if (typeof orgId !== 'string' || orgId === OPERATOR_ORG_ID) return false;
  return (
    (data?.roleId === 'super_admin' || data?.roleId === 'domain_admin') &&
    data.status === 'active'
  );
}

export async function isSiteSuperAdmin(
  db: admin.firestore.Firestore,
  emailLower: string
): Promise<boolean> {
  const snap = await db.collection('admins').doc(emailLower).get();
  return (
    snap.exists &&
    (await isSiteWideAdmin(
      db,
      emailLower,
      snap.get('roleId'),
      snap.get('orgId')
    ))
  );
}

export function verifiedTokenEmailLower(token: unknown): string {
  if (!token || typeof token !== 'object') return '';
  const t = token as Record<string, unknown>;
  return t.email_verified === true && typeof t.email === 'string'
    ? t.email.trim().toLowerCase()
    : '';
}

export async function isVerifiedSiteSuperAdmin(
  db: admin.firestore.Firestore,
  token: unknown
): Promise<boolean> {
  const email = verifiedTokenEmailLower(token);
  return (
    email !== '' &&
    !hasDeactivatedClaim(token) &&
    (await isSiteSuperAdmin(db, email))
  );
}

export function isRevokedMemberStatus(status: unknown): boolean {
  return status !== undefined && status !== 'active' && status !== 'invited';
}

export { OPERATOR_ORG_ID };

export const STRICT_SUPER_ADMIN_ROLE_IDS: readonly string[] = ['super_admin'];

export async function isStrictSuperAdmin(
  db: admin.firestore.Firestore,
  emailLower: string
): Promise<boolean> {
  const operatorSnap = await db
    .doc(`organizations/${OPERATOR_ORG_ID}/members/${emailLower}`)
    .get();
  return isStrictSuperAdminData(
    operatorSnap.exists
      ? {
          roleId: operatorSnap.get('roleId') as unknown,
          status: operatorSnap.get('status') as unknown,
        }
      : undefined
  );
}

export function isStrictSuperAdminData(
  operator: Record<string, unknown> | undefined
): boolean {
  if (!operator) return false;
  const roleId = operator.roleId;
  const status = operator.status;
  return (
    typeof roleId === 'string' &&
    STRICT_SUPER_ADMIN_ROLE_IDS.includes(roleId) &&
    (status === undefined || status === 'active')
  );
}

export const DEACTIVATED_CLAIM = 'deactivated';

export function hasDeactivatedClaim(token: unknown): boolean {
  return (
    !!token &&
    typeof token === 'object' &&
    (token as Record<string, unknown>)[DEACTIVATED_CLAIM] === true
  );
}

export async function isDeactivatedOperatorMember(
  db: admin.firestore.Firestore,
  email: string
): Promise<boolean> {
  const member = await db
    .collection(`organizations/${OPERATOR_ORG_ID}/members`)
    .doc(email.toLowerCase())
    .get();
  return member.exists && isRevokedMemberStatus(member.get('status'));
}

export async function isLiveCaller(
  db: admin.firestore.Firestore,
  token: unknown
): Promise<boolean> {
  if (hasDeactivatedClaim(token)) return false;
  const email =
    token && typeof token === 'object'
      ? (token as Record<string, unknown>).email
      : undefined;
  return (
    typeof email !== 'string' ||
    email.trim() === '' ||
    !(await isDeactivatedOperatorMember(db, email.trim()))
  );
}

export async function isLiveAdmin(
  db: admin.firestore.Firestore,
  email: string,
  token?: unknown,
  operatorMember?: admin.firestore.DocumentSnapshot
): Promise<boolean> {
  if (token !== undefined && hasDeactivatedClaim(token)) return false;
  const lower = email.trim().toLowerCase();
  if (!lower || !(await db.collection('admins').doc(lower).get()).exists)
    return false;
  if (operatorMember)
    return !(
      operatorMember.exists &&
      isRevokedMemberStatus(operatorMember.get('status'))
    );
  return !(await isDeactivatedOperatorMember(db, lower));
}
