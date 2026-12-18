import * as admin from './firebaseAdmin';
import { normalizeEmailDomain, resolveOrgIdForDomain } from './classlinkShared';
import { isStaffMemberData } from './districtStaff';
import { isRevokedMemberStatus } from './authz';

type Firestore = admin.firestore.Firestore;
type UserLike = Pick<
  admin.auth.UserRecord,
  'email' | 'emailVerified' | 'disabled' | 'providerData' | 'customClaims'
>;

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const MAX_EMAIL_LENGTH = 254;
const AUTH_BATCH = 100;

export function isWellFormedEmail(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    raw.length <= MAX_EMAIL_LENGTH &&
    EMAIL_RE.test(raw)
  );
}

export function provenGoogleEmail(
  user: UserLike | null | undefined
): string | null {
  if (!user || user.disabled || user.emailVerified !== true) return null;
  const claims = user.customClaims ?? {};
  if (claims.studentRole === true || claims.pinLogin === true) return null;
  if (!(user.providerData ?? []).some((p) => p.providerId === 'google.com'))
    return null;
  const email = user.email?.trim().toLowerCase();
  return email && isWellFormedEmail(email) ? email : null;
}

export async function provenGoogleEmailForUid(
  auth: Pick<admin.auth.Auth, 'getUser'>,
  uid: string
): Promise<string | null> {
  return provenGoogleEmail(await auth.getUser(uid).catch(() => null));
}

function memo<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  load: () => Promise<T>
) {
  let hit = cache.get(key);
  if (!hit) {
    hit = load();
    cache.set(key, hit);
    hit.catch(() => cache.delete(key));
  }
  return hit;
}

export function createOrgEmailChecker(db: Firestore) {
  const orgByDomain = new Map<string, Promise<string | null>>();
  const membersByEmail = new Map<
    string,
    Promise<admin.firestore.DocumentData[]>
  >();
  const orgIds = new Map<string, Promise<string[]>>();

  const domainOrg = (email: string): Promise<string | null> => {
    const domain = normalizeEmailDomain(email);
    if (!domain || !isWellFormedEmail(email)) return Promise.resolve(null);
    return memo(orgByDomain, domain, () => resolveOrgIdForDomain(db, domain));
  };

  const memberDocs = (email: string) =>
    memo(membersByEmail, email, async () => {
      if (!isWellFormedEmail(email)) return [];
      const ids = await memo(orgIds, '', async () =>
        (await db.collection('organizations').get()).docs.map((d) => d.id)
      );
      const snaps = await Promise.all(
        ids.map((id) => db.doc(`organizations/${id}/members/${email}`).get())
      );
      return snaps.flatMap((m) => {
        const data = m.data();
        return data ? [data] : [];
      });
    });

  const isStaff = async (raw: string): Promise<boolean> =>
    (await memberDocs(raw.trim().toLowerCase())).some(isStaffMemberData);

  const isOrgAddress = async (raw: string): Promise<boolean> => {
    const email = raw.trim().toLowerCase();
    if ((await domainOrg(email)) !== null) return true;
    return (await memberDocs(email)).some(
      (m) => !isRevokedMemberStatus(m.status)
    );
  };

  return { isOrgAddress, isStaff };
}

export async function resolveStaffEmailsForUids(
  auth: Pick<admin.auth.Auth, 'getUsers'>,
  checker: Pick<ReturnType<typeof createOrgEmailChecker>, 'isStaff'>,
  uids: string[]
): Promise<string[]> {
  const unique = [...new Set(uids)].filter(
    (u) => typeof u === 'string' && u.length > 0 && u.length <= 128
  );
  const out = new Set<string>();
  for (let i = 0; i < unique.length; i += AUTH_BATCH) {
    const chunk = unique.slice(i, i + AUTH_BATCH);
    const { users } = await auth.getUsers(chunk.map((uid) => ({ uid })));
    await Promise.all(
      users.map(async (user) => {
        const email = provenGoogleEmail(user);
        if (email && (await checker.isStaff(email))) out.add(email);
      })
    );
  }
  return [...out].sort();
}
