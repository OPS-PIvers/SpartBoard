import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from './secrets';
import {
  ALLOWED_ORIGINS,
  computeStudentUid,
  CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
  CLASSLINK_TOTAL_BUDGET_MS,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
  computeTestStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from './classlinkShared';
import {
  MAX_TAUGHT_CLASSES,
  isTestClassAuthority,
} from './studentAssignmentTargets';
import { assertViewAsAllowed } from './viewAsGuard';
import { isTeacherShapedToken, type AiCallerToken } from './aiCallerGate';
import { loadClassStudentIds, loadTeacherClassIds } from './studentIdentity';

// Projects widget group import: client posts sourcedIds, server applies the HMAC (D8).

/** D26 — the board face degrades to counts beyond this, and 32 is well past it. */
const MAX_GROUPS = 32;
const MAX_MEMBERS_PER_GROUP = 40;

interface CommitProjectGroupEntry {
  id: string;
  name: string;
  classId: string;
  order: number;
  /** D33 — optional; absent leaves a stored group's color alone. */
  color?: string;
  classLinkSourcedIds: string[];
  testEmails: string[];
  /** Current members to keep as-is; only uids already on the stored group survive. */
  keepMemberUids: string[];
}

const asString = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A Firestore document id, so a crafted one is rejected rather than thrown on. */
const isDocumentId = (v: string): boolean =>
  v.length > 0 &&
  v.length <= 1500 &&
  !v.includes('/') &&
  v !== '.' &&
  v !== '..' &&
  !/^__.*__$/.test(v);

/** A palette class like `bg-sky-500`; anything else is dropped rather than stored. */
const asColor = (v: unknown): string | undefined =>
  typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v) ? v : undefined;

const MAX_CLASS_NAME = 200;

/** D43 — `{ classId: name }` from the client; bad entries are dropped, not thrown on. */
function parseClassNames(raw: unknown): Record<string, string> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const names: Record<string, string> = {};
  for (const [classId, name] of Object.entries(raw).slice(0, MAX_GROUPS)) {
    if (!classId || classId.length > 1500 || typeof name !== 'string') continue;
    const trimmed = name.trim().slice(0, MAX_CLASS_NAME);
    if (trimmed) names[classId] = trimmed;
  }
  return names;
}

const stringList = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((s): s is string => typeof s === 'string' && s.length > 0)
    : [];

function parseDeleteIds(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new HttpsError(
      'invalid-argument',
      'deleteGroupIds must be an array.'
    );
  }
  const ids = Array.from(new Set(stringList(raw)));
  if (ids.length > MAX_GROUPS) {
    throw new HttpsError(
      'invalid-argument',
      `deleteGroupIds exceeds the max of ${MAX_GROUPS}.`
    );
  }
  if (!ids.every(isDocumentId)) {
    throw new HttpsError(
      'invalid-argument',
      'deleteGroupIds has an id that is not a document id.'
    );
  }
  return ids;
}

function parseGroups(
  raw: unknown,
  allowEmpty: boolean
): CommitProjectGroupEntry[] {
  if (!Array.isArray(raw)) {
    throw new HttpsError('invalid-argument', 'groups must be an array.');
  }
  if (raw.length === 0 && !allowEmpty) {
    throw new HttpsError('invalid-argument', 'groups must not be empty.');
  }
  if (raw.length > MAX_GROUPS) {
    throw new HttpsError(
      'invalid-argument',
      `groups exceeds the max of ${MAX_GROUPS}.`
    );
  }

  return raw.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new HttpsError(
        'invalid-argument',
        `groups[${index}] is not an object.`
      );
    }
    const e = entry as Record<string, unknown>;
    const id = asString(e.id);
    const name = asString(e.name);
    const classId = asString(e.classId);
    if (!id || !name || !classId) {
      throw new HttpsError(
        'invalid-argument',
        `groups[${index}] needs id, name and classId.`
      );
    }
    if (!isDocumentId(id)) {
      throw new HttpsError(
        'invalid-argument',
        `groups[${index}] has an id that is not a document id.`
      );
    }
    const sourcedIds = stringList(e.classLinkSourcedIds);
    const keepMemberUids = Array.from(new Set(stringList(e.keepMemberUids)));
    const testEmails = Array.isArray(e.testEmails)
      ? e.testEmails
          .filter(
            (s): s is string =>
              typeof s === 'string' && s.includes('@') && s.length <= 320
          )
          .map((s) => s.trim().toLowerCase())
      : [];
    if (
      sourcedIds.length + testEmails.length + keepMemberUids.length >
      MAX_MEMBERS_PER_GROUP
    ) {
      throw new HttpsError(
        'invalid-argument',
        `groups[${index}] exceeds ${MAX_MEMBERS_PER_GROUP} members.`
      );
    }
    const color = asColor(e.color);
    return {
      id,
      name,
      classId,
      order: typeof e.order === 'number' ? e.order : index,
      ...(color ? { color } : {}),
      classLinkSourcedIds: Array.from(new Set(sourcedIds)),
      testEmails: Array.from(new Set(testEmails)),
      keepMemberUids,
    };
  });
}

/**
 * Test-class emails the caller may place, keyed by test class id. Same gate as
 * assignment targeting: roster docs are client-writable, so a forged
 * `testClassId` must not reach test students the caller does not administer.
 */
async function allowedTestEmails(
  db: admin.firestore.Firestore,
  callerEmail: string,
  requested: string[]
): Promise<Map<string, Set<string>>> {
  const allowed = new Map<string, Set<string>>();
  const classIds = Array.from(new Set(requested)).filter(isDocumentId);
  if (classIds.length === 0 || !callerEmail) return allowed;
  const domain = normalizeEmailDomain(callerEmail);
  const orgId = domain ? await resolveOrgIdForDomain(db, domain) : null;
  if (!orgId || !(await isTestClassAuthority(db, callerEmail, orgId))) {
    return allowed;
  }
  const snaps = await Promise.all(
    classIds.map((id) =>
      db.doc(`organizations/${orgId}/testClasses/${id}`).get()
    )
  );
  snaps.forEach((snap, i) => {
    if (!snap.exists) return;
    const raw: unknown = snap.get('memberEmails');
    const members: unknown[] = Array.isArray(raw) ? raw : [];
    allowed.set(
      classIds[i],
      new Set(
        members
          .filter((m): m is string => typeof m === 'string')
          .map((m) => m.toLowerCase())
      )
    );
  });
  return allowed;
}

interface TaughtRoster {
  taught: ReadonlySet<string>;
  /** Enrolled sourcedIds for each taught class that was read. */
  enrolled: Map<string, ReadonlySet<string>>;
}

/**
 * ClassLink classes the caller teaches, with the enrollment of those `pick` names.
 * Throws unless the caller is a verified non-student teacher.
 */
async function loadTaughtRoster(
  token: AiCallerToken,
  pick: (taught: ReadonlySet<string>) => string[]
): Promise<TaughtRoster> {
  const email = asString(token.email);
  const domain = normalizeEmailDomain(email.toLowerCase()) ?? '';
  if (!isTeacherShapedToken(token) || domain.startsWith('@students.')) {
    throw new HttpsError('permission-denied', 'Teacher account required.');
  }
  const creds = {
    classlinkClientId: CLASSLINK_CLIENT_ID.value(),
    classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
    tenantUrl: CLASSLINK_TENANT_URL.value(),
  };
  // Group payloads are client-written, so ClassLink decides which students the caller may place.
  const started = Date.now();
  const enrolled = new Map<string, ReadonlySet<string>>();
  const taught = await loadTeacherClassIds(email, creds);
  if (!taught) return { taught: new Set(), enrolled };
  // Never place against part of the caller's classes: past the ceiling the commit fails.
  if (taught.size > MAX_TAUGHT_CLASSES) {
    throw new HttpsError('unavailable', 'Roster service unavailable.');
  }
  const classIds = [...new Set(pick(taught))].filter((id) => taught.has(id));
  for (let i = 0; i < classIds.length; i += 10) {
    if (Date.now() - started > CLASSLINK_TOTAL_BUDGET_MS) {
      throw new HttpsError('unavailable', 'Roster service unavailable.');
    }
    const batch = classIds.slice(i, i + 10);
    const lists = await Promise.all(
      batch.map((classId) => loadClassStudentIds(classId, creds, started))
    );
    lists.forEach((list, j) => enrolled.set(batch[j], new Set(list)));
  }
  return { taught, enrolled };
}

const isLocalClass = (classId: string): boolean => classId.startsWith('local:');

/** Teacher-only. Writes the groups it was handed and deletes only the ids named in `deleteGroupIds` (D9). */
export const commitProjectGroupsV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
    secrets: [
      STUDENT_PSEUDONYM_HMAC_SECRET,
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    if (request.auth.token.studentRole === true) {
      throw new HttpsError('permission-denied', 'Teacher role required.');
    }

    const rawData = (request.data ?? {}) as {
      runId?: unknown;
      groups?: unknown;
      deleteGroupIds?: unknown;
      classNames?: unknown;
    };
    const runId = asString(rawData.runId);
    if (!runId) {
      throw new HttpsError('invalid-argument', 'runId is required.');
    }
    if (!isDocumentId(runId)) {
      throw new HttpsError('invalid-argument', 'runId is not a document id.');
    }
    const deleteGroupIds = parseDeleteIds(rawData.deleteGroupIds);
    const incomingClassNames = parseClassNames(rawData.classNames);
    const groups = parseGroups(rawData.groups, deleteGroupIds.length > 0);
    if (groups.some((g) => deleteGroupIds.includes(g.id))) {
      throw new HttpsError(
        'invalid-argument',
        'A group cannot be both written and deleted.'
      );
    }

    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmacSecret) {
      throw new HttpsError('internal', 'Server configuration missing.');
    }

    const db = admin.firestore();
    const runRef = db.collection('project_runs').doc(runId);
    const runSnap = await runRef.get();
    if (!runSnap.exists) {
      throw new HttpsError('not-found', 'Project run not found.');
    }
    if (runSnap.data()?.teacherUid !== request.auth.uid) {
      throw new HttpsError('permission-denied', 'Not your project run.');
    }

    const stepStates: Record<string, string> = {};
    for (const step of (runSnap.data()?.steps ?? []) as { id?: unknown }[]) {
      const stepId = asString(step?.id);
      if (stepId) stepStates[stepId] = 'notStarted';
    }

    const now = Date.now();
    const existing =
      groups.length > 0
        ? await db.getAll(
            ...groups.map((g) => runRef.collection('groups').doc(g.id))
          )
        : [];
    const alreadyTracked = new Set(
      existing.filter((snap) => snap.exists).map((snap) => snap.id)
    );
    const storedMembers = new Map(
      existing
        .filter((snap) => snap.exists)
        .map((snap) => [snap.id, new Set(stringList(snap.data()?.memberUids))])
    );
    const storedClass = new Map(
      existing
        .filter((snap) => snap.exists)
        .map((snap) => [snap.id, asString(snap.data()?.classId)])
    );
    // Only the run's own classIds were vetted; a stored group's classId is client-creatable.
    const vettedClassIds = new Set(stringList(runSnap.data()?.classIds));
    const isVetted = (classId: string) =>
      isLocalClass(classId) || vettedClassIds.has(classId);
    // A new, re-classed or unvetted group must name a class the caller teaches; local rosters have no sign-in.
    const placesClass = (g: CommitProjectGroupEntry) =>
      !isLocalClass(g.classId) &&
      (storedClass.get(g.id) !== g.classId || !isVetted(g.classId));

    const written = new Map(groups.map((g) => [g.id, g.classId]));
    const deleted = new Set(deleteGroupIds);
    const storedGroups = await runRef
      .collection('groups')
      .select('classId')
      .get();
    const untouchedClassIds = storedGroups.docs
      .filter((snap) => !deleted.has(snap.id) && !written.has(snap.id))
      .map((snap) => asString(snap.get('classId')))
      .filter(Boolean);

    const testMembers = await allowedTestEmails(
      db,
      asString(request.auth.token.email).toLowerCase(),
      groups
        .filter((g) => g.testEmails.length > 0 || placesClass(g))
        .map((g) => g.classId)
    );
    const needsClassLink = groups.some(
      (g) =>
        g.classLinkSourcedIds.length > 0 ||
        (placesClass(g) && !testMembers.has(g.classId))
    );
    const roster: TaughtRoster = needsClassLink
      ? await loadTaughtRoster(request.auth.token, (taught) =>
          groups.some(
            (g) => isLocalClass(g.classId) && g.classLinkSourcedIds.length > 0
          )
            ? [...taught]
            : groups
                .filter((g) => g.classLinkSourcedIds.length > 0)
                .map((g) => g.classId)
        )
      : { taught: new Set(), enrolled: new Map() };
    for (const g of groups) {
      if (
        placesClass(g) &&
        !testMembers.has(g.classId) &&
        !roster.taught.has(g.classId)
      ) {
        throw new HttpsError(
          'permission-denied',
          'A group names a class you do not teach.'
        );
      }
    }
    // A local roster has no ClassLink class, so its students may come from any taught class.
    const anyTaught = new Set(
      [...roster.enrolled.values()].flatMap((ids) => [...ids])
    );
    const enrolledFor = (g: CommitProjectGroupEntry): ReadonlySet<string> =>
      isLocalClass(g.classId)
        ? anyTaught
        : (roster.enrolled.get(g.classId) ?? new Set());

    const batch = db.batch();
    let membersResolved = 0;

    for (const group of groups) {
      const inTestClass = testMembers.get(group.classId);
      const minted = [
        ...group.classLinkSourcedIds
          .filter((sourcedId) => enrolledFor(group).has(sourcedId))
          .map((sourcedId) =>
            computeStudentUid(sourcedId, hmacSecret, DEFAULT_CLASSLINK_ORG_ID)
          ),
        // Matches the uid studentLoginV1 mints for a test-class sign-in.
        ...group.testEmails
          .filter((email) => inTestClass?.has(email))
          .map((email) => computeTestStudentUid(email, hmacSecret)),
      ];
      // Never trust a client uid: a kept member must already be on this group.
      const stored = storedMembers.get(group.id);
      const kept = group.keepMemberUids.filter((uid) => stored?.has(uid));
      const memberUids = Array.from(new Set([...kept, ...minted]));
      membersResolved += minted.length;
      const ref = runRef.collection('groups').doc(group.id);
      if (alreadyTracked.has(group.id)) {
        // D10 — a membership edit moves who may edit, and nothing else.
        batch.update(ref, {
          name: group.name,
          classId: group.classId,
          memberUids,
          order: group.order,
          ...(group.color ? { color: group.color } : {}),
          updatedAt: now,
        });
      } else {
        batch.set(ref, {
          id: group.id,
          name: group.name,
          classId: group.classId,
          memberUids,
          order: group.order,
          ...(group.color ? { color: group.color } : {}),
          stepStates,
          updatedAt: now,
        });
      }
    }

    // D44 — classIds is exactly the classes that still have a group after this commit.
    const remaining = new Set<string>(written.values());
    // An untouched group in an unvetted class stays off the run until a commit names it.
    for (const classId of untouchedClassIds) {
      if (isVetted(classId)) remaining.add(classId);
    }
    const classIds = Array.from(remaining);

    // D43 — merge the new names over the stored ones, keeping only live classes.
    const storedNames: unknown = runSnap.data()?.classNames;
    const mergedNames = {
      ...parseClassNames(storedNames),
      ...incomingClassNames,
    };
    const classNames: Record<string, string> = {};
    for (const classId of classIds) {
      if (mergedNames[classId]) classNames[classId] = mergedNames[classId];
    }
    batch.update(runRef, { classIds, classNames, updatedAt: now });
    for (const groupId of deleteGroupIds) {
      batch.delete(runRef.collection('grades').doc(groupId));
    }

    await batch.commit();

    // Uploads already archived to the teacher's Drive stay there; the records go.
    for (const groupId of deleteGroupIds) {
      await db.recursiveDelete(runRef.collection('groups').doc(groupId));
      // Per-student override docs outlive the batch-deleted grade doc otherwise.
      await db.recursiveDelete(runRef.collection('grades').doc(groupId));
    }

    return {
      groupsDeleted: deleteGroupIds.length,
      groupsWritten: groups.length,
      groupsCreated: groups.length - alreadyTracked.size,
      membersResolved,
      classIds,
    };
  }
);
