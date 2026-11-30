// Caseload callables (SUPPORT_STAFF.md slice 2): signed-in district staff with the flag read their attached students' work.
import {
  onCall,
  HttpsError,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from '../secrets';
import { ALLOWED_ORIGINS, computeStudentUid } from '../classlinkShared';
import { assertViewAsAllowed } from '../viewAsGuard';
import { assertSupportStaffFeature } from './grants';
import { cachedTeacherClassIds, classStillTaught } from './classStillTaught';
import {
  buildCaseload,
  buildCaseloadWork,
  markSeen,
  parseWorkInput,
  type CaseloadKind,
  type ClassLive,
  type CaseloadStudent,
} from './caseload';

type Doc = Record<string, unknown>;

const SECRETS = [
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
];

/** Verified district staff with the `support-staff` flag; returns the lowercased email. */
async function assertCaller(
  db: admin.firestore.Firestore,
  request: CallableRequest
): Promise<string> {
  if (!request.auth)
    throw new HttpsError('unauthenticated', 'Sign in required.');
  const { isDistrictStaffToken } = await import('../districtStaff');
  if (!(await isDistrictStaffToken(db, request.auth.token))) {
    throw new HttpsError('permission-denied', 'Staff account required.');
  }
  const email = String(request.auth.token.email).trim().toLowerCase();
  await assertSupportStaffFeature(db, email, request.auth.uid);
  return email;
}

function hmacSecret(): string {
  const secret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
  if (!secret)
    throw new HttpsError('internal', 'Server configuration missing.');
  return secret;
}

/** Names from ClassLink at read time (mock-class students from their email); never stored. */
async function loadNames(ids: string[]): Promise<Map<string, CaseloadStudent>> {
  const out = new Map<string, CaseloadStudent>();
  const classlinkIds: string[] = [];
  for (const id of ids) {
    if (id.startsWith('test:')) {
      const local = id.slice(5).split('@')[0] ?? '';
      out.set(id, { sourcedId: id, givenName: local, familyName: '' });
    } else classlinkIds.push(id);
  }
  const tenantUrl = CLASSLINK_TENANT_URL.value();
  const classlinkClientId = CLASSLINK_CLIENT_ID.value();
  const classlinkClientSecret = CLASSLINK_CLIENT_SECRET.value();
  if (classlinkIds.length === 0 || !tenantUrl || !classlinkClientId) return out;
  const { fetchFormerStudents } = await import('../classlinkClassMembers');
  const found = await fetchFormerStudents(classlinkIds, {
    tenantUrl,
    classlinkClientId,
    classlinkClientSecret,
  });
  for (const s of found) {
    if (!s.sourcedId) continue;
    out.set(s.sourcedId, {
      sourcedId: s.sourcedId,
      givenName: s.givenName ?? '',
      familyName: s.familyName ?? '',
    });
  }
  return out;
}

async function teacherName(uid: string): Promise<string> {
  try {
    const user = await admin.auth().getUser(uid);
    return user.displayName || user.email?.split('@')[0] || '';
  } catch {
    return '';
  }
}

/** The quiz as frozen at assign time: PLC copy, then the frozen Drive file, then the session's own copy with its key. */
async function quizQuestions(
  db: admin.firestore.Firestore,
  teacherUid: string,
  sessionId: string,
  session: Doc
): Promise<unknown[] | null> {
  const assignmentId =
    typeof session.assignmentId === 'string' && session.assignmentId
      ? session.assignmentId
      : sessionId;
  const assignmentRef = db.doc(
    `users/${teacherUid}/quiz_assignments/${assignmentId}`
  );
  const assignment = (await assignmentRef.get()).data() ?? {};
  const syncGroupId =
    typeof session.syncGroupId === 'string' ? session.syncGroupId : '';
  if (syncGroupId) {
    const synced = await db.doc(`synced_quizzes/${syncGroupId}`).get();
    const qs: unknown = synced.get('questions');
    if (Array.isArray(qs) && qs.length > 0) return qs as unknown[];
  }
  const fileId = [
    assignment.frozenDriveFileId,
    assignment.resolvedDriveFileId,
    assignment.quizDriveFileId,
  ].find((v): v is string => typeof v === 'string' && v !== '');
  if (fileId) {
    try {
      const { driveTokenFor, readDriveJson } = await import('../mcp/drive');
      const file = (await readDriveJson(
        await driveTokenFor(teacherUid),
        fileId
      )) as Doc | null;
      const fromFile: unknown = file?.questions;
      if (Array.isArray(fromFile) && fromFile.length > 0)
        return fromFile as unknown[];
    } catch {
      // No stored Drive grant or the file is gone; fall back to the session copy.
    }
  }
  const { withQuizSessionContent } = await import('../quizSessionContent');
  const sessionRef = db.doc(`quiz_sessions/${sessionId}`);
  const full = await withQuizSessionContent(sessionRef, session);
  const publicQuestions = Array.isArray(full.publicQuestions)
    ? (full.publicQuestions as Doc[])
    : [];
  if (publicQuestions.length === 0) return null;
  const key = await assignmentRef.collection('key').doc('answers').get();
  const keyById = new Map(
    (Array.isArray(key.get('questions')) ? (key.get('questions') as Doc[]) : [])
      .filter((k) => typeof k?.id === 'string')
      .map((k) => [k.id as string, k])
  );
  return publicQuestions.map((q) => ({
    ...q,
    ...(keyById.get(q.id as string) ?? {}),
  }));
}

const teacherClassIds = cachedTeacherClassIds(async (email) => {
  const { loadTeacherClassIds } = await import('../studentIdentity');
  return loadTeacherClassIds(email, {
    classlinkClientId: CLASSLINK_CLIENT_ID.value(),
    classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
    tenantUrl: CLASSLINK_TENANT_URL.value(),
  });
});

/** Fails closed: a ClassLink outage hides the Class rather than serving a stale grant. */
function classLive(db: admin.firestore.Firestore): ClassLive {
  return async (group) => {
    try {
      return await classStillTaught(db, group, {
        teacherEmail: async (uid) =>
          (
            await admin
              .auth()
              .getUser(uid)
              .catch(() => null)
          )?.email ?? null,
        teacherClassIds,
      });
    } catch (err) {
      console.warn('[caseload] class check failed:', (err as Error).message);
      return false;
    }
  };
}

export const getCaseloadV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 120,
    maxInstances: 20,
    cors: ALLOWED_ORIGINS,
    secrets: SECRETS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const email = await assertCaller(db, request);
    const secret = hmacSecret();
    return buildCaseload(db, email, {
      now: Date.now(),
      classLive: classLive(db),
      studentUid: (sid) => computeStudentUid(sid, secret),
      names: loadNames,
      teacherName,
    });
  }
);

export const getCaseloadWorkV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 60,
    maxInstances: 20,
    cors: ALLOWED_ORIGINS,
    secrets: SECRETS,
    invoker: 'public',
  },
  async (request) => {
    const viewAs = await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const email = await assertCaller(db, request);
    const input = parseWorkInput(request.data);
    const secret = hmacSecret();
    const now = Date.now();
    const { loadSessionContext } = await import('../gradebook/gradeIndex');
    const result = await buildCaseloadWork(db, email, input, {
      now,
      classLive: classLive(db),
      studentUid: (sid) => computeStudentUid(sid, secret),
      quizQuestions: (teacherUid, sessionId, session) =>
        quizQuestions(db, teacherUid, sessionId, session),
      scorer: async (kind: CaseloadKind, sessionId: string) => {
        const ctx = await loadSessionContext(db, kind, sessionId).catch(
          () => null
        );
        return ctx ? (uid, doc, docId) => ctx.score(uid, doc, docId) : null;
      },
    });
    const opening = (request.data as { opening?: unknown } | null)?.opening;
    if (!viewAs && opening === true) {
      await markSeen(db, email, input, now).catch(() => undefined);
    }
    return result;
  }
);
