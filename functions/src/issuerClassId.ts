import * as admin from './firebaseAdmin';
import { normalizeEmailDomain, resolveOrgIdForDomain } from './classlinkShared';
import { rawClassId } from './districtClassId';

const NEVER_QUALIFIED = ['schoology:', 'classroom:', 'local:', 'roster:'];

export function mayCarryDistrictPrefix(id: string): boolean {
  return id.includes(':') && !NEVER_QUALIFIED.some((p) => id.startsWith(p));
}

export async function issuerOrgForEmail(
  db: admin.firestore.Firestore,
  email: string
): Promise<string | null> {
  const domain = normalizeEmailDomain(email);
  return domain ? resolveOrgIdForDomain(db, domain) : null;
}

export async function rawClassIdForEmail(
  db: admin.firestore.Firestore,
  id: string,
  email: string
): Promise<string> {
  if (!mayCarryDistrictPrefix(id)) return id;
  const orgId = await issuerOrgForEmail(db, email);
  return orgId ? rawClassId(id, orgId) : id;
}
