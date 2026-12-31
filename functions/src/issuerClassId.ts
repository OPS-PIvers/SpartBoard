import * as admin from './firebaseAdmin';
import {
  DEFAULT_CLASSLINK_ORG_ID as OPERATOR_ORG_ID,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
} from './classlinkShared';
import { rawClassId } from './shared/districtClassId';

const OPERATOR_EMAIL_DOMAIN = '@orono.k12.mn.us';

const NEVER_QUALIFIED = ['schoology:', 'classroom:', 'local:', 'roster:'];

export function mayCarryDistrictPrefix(id: string): boolean {
  return id.includes(':') && !NEVER_QUALIFIED.some((p) => id.startsWith(p));
}

const withoutDistrictPrefix = (id: string): string =>
  mayCarryDistrictPrefix(id) ? id.slice(id.indexOf(':') + 1) : id;

export const withoutDistrictPrefixes = (ids: Iterable<string>): Set<string> =>
  new Set([...ids].map(withoutDistrictPrefix));

export function storedClassId(storedIds: Iterable<string>, id: string): string {
  const stored = [...storedIds];
  if (stored.includes(id)) return id;
  return stored.find((other) => withoutDistrictPrefix(other) === id) ?? id;
}

export async function issuerOrgForEmail(
  db: admin.firestore.Firestore,
  email: string
): Promise<string | null> {
  const domain = normalizeEmailDomain(email);
  return domain ? resolveOrgIdForDomain(db, domain) : null;
}

export const isOperatorEmail = (email: string): boolean =>
  normalizeEmailDomain(email) === OPERATOR_EMAIL_DOMAIN;

export async function requireIssuerOrg(
  db: admin.firestore.Firestore,
  email: string
): Promise<string> {
  if (isOperatorEmail(email)) return OPERATOR_ORG_ID;
  const orgId = await issuerOrgForEmail(db, email);
  if (!orgId) throw new Error('The district of a class id is unknown');
  return orgId;
}

export async function issuerOrgForUid(
  db: admin.firestore.Firestore,
  uid: string
): Promise<string | null> {
  let user: { email?: string; emailVerified?: boolean };
  try {
    user = await admin.auth().getUser(uid);
  } catch {
    return null;
  }
  if (!user.email || !user.emailVerified) return null;
  try {
    return await issuerOrgForEmail(db, user.email);
  } catch {
    return null;
  }
}

export async function rawClassIdForUid(
  db: admin.firestore.Firestore,
  id: string,
  uid: string
): Promise<string> {
  if (!mayCarryDistrictPrefix(id)) return id;
  const orgId = await issuerOrgForUid(db, uid);
  return orgId ? rawClassId(id, orgId) : id;
}

export async function rawClassIdForEmail(
  db: admin.firestore.Firestore,
  id: string,
  email: string
): Promise<string> {
  if (!mayCarryDistrictPrefix(id)) return id;
  const orgId = await issuerOrgForEmail(db, email).catch(() => null);
  return orgId ? rawClassId(id, orgId) : id;
}

export async function rawClassIdsForEmail(
  db: admin.firestore.Firestore,
  ids: readonly string[],
  email: string | undefined
): Promise<(id: string) => string> {
  if (!email || !ids.some(mayCarryDistrictPrefix)) return (id) => id;
  let orgId: string | null;
  try {
    orgId = await issuerOrgForEmail(db, email);
  } catch {
    orgId = null;
  }
  return (id) => (orgId ? rawClassId(id, orgId) : id);
}

export type TeacherIssuerOrg = (
  teacherUid: string,
  ids: Iterable<string>
) => Promise<string | null>;

export function teacherIssuerOrgs(
  db: admin.firestore.Firestore
): TeacherIssuerOrg {
  const byUid = new Map<string, Promise<string | null>>();
  return (teacherUid, ids) => {
    if (!teacherUid || ![...ids].some(mayCarryDistrictPrefix))
      return Promise.resolve(null);
    let org = byUid.get(teacherUid);
    if (!org) {
      org = issuerOrgForUid(db, teacherUid);
      byUid.set(teacherUid, org);
    }
    return org;
  };
}
