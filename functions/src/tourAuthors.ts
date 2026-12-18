import type * as admin from './firebaseAdmin';
import { isDistrictStaffEmail } from './districtStaff';
import { adminPassesMissingDoc } from './featureMissingDoc';
import { isExcludedFrom } from './permissionExclusion';

type Firestore = admin.firestore.Firestore;
type Token = { email?: string; email_verified?: boolean };

export const TOUR_AUTHORS_COLLECTION = 'tour_authors';

export async function isListedTourAuthor(
  db: Firestore,
  email: string | null | undefined
): Promise<boolean> {
  const emailLower = (email ?? '').trim().toLowerCase();
  if (!emailLower) return false;
  const listed = await db
    .collection(TOUR_AUTHORS_COLLECTION)
    .doc(emailLower)
    .get();
  return listed.exists && (await isDistrictStaffEmail(db, emailLower));
}

export async function resolveCallerIsTourAuthor(
  db: Firestore,
  token: Token
): Promise<boolean> {
  return (
    token.email_verified === true && isListedTourAuthor(db, token.email ?? null)
  );
}

export async function isFlagOnForAuthor(
  db: Firestore,
  featureId: string,
  email: string | null | undefined
): Promise<boolean> {
  const snap = await db.collection('global_permissions').doc(featureId).get();
  if (!snap.exists) return adminPassesMissingDoc(featureId);
  const data = snap.data();
  return data?.enabled === true && !isExcludedFrom(data, email ?? undefined);
}

export async function authorPassesFlag(
  db: Firestore,
  featureId: string,
  email: string | null | undefined
): Promise<boolean> {
  return (
    (await isListedTourAuthor(db, email)) &&
    isFlagOnForAuthor(db, featureId, email)
  );
}
