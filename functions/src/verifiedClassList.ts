import * as admin from './firebaseAdmin';
import { qualifyClassId, rawClassId } from './shared/districtClassId';
import { issuerOrgForUid, mayCarryDistrictPrefix } from './issuerClassId';

export const VERIFIED_CLASSES_COLLECTION = 'verified_classes';

export const MAX_VERIFIED_CLASS_IDS = 400;
export const MAX_CLASSLINK_IDS = 300;
export const MAX_TEST_IDS = 50;
export const MAX_LMS_IDS = 50;
const MAX_ID_LENGTH = 300;

const LMS_PREFIXES = ['schoology:', 'classroom:'] as const;

export interface VerifiedClassesDoc {
  ids: string[];
  classlink: string[];
  test: string[];
  lms: string[];
  updatedAt: number;
  classlinkAt?: number;
  refreshedAt?: number;
}

export interface VerifiedClassesSources {
  issuerOrgId?: string;
  classlink: readonly string[] | null;
  addClasslink?: readonly string[];
  test: readonly string[] | null;
  addLms?: readonly string[];
}

const cleanIds = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? [
        ...new Set(
          raw.filter(
            (id): id is string =>
              typeof id === 'string' &&
              id.length > 0 &&
              id.length <= MAX_ID_LENGTH
          )
        ),
      ]
    : [];

export function isLmsClassId(id: string): boolean {
  return LMS_PREFIXES.some((p) => id.startsWith(p) && id.length > p.length);
}

export function mergeVerifiedClasses(
  stored: Partial<Record<keyof VerifiedClassesDoc, unknown>> | undefined,
  sources: VerifiedClassesSources,
  now: number
): VerifiedClassesDoc {
  const { issuerOrgId } = sources;
  if (
    !issuerOrgId &&
    [sources.addClasslink, sources.classlink, sources.test].some(
      (ids) => cleanIds(ids).length > 0
    )
  )
    throw new Error('The district of a class id is unknown');
  const issued = (ids: readonly string[]): string[] =>
    cleanIds(ids.map((id) => qualifyClassId(issuerOrgId, id)));
  const allClasslink = issued([
    ...cleanIds(sources.addClasslink),
    ...(sources.classlink === null
      ? cleanIds(stored?.classlink)
      : cleanIds(sources.classlink)),
  ]);
  const allTest = issued(
    sources.test === null ? cleanIds(stored?.test) : cleanIds(sources.test)
  );
  const added = cleanIds(sources.addLms).filter(isLmsClassId);
  const allLms = [
    ...cleanIds(stored?.lms).filter((id) => !added.includes(id)),
    ...added,
  ];
  if (
    allClasslink.length > MAX_CLASSLINK_IDS ||
    allTest.length > MAX_TEST_IDS ||
    allLms.length > MAX_LMS_IDS
  ) {
    console.warn('[verifiedClasses] a source was cut at its cap', {
      classlink: allClasslink.length,
      test: allTest.length,
      lms: allLms.length,
    });
  }
  const classlink = allClasslink.slice(0, MAX_CLASSLINK_IDS);
  const test = allTest.slice(0, MAX_TEST_IDS);
  const lms = allLms.slice(-MAX_LMS_IDS);
  const ids = [...new Set([...classlink, ...test, ...lms])];
  const storedAt = stored?.classlinkAt;
  const classlinkAt =
    sources.classlink !== null
      ? now
      : typeof storedAt === 'number'
        ? storedAt
        : undefined;
  const refreshedAt =
    typeof stored?.refreshedAt === 'number' ? stored.refreshedAt : undefined;
  return {
    ids,
    classlink,
    test,
    lms,
    updatedAt: now,
    ...(refreshedAt !== undefined ? { refreshedAt } : {}),
    ...(classlinkAt !== undefined ? { classlinkAt } : {}),
  };
}

export async function writeVerifiedClasses(
  db: admin.firestore.Firestore,
  uid: string,
  sources: VerifiedClassesSources,
  now: number = Date.now()
): Promise<VerifiedClassesDoc> {
  const ref = db.doc(`${VERIFIED_CLASSES_COLLECTION}/${uid}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const next = mergeVerifiedClasses(
      snap.exists ? snap.data() : undefined,
      sources,
      now
    );
    tx.set(ref, next);
    return next;
  });
}

export async function addVerifiedLmsClasses(
  db: admin.firestore.Firestore,
  uid: string,
  ids: readonly string[]
): Promise<void> {
  const lms = ids.filter(isLmsClassId);
  if (!uid || lms.length === 0) return;
  await writeVerifiedClasses(db, uid, {
    classlink: null,
    test: null,
    addLms: lms,
  });
}

export const MISSING_LIST_ALLOWS = true;

export const CLASS_TARGETS_ENFORCE_PATH =
  'admin_settings/verified_classes_fill';

async function missingListAllowed(
  db: admin.firestore.Firestore
): Promise<boolean> {
  if (!MISSING_LIST_ALLOWS) return false;
  const snap = await db.doc(CLASS_TARGETS_ENFORCE_PATH).get();
  return !(snap.exists && snap.data()?.enforce === true);
}

export async function loadVerifiedClassIds(
  db: admin.firestore.Firestore,
  uid: string
): Promise<Set<string> | null> {
  const snap = await db.doc(`${VERIFIED_CLASSES_COLLECTION}/${uid}`).get();
  const data = snap.exists ? snap.data() : undefined;
  if (typeof data?.classlinkAt !== 'number' && (await missingListAllowed(db)))
    return null;
  return new Set(cleanIds(data?.ids));
}

export const CLASS_NOT_TAUGHT_MESSAGE =
  "This class isn't one of your current ClassLink classes. Select Import from ClassLink under My Classes. Then assign to the imported class.";

export async function unverifiedClassIds(
  db: admin.firestore.Firestore,
  uid: string,
  ids: readonly string[]
): Promise<string[]> {
  if (ids.length === 0) return [];
  const verified = await loadVerifiedClassIds(db, uid);
  if (!verified) return [];
  return missingFromVerified(db, uid, verified, ids);
}

export async function missingFromVerified(
  db: admin.firestore.Firestore,
  uid: string,
  verified: ReadonlySet<string>,
  ids: readonly string[]
): Promise<string[]> {
  const missing = ids.filter((id) => !verified.has(id));
  if (missing.length === 0) return missing;
  if (![...missing, ...verified].some(mayCarryDistrictPrefix)) return missing;
  const orgId = await issuerOrgForUid(db, uid);
  if (!orgId) return missing;
  const verifiedRaw = new Set([...verified].map((id) => rawClassId(id, orgId)));
  return missing.filter((id) => !verifiedRaw.has(rawClassId(id, orgId)));
}

const RULE_LMS_ID = /^(?:schoology|classroom):[^\n]+$/;

export async function refusedClassTargets(
  db: admin.firestore.Firestore,
  uid: string,
  ids: readonly string[]
): Promise<string[]> {
  return refusedAddedClassTargets(db, uid, ids, []);
}

export async function refusedAddedClassTargets(
  db: admin.firestore.Firestore,
  uid: string,
  next: readonly string[],
  previous: readonly string[]
): Promise<string[]> {
  const before = new Set(previous);
  const added = [...new Set(next.filter((id) => !before.has(id)))];
  const missing = await unverifiedClassIds(db, uid, added);
  const first = next[0];
  if (
    missing.length > 0 &&
    first !== undefined &&
    RULE_LMS_ID.test(first) &&
    missing.every((id) => id === first) &&
    (await missingListAllowed(db))
  )
    return [];
  return missing;
}

export function staffEmailFromToken(token: unknown): string | null {
  if (!token || typeof token !== 'object') return null;
  const t = token as Record<string, unknown>;
  if (t.studentRole === true || t.pinLogin === true) return null;
  if (t.email_verified !== true) return null;
  const email = typeof t.email === 'string' ? t.email.trim().toLowerCase() : '';
  return email || null;
}
