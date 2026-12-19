import type * as admin from './firebaseAdmin';

export type PlEditorRole = 'admin' | 'manager' | 'author';

export async function plEditorRole(
  db: admin.firestore.Firestore,
  email: string
): Promise<PlEditorRole | null> {
  const lower = email.toLowerCase();
  const [adminSnap, roleSnap] = await Promise.all([
    db.doc(`admins/${lower}`).get(),
    db.doc(`pl_roles/${lower}`).get(),
  ]);
  const a = adminSnap.data();
  if (
    adminSnap.exists &&
    (a?.source !== 'organizationMembersSync' ||
      (a?.orgId === 'orono' &&
        ['super_admin', 'domain_admin'].includes(String(a?.roleId))))
  ) {
    return 'admin';
  }
  const role: unknown = roleSnap.data()?.role;
  return role === 'manager' || role === 'author' ? role : null;
}

export const plCanEdit = (
  role: PlEditorRole | null,
  email: string,
  ownerEmail: string
): boolean =>
  role === 'admin' ||
  role === 'manager' ||
  (role === 'author' && ownerEmail.toLowerCase() === email.toLowerCase());
