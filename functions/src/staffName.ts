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

const ORG_FOR_DOMAIN_TTL_MS = 10 * 60_000;
const orgForDomainByDb = new WeakMap<
  Firestore,
  Map<string, { orgId: string | null; at: number }>
>();

async function orgIdForDomain(
  db: Firestore,
  domain: string
): Promise<string | null> {
  let byDomain = orgForDomainByDb.get(db);
  if (!byDomain) {
    byDomain = new Map();
    orgForDomainByDb.set(db, byDomain);
  }
  const hit = byDomain.get(domain);
  if (hit && Date.now() - hit.at < ORG_FOR_DOMAIN_TTL_MS) return hit.orgId;
  const orgId = await resolveOrgIdForDomain(db, domain);
  byDomain.set(domain, { orgId, at: Date.now() });
  return orgId;
}

export async function orgMemberName(
  db: Firestore,
  emailLower: string
): Promise<string> {
  const domain = normalizeEmailDomain(emailLower);
  if (!domain) return '';
  const orgId = await orgIdForDomain(db, domain);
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
