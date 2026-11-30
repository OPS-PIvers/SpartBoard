// A grant's Class is still live: the teacher's roster doc exists for it and ClassLink still lists the teacher on it.
import type { Firestore } from 'firebase-admin/firestore';
import type { SupportStaffGrant } from './shared.gen';
import { IS_DEV_PROJECT } from '../devDriveWriteGuard';
import { OPERATOR_ORG_ID } from '../authz';

export interface ClassStillTaughtDeps {
  /** The teacher's sign-in email, or null for a deleted account. */
  teacherEmail: (teacherUid: string) => Promise<string | null>;
  /** The ClassLink class ids this address teaches, or null when ClassLink doesn't list them as staff. Throws on an outage. */
  teacherClassIds: (email: string) => Promise<Set<string> | null>;
  /** Trust any roster testClassId; otherwise it must name a real mock class doc. */
  mockClasses?: boolean;
}

type GrantClass = Pick<
  SupportStaffGrant,
  'teacherUid' | 'rosterId' | 'classlinkClassId'
>;

/** Fails closed: a missing roster, a re-linked roster or a teacher ClassLink dropped all mean no access. */
export async function classStillTaught(
  db: Firestore,
  grant: GrantClass,
  deps: ClassStillTaughtDeps
): Promise<boolean> {
  const roster = await db
    .doc(`users/${grant.teacherUid}/rosters/${grant.rosterId}`)
    .get();
  if (!roster.exists) return false;
  // Mock classes on spartboard-dev have no ClassLink record; the roster is the authority.
  if (roster.get('testClassId') === grant.classlinkClassId) {
    if (deps.mockClasses ?? IS_DEV_PROJECT) return true;
    const mock = await db
      .doc(
        `organizations/${OPERATOR_ORG_ID}/testClasses/${grant.classlinkClassId}`
      )
      .get();
    if (mock.exists) return true;
  }
  if (roster.get('classlinkClassId') !== grant.classlinkClassId) return false;
  const email = await deps.teacherEmail(grant.teacherUid);
  if (!email) return false;
  const taught = await deps.teacherClassIds(email.trim().toLowerCase());
  return taught?.has(grant.classlinkClassId) === true;
}

const CACHE_MS = 10 * 60_000;
const classCache = new Map<string, { at: number; ids: Set<string> | null }>();

/** Wraps a ClassLink lookup with a short per-instance cache, so a poll doesn't call ClassLink every time. */
export function cachedTeacherClassIds(
  load: (email: string) => Promise<Set<string> | null>,
  now: () => number = Date.now
): (email: string) => Promise<Set<string> | null> {
  return async (email) => {
    const hit = classCache.get(email);
    if (hit && now() - hit.at < CACHE_MS) return hit.ids;
    const ids = await load(email);
    classCache.set(email, { at: now(), ids });
    return ids;
  };
}

export function __resetClassStillTaughtCache(): void {
  classCache.clear();
}
