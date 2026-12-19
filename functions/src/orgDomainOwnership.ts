import * as admin from './firebaseAdmin';
import { normalizeEmailDomain } from './classlinkShared';

type Firestore = admin.firestore.Firestore;

export function isOrgDomainPath(path: string): boolean {
  const seg = path.split('/');
  return seg.length === 4 && seg[0] === 'organizations' && seg[2] === 'domains';
}

export async function isDomainVerifiedOnlyFor(
  db: Firestore,
  domainWithAt: string,
  orgId: string
): Promise<boolean> {
  const snap = await db
    .collectionGroup('domains')
    .where('domain', '==', domainWithAt)
    .where('status', '==', 'verified')
    .get();
  const claims = snap.docs.filter((d) => isOrgDomainPath(d.ref.path));
  return (
    claims.length > 0 && claims.every((d) => d.ref.parent.parent?.id === orgId)
  );
}

export async function loadExclusiveOrgDomains(
  db: Firestore,
  orgId: string
): Promise<Set<string>> {
  const snap = await db
    .collection(`organizations/${orgId}/domains`)
    .where('status', '==', 'verified')
    .get();
  const stored = new Set<string>();
  for (const doc of snap.docs) {
    const raw: unknown = doc.get('domain');
    if (typeof raw === 'string' && raw.startsWith('@')) stored.add(raw);
  }
  const exclusive = new Set<string>();
  await Promise.all(
    [...stored].map(async (domain) => {
      if (await isDomainVerifiedOnlyFor(db, domain, orgId)) {
        exclusive.add(domain.toLowerCase());
      }
    })
  );
  return exclusive;
}

export function isEmailOnDomains(
  email: string,
  domains: ReadonlySet<string>
): boolean {
  const domain = normalizeEmailDomain(email.trim().toLowerCase());
  return !!domain && domains.has(domain);
}
