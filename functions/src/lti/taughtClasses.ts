import type * as admin from '../firebaseAdmin';
import { VERIFIED_CLASSES_COLLECTION } from '../verifiedClassList';
import { safeErr } from '../safeLog';
import { rawClassIdsForEmail } from '../issuerClassId';

export interface TaughtClassLinkCreds {
  classlinkClientId: string;
  classlinkClientSecret: string;
  tenantUrl: string;
}

export interface TaughtClasses {
  taught: Set<string>;
  uncertain: boolean;
}

export async function taughtClassLinkClassIds(
  db: admin.firestore.Firestore,
  uid: string,
  email: string | undefined,
  candidates: readonly string[],
  creds: TaughtClassLinkCreds
): Promise<TaughtClasses> {
  const wanted = [...new Set(candidates.filter((id) => !!id))];
  const taught = new Set<string>();
  if (wanted.length === 0) return { taught, uncertain: false };

  const address = (email ?? '').trim().toLowerCase();
  let listed: string[] = [];
  try {
    const snap = await db.doc(`${VERIFIED_CLASSES_COLLECTION}/${uid}`).get();
    const raw: unknown = snap.exists ? snap.data()?.classlink : undefined;
    if (Array.isArray(raw))
      listed = raw.filter((id): id is string => typeof id === 'string');
  } catch (err) {
    console.warn('[ltiTaughtClasses] verified list read failed:', safeErr(err));
  }
  const toRaw = await rawClassIdsForEmail(
    db,
    [...wanted, ...listed],
    address || undefined
  );
  const listedRaw = new Set(listed.map(toRaw));
  for (const id of wanted) if (listedRaw.has(toRaw(id))) taught.add(id);

  const rest = wanted.filter((id) => !taught.has(id));
  if (rest.length === 0 || !address) return { taught, uncertain: false };
  try {
    const { loadTeacherClassIds } = await import('../studentIdentity');
    const live = await loadTeacherClassIds(address, creds);
    for (const id of rest) if (live?.has(toRaw(id))) taught.add(id);
    return { taught, uncertain: false };
  } catch (err) {
    console.warn('[ltiTaughtClasses] ClassLink lookup failed:', safeErr(err));
    return { taught, uncertain: true };
  }
}
