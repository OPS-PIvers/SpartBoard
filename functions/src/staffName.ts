import type * as admin from './firebaseAdmin';
import { normalizeEmailDomain, resolveOrgIdForDomain } from './classlinkShared';
import { boundedName } from './staffNameText';

export { boundedName, MAX_STAFF_NAME } from './staffNameText';

type Firestore = admin.firestore.Firestore;

interface UserLike {
  email?: string;
  emailVerified?: boolean;
  providerData?: readonly { providerId: string; displayName?: string }[];
}

export function googleProfileName(user: UserLike | null | undefined): string {
  return boundedName(
    user?.providerData?.find((p) => p.providerId === 'google.com')?.displayName
  );
}

export async function orgMemberName(
  db: Firestore,
  emailLower: string
): Promise<string> {
  const domain = normalizeEmailDomain(emailLower);
  if (!domain) return '';
  const orgId = await resolveOrgIdForDomain(db, domain);
  if (!orgId) return '';
  const member = await db
    .doc(`organizations/${orgId}/members/${emailLower}`)
    .get();
  return boundedName(member.exists ? member.get('name') : '');
}

export async function staffNameForUser(
  db: Firestore,
  user: UserLike | null | undefined
): Promise<string> {
  if (!user) return '';
  const email =
    user.emailVerified === true ? (user.email ?? '').trim().toLowerCase() : '';
  const fromOrg = email ? await orgMemberName(db, email).catch(() => '') : '';
  return (
    fromOrg ||
    googleProfileName(user) ||
    (email.includes('@') ? boundedName(email.split('@')[0]) : '')
  );
}

export async function staffNameForUid(
  db: Firestore,
  auth: Pick<admin.auth.Auth, 'getUser'>,
  uid: string
): Promise<string> {
  const user = await auth.getUser(uid).catch(() => null);
  return staffNameForUser(db, user);
}
