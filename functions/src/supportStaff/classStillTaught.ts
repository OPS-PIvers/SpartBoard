import type { Firestore } from 'firebase-admin/firestore';
import type { SupportStaffGrant } from './shared.gen';
import { IS_DEV_PROJECT } from '../devDriveWriteGuard';
import { OPERATOR_ORG_ID } from '../authz';

export interface ClassStillTaughtDeps {
  teacherEmail: (teacherUid: string) => Promise<string | null>;
  teacherClassIds: (email: string) => Promise<Set<string> | null>;
  classStudentIds: (classId: string) => Promise<ReadonlySet<string>>;
  mockClasses?: boolean;
}

type GrantClass = Pick<
  SupportStaffGrant,
  'teacherUid' | 'rosterId' | 'classlinkClassId' | 'studentSourcedId'
>;
type ClassKey = Omit<GrantClass, 'studentSourcedId'>;

export type ClassAudience = 'mock' | ReadonlySet<string> | null;

export async function classAudience(
  db: Firestore,
  cls: ClassKey,
  deps: ClassStillTaughtDeps
): Promise<ClassAudience> {
  const roster = await db
    .doc(`users/${cls.teacherUid}/rosters/${cls.rosterId}`)
    .get();
  if (!roster.exists) return null;
  if (roster.get('testClassId') === cls.classlinkClassId) {
    if (deps.mockClasses ?? IS_DEV_PROJECT) return 'mock';
    const mock = await db
      .doc(
        `organizations/${OPERATOR_ORG_ID}/testClasses/${cls.classlinkClassId}`
      )
      .get();
    if (mock.exists) return 'mock';
  }
  if (roster.get('classlinkClassId') !== cls.classlinkClassId) return null;
  const email = await deps.teacherEmail(cls.teacherUid);
  if (!email) return null;
  const taught = await deps.teacherClassIds(email.trim().toLowerCase());
  if (taught?.has(cls.classlinkClassId) !== true) return null;
  return deps.classStudentIds(cls.classlinkClassId);
}

const admits = (audience: ClassAudience, sid: string): boolean =>
  audience === 'mock' || audience?.has(sid) === true;

export async function classStillTaught(
  db: Firestore,
  grant: GrantClass,
  deps: ClassStillTaughtDeps
): Promise<boolean> {
  return admits(await classAudience(db, grant, deps), grant.studentSourcedId);
}

export function classChecker(
  db: Firestore,
  deps: ClassStillTaughtDeps
): (grant: GrantClass) => Promise<boolean> {
  const emails = new Map<string, Promise<string | null>>();
  const memoDeps: ClassStillTaughtDeps = {
    ...deps,
    teacherEmail: (uid) => {
      const hit = emails.get(uid) ?? deps.teacherEmail(uid);
      emails.set(uid, hit);
      return hit;
    },
  };
  const audiences = new Map<string, Promise<ClassAudience>>();
  return async (grant) => {
    const key = `${grant.teacherUid}\u0000${grant.rosterId}\u0000${grant.classlinkClassId}`;
    const hit = audiences.get(key) ?? classAudience(db, grant, memoDeps);
    audiences.set(key, hit);
    return admits(await hit, grant.studentSourcedId);
  };
}

const CACHE_MS = 10 * 60_000;
const classCache = new Map<
  string,
  { at: number; ids: Promise<Set<string> | null> }
>();

export function cachedTeacherClassIds(
  load: (email: string) => Promise<Set<string> | null>,
  now: () => number = Date.now
): (email: string) => Promise<Set<string> | null> {
  return (email) => {
    const hit = classCache.get(email);
    if (hit && now() - hit.at < CACHE_MS) return hit.ids;
    const ids = load(email);
    classCache.set(email, { at: now(), ids });
    ids.catch(() => {
      if (classCache.get(email)?.ids === ids) classCache.delete(email);
    });
    return ids;
  };
}

const studentCache = new Map<
  string,
  { at: number; ids: Promise<ReadonlySet<string>> }
>();

export function cachedClassStudentIds(
  load: (classId: string) => Promise<ReadonlySet<string>>,
  now: () => number = Date.now
): (classId: string) => Promise<ReadonlySet<string>> {
  return (classId) => {
    const hit = studentCache.get(classId);
    if (hit && now() - hit.at < CACHE_MS) return hit.ids;
    const ids = load(classId);
    studentCache.set(classId, { at: now(), ids });
    ids.catch(() => {
      if (studentCache.get(classId)?.ids === ids) studentCache.delete(classId);
    });
    return ids;
  };
}

export function __resetClassStillTaughtCache(): void {
  classCache.clear();
  studentCache.clear();
}
