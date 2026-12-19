import * as admin from './firebaseAdmin';
import axios from 'axios';
import './functionsInit';
import {
  isOneRosterStaff,
  type OneRosterUserWithRole,
} from './studentEmailIdentity';
import {
  CLASSLINK_TIMEOUT_MS,
  CLASSLINK_TOTAL_BUDGET_MS,
  ONEROSTER_BASE,
  computeStudentUid,
  getOAuthHeaders,
  isSafeEmailForOneRosterFilter,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
  type ClassLinkClass,
  type ClassLinkStudent,
  computeTestStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from './classlinkShared';
import { isRevokedMemberStatus } from './authz';
import { testMemberName } from './testClassNames';
import { rawClassId } from './districtClassId';

export const MAX_TARGET_REFS = 250;
export const MAX_STORED_TARGET_REFS = 2000;
export const MAX_OWNED_CLASSES = 20;
export const MAX_TAUGHT_CLASSES = 200;
const CLASS_FETCH_CONCURRENCY = 10;
const ROSTER_SCAN_LIMIT = 100;
const ONEROSTER_PAGE_LIMIT = 200;
const ONEROSTER_MAX_PAGES = 25;

export type StudentTargetRef =
  { kind: 'classlink'; sourcedId: string } | { kind: 'test'; email: string };

export type SkipReason =
  | 'malformed-ref'
  | 'malformed-override'
  | 'not-in-teacher-classes'
  | 'not-in-assigned-class'
  | 'test-class-not-authorized'
  | 'duplicate'
  | 'over-limit';

export interface TargetAuthorizationContext {
  classIdBySourcedId: Map<string, string>;
  classIdByTestEmail: Map<string, string>;
  classIdsByRefKey?: Map<string, string[]>;
  testClassAuthorized: boolean;
}

export function parseRef(raw: unknown): StudentTargetRef | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const kind = (raw as { kind?: unknown }).kind;
  if (kind === 'classlink') {
    const sourcedId = (raw as { sourcedId?: unknown }).sourcedId;
    if (typeof sourcedId !== 'string' || sourcedId.length === 0) return null;
    if (sourcedId.length > 200) return null;
    return { kind: 'classlink', sourcedId };
  }
  if (kind === 'test') {
    const email = (raw as { email?: unknown }).email;
    if (typeof email !== 'string' || email.length === 0) return null;
    if (email.length > 320 || !email.includes('@')) return null;
    return { kind: 'test', email: email.toLowerCase() };
  }
  return null;
}

export function refKey(ref: StudentTargetRef): string {
  return ref.kind === 'classlink'
    ? `classlink:${ref.sourcedId}`
    : `test:${ref.email}`;
}

export function targetRefsFromAssignment(
  data: Record<string, unknown> | undefined
): StudentTargetRef[] {
  const raw = data?.targetStudents;
  if (!Array.isArray(raw)) return [];
  if (raw.length > MAX_STORED_TARGET_REFS) {
    console.error(
      '[studentAssignmentTargets] targetStudents exceeds the stored cap:',
      raw.length
    );
  }
  const out: StudentTargetRef[] = [];
  for (const item of raw.slice(0, MAX_STORED_TARGET_REFS)) {
    const ref = parseRef(item);
    if (ref) out.push(ref);
  }
  return out;
}

export function uidForRef(ref: StudentTargetRef, hmacSecret: string): string {
  return ref.kind === 'classlink'
    ? computeStudentUid(ref.sourcedId, hmacSecret, DEFAULT_CLASSLINK_ORG_ID)
    : computeTestStudentUid(ref.email, hmacSecret);
}

export interface ResolvedTarget {
  ref: StudentTargetRef;
  key: string;
  uid: string;
  classId: string;
}

export function resolveTargets(
  refs: readonly StudentTargetRef[],
  ctx: TargetAuthorizationContext,
  hmacSecret: string,
  targetClassIds?: ReadonlySet<string>
): {
  resolved: ResolvedTarget[];
  skipped: { ref: StudentTargetRef; reason: SkipReason }[];
} {
  const resolved: ResolvedTarget[] = [];
  const skipped: { ref: StudentTargetRef; reason: SkipReason }[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const key = refKey(ref);
    if (seen.has(key)) {
      skipped.push({ ref, reason: 'duplicate' });
      continue;
    }
    seen.add(key);
    if (ref.kind === 'test' && !ctx.testClassAuthorized) {
      skipped.push({ ref, reason: 'test-class-not-authorized' });
      continue;
    }
    const firstClassId =
      ref.kind === 'classlink'
        ? ctx.classIdBySourcedId.get(ref.sourcedId)
        : ctx.classIdByTestEmail.get(ref.email);
    if (!firstClassId) {
      skipped.push({ ref, reason: 'not-in-teacher-classes' });
      continue;
    }
    let classId = firstClassId;
    if (targetClassIds && targetClassIds.size > 0) {
      const inRun = (ctx.classIdsByRefKey?.get(key) ?? [firstClassId]).find(
        (id) => targetClassIds.has(id)
      );
      if (!inRun) {
        skipped.push({ ref, reason: 'not-in-assigned-class' });
        continue;
      }
      classId = inRun;
    }
    resolved.push({ ref, key, uid: uidForRef(ref, hmacSecret), classId });
  }
  return { resolved, skipped };
}

export async function loadOwnedRosterClasses(
  db: admin.firestore.Firestore,
  callerUid: string
): Promise<{ classlinkClassIds: string[]; testClassIds: string[] }> {
  const snap = await db
    .collection('users')
    .doc(callerUid)
    .collection('rosters')
    .limit(ROSTER_SCAN_LIMIT)
    .get();
  const classlinkClassIds = new Set<string>();
  const testClassIds = new Set<string>();
  for (const doc of snap.docs) {
    const classlinkClassId: unknown = doc.get('classlinkClassId');
    if (typeof classlinkClassId === 'string' && classlinkClassId.length > 0) {
      classlinkClassIds.add(classlinkClassId);
    }
    const testClassId: unknown = doc.get('testClassId');
    if (typeof testClassId === 'string' && testClassId.length > 0) {
      testClassIds.add(testClassId);
    }
  }
  return {
    classlinkClassIds: [...classlinkClassIds].slice(0, MAX_OWNED_CLASSES),
    testClassIds: [...testClassIds].slice(0, MAX_OWNED_CLASSES),
  };
}

const OPERATOR_ORG_ID = 'orono';

export async function isTestClassAuthority(
  db: admin.firestore.Firestore,
  teacherEmailLower: string,
  orgId: string
): Promise<boolean> {
  const [operatorMemberDoc, memberDoc] = await Promise.all([
    db
      .doc(`organizations/${OPERATOR_ORG_ID}/members/${teacherEmailLower}`)
      .get(),
    db.doc(`organizations/${orgId}/members/${teacherEmailLower}`).get(),
  ]);
  const operatorStatus: unknown = operatorMemberDoc.get('status');
  if (
    roleIdOf(operatorMemberDoc) === 'super_admin' &&
    (operatorStatus === undefined || operatorStatus === 'active')
  ) {
    return true;
  }
  return (
    roleIdOf(memberDoc) === 'domain_admin' &&
    !isRevokedMemberStatus(memberDoc.get('status'))
  );
}

function roleIdOf(snap: admin.firestore.DocumentSnapshot): string {
  const roleId: unknown = snap.exists ? snap.get('roleId') : null;
  return typeof roleId === 'string' ? roleId.trim() : '';
}

export async function loadTestClassMembership(
  db: admin.firestore.Firestore,
  teacherEmail: string,
  testClassIds: readonly string[],
  names?: Map<string, TargetDirectoryName>,
  allClasses?: Map<string, string[]>
): Promise<{
  membership: Map<string, string>;
  authorized: boolean;
  readFailed?: unknown;
}> {
  const out = new Map<string, string>();
  if (testClassIds.length === 0) {
    return { membership: out, authorized: false };
  }
  const domain = normalizeEmailDomain(teacherEmail);
  const orgId = domain ? await resolveOrgIdForDomain(db, domain) : null;
  if (!orgId) return { membership: out, authorized: false };
  const authorized = await isTestClassAuthority(
    db,
    teacherEmail.toLowerCase(),
    orgId
  );
  if (!authorized) return { membership: out, authorized: false };
  let readFailed: unknown = undefined;
  const snaps = await Promise.all(
    testClassIds.map((id) =>
      db
        .doc(`organizations/${orgId}/testClasses/${rawClassId(id, orgId)}`)
        .get()
        .catch((err: unknown) => {
          readFailed ??= err;
          return null;
        })
    )
  );
  for (let i = 0; i < testClassIds.length; i++) {
    const snap = snaps[i];
    if (!snap || !snap.exists) continue;
    const memberEmails: unknown = snap.get('memberEmails');
    if (!Array.isArray(memberEmails)) continue;
    for (const email of memberEmails) {
      if (typeof email === 'string' && email.length > 0) {
        const lower = email.toLowerCase();
        addClass(allClasses, `test:${lower}`, testClassIds[i]);
        if (!out.has(lower)) {
          out.set(lower, testClassIds[i]);
          names?.set(
            `test:${lower}`,
            testMemberName(snap.get('memberNames'), lower)
          );
        }
      }
    }
  }
  return readFailed === undefined
    ? { membership: out, authorized: true }
    : { membership: out, authorized: true, readFailed };
}

async function fetchClassLinkPages<T>(
  url: string,
  key: string,
  clientId: string,
  clientSecret: string,
  label: string,
  started?: number
): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; ; page += 1) {
    if (started !== undefined) assertWithinBudget(started);
    const params = {
      limit: String(ONEROSTER_PAGE_LIMIT),
      offset: String(page * ONEROSTER_PAGE_LIMIT),
    };
    const headers = getOAuthHeaders(url, params, 'GET', clientId, clientSecret);
    const resp = await axios.get<Record<string, T[] | undefined>>(url, {
      params,
      headers: { ...headers },
      timeout: CLASSLINK_TIMEOUT_MS,
    });
    const batch = resp.data[key] ?? [];
    out.push(...batch);
    if (batch.length < ONEROSTER_PAGE_LIMIT) return out;
    if (page + 1 >= ONEROSTER_MAX_PAGES) {
      throw new Error(`ClassLink ${label} exceeds the page cap`);
    }
  }
}

function addClass(
  map: Map<string, string[]> | undefined,
  key: string,
  classId: string
): void {
  if (!map) return;
  const list = map.get(key);
  if (!list) map.set(key, [classId]);
  else if (!list.includes(classId)) list.push(classId);
}

function assertWithinBudget(started: number): void {
  if (Date.now() - started > CLASSLINK_TOTAL_BUDGET_MS) {
    throw new Error('ClassLink read exceeded its time budget');
  }
}

export async function loadClassLinkMembership(
  teacherEmail: string,
  ownedClassIds: readonly string[] | null,
  classlinkClientId: string,
  classlinkClientSecret: string,
  tenantUrl: string,
  names?: Map<string, TargetDirectoryName>,
  allClasses?: Map<string, string[]>
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ownedClassIds?.length === 0) return out;
  if (!isSafeEmailForOneRosterFilter(teacherEmail)) return out;
  const started = Date.now();

  const cleanTenantUrl = tenantUrl.replace(/\/$/, '');
  const usersUrl = `${cleanTenantUrl}${ONEROSTER_BASE}/users`;
  const userParams = { filter: `email='${teacherEmail}'` };
  const userHeaders = getOAuthHeaders(
    usersUrl,
    userParams,
    'GET',
    classlinkClientId,
    classlinkClientSecret
  );
  const userResp = await axios.get<{ users: OneRosterUserWithRole[] }>(
    usersUrl,
    {
      params: userParams,
      headers: { ...userHeaders },
      timeout: CLASSLINK_TIMEOUT_MS,
    }
  );
  const teacher = (userResp.data.users ?? []).find(isOneRosterStaff);
  if (!teacher) return out;

  const classes = await fetchClassLinkPages<ClassLinkClass>(
    `${cleanTenantUrl}${ONEROSTER_BASE}/users/${teacher.sourcedId}/classes`,
    'classes',
    classlinkClientId,
    classlinkClientSecret,
    'class list',
    started
  );
  const taught = new Set(
    classes
      .map((c) => c.sourcedId)
      .filter((id): id is string => typeof id === 'string')
  );
  const authorized = ownedClassIds
    ? ownedClassIds.filter((id) => taught.has(id)).slice(0, MAX_OWNED_CLASSES)
    : [...taught];
  if (authorized.length > MAX_TAUGHT_CLASSES) {
    throw new Error('ClassLink teacher has too many classes to read in full');
  }

  const rosters: { classId: string; students: ClassLinkStudent[] }[] = [];
  for (let i = 0; i < authorized.length; i += CLASS_FETCH_CONCURRENCY) {
    assertWithinBudget(started);
    const group = authorized.slice(i, i + CLASS_FETCH_CONCURRENCY);
    rosters.push(
      ...(await Promise.all(
        group.map(async (classId) => ({
          classId,
          students: await fetchClassLinkPages<ClassLinkStudent>(
            `${cleanTenantUrl}${ONEROSTER_BASE}/classes/${classId}/students`,
            'users',
            classlinkClientId,
            classlinkClientSecret,
            'class roster',
            started
          ),
        }))
      ))
    );
  }
  for (const { classId, students } of rosters) {
    for (const student of students) {
      if (student.sourcedId)
        addClass(allClasses, `classlink:${student.sourcedId}`, classId);
      if (student.sourcedId && !out.has(student.sourcedId)) {
        out.set(student.sourcedId, classId);
        names?.set(`classlink:${student.sourcedId}`, {
          givenName: student.givenName ?? '',
          familyName: student.familyName ?? '',
        });
      }
    }
  }
  return out;
}

export interface TargetDirectoryName {
  givenName: string;
  familyName: string;
}

export interface TargetDirectory {
  ctx: TargetAuthorizationContext;
  namesByRefKey: Map<string, TargetDirectoryName>;
}

export interface ClassLinkCredentials {
  classlinkClientId: string;
  classlinkClientSecret: string;
  tenantUrl: string;
}

export async function loadTargetDirectory(
  db: admin.firestore.Firestore,
  callerUid: string,
  teacherEmail: string,
  creds: ClassLinkCredentials,
  onClassLinkError: (err: unknown) => never
): Promise<TargetDirectory> {
  const namesByRefKey = new Map<string, TargetDirectoryName>();
  const classIdsByRefKey = new Map<string, string[]>();
  const owned = await loadOwnedRosterClasses(db, callerUid);
  const [testClasses, classIdBySourcedId] = await Promise.all([
    loadTestClassMembership(
      db,
      teacherEmail,
      owned.testClassIds,
      namesByRefKey,
      classIdsByRefKey
    ),
    creds.classlinkClientId && creds.classlinkClientSecret && creds.tenantUrl
      ? loadClassLinkMembership(
          teacherEmail,
          owned.classlinkClassIds,
          creds.classlinkClientId,
          creds.classlinkClientSecret,
          creds.tenantUrl,
          namesByRefKey,
          classIdsByRefKey
        ).catch(onClassLinkError)
      : new Map<string, string>(),
  ]);
  return {
    ctx: {
      classIdBySourcedId,
      classIdByTestEmail: testClasses.membership,
      classIdsByRefKey,
      testClassAuthorized: testClasses.authorized,
    },
    namesByRefKey,
  };
}
