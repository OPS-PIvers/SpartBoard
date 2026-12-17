// S16-S18, S20: Student versions on Quiz. Only these functions read or write `student_versions`.
import { needsPassword } from '../quizPasswordGate';
import {
  onCall,
  HttpsError,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import {
  ALLOWED_ORIGINS,
  computeStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from '../classlinkShared';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from '../secrets';
import { loadTaughtClassEnrollment } from '../studentIdentity';
import { assertViewAsAllowed, readViewAsClaim } from '../viewAsGuard';
import {
  STUDENT_VERSIONS_COLLECTION,
  STUDENT_VERSION_MAX_STIMULI,
  STUDENT_VERSION_MAX_TEXT,
  SUPPORT_STAFF_FEATURE_ID,
  pickStudentVersions,
  schoolYearOf,
  studentVersionId,
  studentVersionImageUrl,
  type StudentVersionContent,
  type StudentVersionDoc,
  type StudentVersionRow,
  type StudentVersionServed,
  type StudentVersionStimulus,
} from './shared.gen';
import {
  addLogEntry,
  assertSupportStaffFeature,
  loadStaffGrants,
} from './grants';
import { assignedInClass } from './caseload';
import { isForeignPointer } from '../pointerOwnership';
import {
  modificationLevelOf,
  modifiedTextFor,
  type ServedModificationLevel,
} from '../quizModificationLevels.gen';
import { IS_DEV_PROJECT } from '../devDriveWriteGuard';
import { OPERATOR_ORG_ID } from '../authz';

const MAX_STUDENTS_PER_SAVE = 40;
const MAX_PASSAGE = 8000;
const ID_RE = /^[\w-]{1,64}$/;
const DRIVE_ID_RE = /^[\w-]{10,200}$/;
const str = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** Validates editor content; throws on anything else so a bad payload never half-saves. */
export function sanitizeStudentVersionContent(
  raw: unknown
): StudentVersionContent {
  const bad = (why: string) => new HttpsError('invalid-argument', why);
  if (typeof raw !== 'object' || raw === null) throw bad('Missing content.');
  const r = raw as { text?: unknown; stimuli?: unknown };
  let text: string | null = null;
  if (r.text !== null && r.text !== undefined) {
    if (typeof r.text !== 'string') throw bad('Text must be a string.');
    const t = r.text.trim();
    if (t.length > STUDENT_VERSION_MAX_TEXT) throw bad('Text is too long.');
    text = t === '' ? null : t;
  }
  const list = r.stimuli ?? [];
  if (!Array.isArray(list) || list.length > STUDENT_VERSION_MAX_STIMULI) {
    throw bad('Too many stimuli.');
  }
  const seen = new Set<string>();
  const stimuli: StudentVersionStimulus[] = list.map((s: unknown) => {
    if (typeof s !== 'object' || s === null) throw bad('Bad stimulus.');
    const o = s as Record<string, unknown>;
    if (typeof o.id !== 'string' || !ID_RE.test(o.id) || seen.has(o.id)) {
      throw bad('Bad stimulus id.');
    }
    seen.add(o.id);
    if (o.type === 'image') {
      if (
        typeof o.driveFileId !== 'string' ||
        !DRIVE_ID_RE.test(o.driveFileId)
      ) {
        throw bad('Bad picture.');
      }
      return { id: o.id, type: 'image', driveFileId: o.driveFileId };
    }
    if (o.type === 'text') {
      const t = typeof o.text === 'string' ? o.text.trim() : '';
      if (!t || t.length > MAX_PASSAGE) throw bad('Bad passage.');
      return { id: o.id, type: 'text', text: t };
    }
    throw bad('Bad stimulus type.');
  });
  if (text === null && stimuli.length === 0) throw bad('Nothing to save.');
  return { text, stimuli };
}

/** A live stored version, or null for malformed or last-year docs. */
export function liveVersion(
  data: unknown,
  now: number
): StudentVersionDoc | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Partial<StudentVersionDoc>;
  if (
    !str(d.teacherUid) ||
    !str(d.quizId) ||
    !str(d.questionId) ||
    !str(d.studentSourcedId) ||
    !str(d.authorEmail) ||
    typeof d.updatedAt !== 'number' ||
    d.schoolYear !== schoolYearOf(now) ||
    !Array.isArray(d.stimuli)
  ) {
    return null;
  }
  return d as StudentVersionDoc;
}

/** S16: the versions one student gets, latest per question, with no author. */
export function servedFor(
  docs: readonly StudentVersionDoc[],
  studentSourcedId: string
): StudentVersionServed {
  const out: StudentVersionServed = {};
  const mine = docs.filter((d) => d.studentSourcedId === studentSourcedId);
  for (const d of pickStudentVersions(mine).values()) {
    out[d.questionId] = {
      text: d.text,
      stimuli: d.stimuli.map((s) =>
        s.type === 'image'
          ? {
              id: `sv_${d.questionId}_${s.id}`,
              type: 'image',
              url: studentVersionImageUrl(s.driveFileId ?? ''),
            }
          : {
              id: `sv_${d.questionId}_${s.id}`,
              type: 'text',
              url: '',
              text: s.text ?? '',
            }
      ),
    };
  }
  return out;
}

interface Caller {
  uid: string;
  email: string;
}

async function staffCaller(request: CallableRequest): Promise<Caller> {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const email = auth.token.email;
  // Students share the staff domain, so the role claim is what keeps them out.
  if (
    !email ||
    auth.token.studentRole === true ||
    auth.token.email_verified !== true
  ) {
    throw new HttpsError('permission-denied', 'Staff account required.');
  }
  const db = admin.firestore();
  await assertSupportStaffFeature(db, email, auth.uid);
  return { uid: auth.uid, email: email.trim().toLowerCase() };
}

const versionsCol = (db: Firestore) =>
  db.collection(STUDENT_VERSIONS_COLLECTION);

async function quizSessionIds(
  db: Firestore,
  teacherUid: string,
  quizId: string
): Promise<string[]> {
  const snap = await db
    .collection('users')
    .doc(teacherUid)
    .collection('quiz_assignments')
    .where('quizId', '==', quizId)
    .get();
  return snap.docs.map((d) => d.id);
}

/** Students ClassLink enrolls in the teacher's class now, or null when ClassLink no longer lists that teacher on it. */
export type ClassEnrollment = (
  teacherUid: string,
  classlinkClassId: string
) => Promise<Set<string> | null>;

/** What the Class and assignment checks read; production passes every field. */
export interface VersionDeps {
  enrollment?: ClassEnrollment;
  /** A student's pseudonym uid, to read their pointer (a skip removes the quiz). */
  studentUid?: (studentSourcedId: string) => string;
  /** Trust any roster testClassId; otherwise it must name a real mock class doc. */
  mockClasses?: boolean;
}

/** A roster testClassId counts only on dev or when the mock class doc exists (as classStillTaught). */
async function mockClassReal(
  db: Firestore,
  classId: string,
  deps: VersionDeps
): Promise<boolean> {
  if (deps.mockClasses ?? IS_DEV_PROJECT) return true;
  return (
    await db
      .doc(`organizations/${OPERATOR_ORG_ID}/testClasses/${classId}`)
      .get()
  ).exists;
}

/** The quiz is in the teacher's library or one of their assignments. */
async function assertTeacherQuiz(
  db: Firestore,
  teacherUid: string,
  quizId: string
): Promise<void> {
  const quiz = await db.doc(`users/${teacherUid}/quizzes/${quizId}`).get();
  if (quiz.exists) return;
  if ((await quizSessionIds(db, teacherUid, quizId)).length > 0) return;
  throw new HttpsError('permission-denied', 'Not your quiz.');
}

/** The teacher owns a ClassLink (or real mock) roster for this Class, and ClassLink enrolls every named student. */
async function assertTeacherClass(
  db: Firestore,
  teacherUid: string,
  classlinkClassId: string,
  students: readonly string[],
  deps: VersionDeps
): Promise<void> {
  const denied = () => new HttpsError('permission-denied', 'Not your Class.');
  const rosters = db.collection('users').doc(teacherUid).collection('rosters');
  const [a, b] = await Promise.all([
    rosters.where('classlinkClassId', '==', classlinkClassId).limit(1).get(),
    rosters.where('testClassId', '==', classlinkClassId).limit(1).get(),
  ]);
  if (!b.empty && (await mockClassReal(db, classlinkClassId, deps))) return;
  if (a.empty) throw denied();
  if (!deps.enrollment) return;
  const enrolled = await deps.enrollment(teacherUid, classlinkClassId);
  if (!enrolled) throw denied();
  if (!students.every((s) => enrolled.has(s))) {
    throw new HttpsError('permission-denied', 'Not in this Class.');
  }
}

/** Staff (S3, S4): their live-grant students in this Class whom a run of this quiz reaches, by Caseload's assignedInClass rule. */
async function staffStudentsForQuiz(
  db: Firestore,
  staffEmail: string,
  teacherUid: string,
  classlinkClassId: string,
  quizId: string,
  now: number,
  deps: VersionDeps
): Promise<Set<string>> {
  const denied = () =>
    new HttpsError('permission-denied', 'Not attached to this Class.');
  const all = (await loadStaffGrants(db, staffEmail, now)).filter(
    (g) =>
      g.teacherUid === teacherUid && g.classlinkClassId === classlinkClassId
  );
  if (all.length === 0) throw denied();
  const rosterSnaps = await db.getAll(
    ...[...new Set(all.map((g) => g.rosterId))].map((id) =>
      db.collection('users').doc(teacherUid).collection('rosters').doc(id)
    )
  );
  const mockOk =
    rosterSnaps.some(
      (r) => r.exists && r.get('testClassId') === classlinkClassId
    ) && (await mockClassReal(db, classlinkClassId, deps));
  const liveRosters = rosterSnaps.filter(
    (r) =>
      r.exists &&
      (r.get('classlinkClassId') === classlinkClassId ||
        (mockOk && r.get('testClassId') === classlinkClassId))
  );
  const grants = all.filter((g) =>
    liveRosters.some((r) => r.id === g.rosterId)
  );
  if (grants.length === 0) throw denied();
  const isClassLink = liveRosters.some(
    (r) => r.get('classlinkClassId') === classlinkClassId
  );
  let enrolled: Set<string> | null = null;
  if (isClassLink && deps.enrollment) {
    enrolled = await deps.enrollment(teacherUid, classlinkClassId);
    if (!enrolled) throw denied();
  }
  const ids = await quizSessionIds(db, teacherUid, quizId);
  const sessions = (
    ids.length
      ? await db.getAll(
          ...ids.map((id) => db.collection('quiz_sessions').doc(id))
        )
      : []
  ).filter((sess) => sess.get('teacherUid') === teacherUid);
  // S4: a student counts when one run reaches them in this Class (Caseload's rule, skips included).
  const assigned = new Set<string>();
  await Promise.all(
    grants.flatMap((g) =>
      sessions.map(async (sess) => {
        const pointer = deps.studentUid
          ? (
              await db
                .doc(
                  `student_assignments/${deps.studentUid(g.studentSourcedId)}/items/${sess.id}`
                )
                .get()
            ).data()
          : undefined;
        if (assignedInClass('quiz', sess.id, sess.data() ?? {}, pointer, g)) {
          assigned.add(g.studentSourcedId);
        }
      })
    )
  );
  if (assigned.size === 0) {
    throw new HttpsError(
      'permission-denied',
      'This quiz is not assigned to your students.'
    );
  }
  return new Set([...assigned].filter((sid) => !enrolled || enrolled.has(sid)));
}

/** Marks the teacher's sessions of this quiz so their students ask for Student versions. */
async function markSessions(db: Firestore, teacherUid: string, quizId: string) {
  const ids = await quizSessionIds(db, teacherUid, quizId);
  if (ids.length === 0) return;
  const snaps = await db.getAll(
    ...ids.map((id) => db.collection('quiz_sessions').doc(id))
  );
  // Never recreate a deleted session, and skip ones already marked.
  const todo = snaps.filter(
    (s) => s.exists && s.get('hasStudentVersions') !== true
  );
  for (let i = 0; i < todo.length; i += 400) {
    const batch = db.batch();
    for (const snap of todo.slice(i, i + 400)) {
      batch.update(snap.ref, { hasStudentVersions: true });
    }
    await batch.commit();
  }
}

function parseIds(raw: unknown, field: string): string[] {
  if (
    !Array.isArray(raw) ||
    raw.length === 0 ||
    raw.length > MAX_STUDENTS_PER_SAVE
  ) {
    throw new HttpsError('invalid-argument', `Bad ${field}.`);
  }
  const out = [...new Set(raw)];
  if (
    !out.every(
      (s): s is string => typeof s === 'string' && s !== '' && s.length < 300
    )
  ) {
    throw new HttpsError('invalid-argument', `Bad ${field}.`);
  }
  return out;
}

function needStr(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || raw === '' || raw.length > 300) {
    throw new HttpsError('invalid-argument', `Bad ${field}.`);
  }
  return raw;
}

/** Docs of the same author, question and student under another id (saved before the id carried the teacher). */
async function sameKeyRefs(
  db: Firestore,
  teacherUid: string,
  quizId: string,
  questionId: string,
  studentSourcedIds: ReadonlySet<string>,
  authorEmail: string,
  keepId?: string
) {
  const snap = await versionsCol(db)
    .where('teacherUid', '==', teacherUid)
    .where('quizId', '==', quizId)
    .get();
  return snap.docs.filter(
    (d) =>
      d.id !== keepId &&
      d.get('questionId') === questionId &&
      d.get('authorEmail') === authorEmail &&
      studentSourcedIds.has(d.get('studentSourcedId') as string)
  );
}

export async function handleSaveStudentVersion(
  db: Firestore,
  caller: Caller,
  data: Record<string, unknown>,
  now: number,
  deps: VersionDeps = {}
): Promise<{ saved: number }> {
  const teacherUid = needStr(data.teacherUid, 'teacherUid');
  const classlinkClassId = needStr(data.classlinkClassId, 'classlinkClassId');
  const quizId = needStr(data.quizId, 'quizId');
  const questionId = needStr(data.questionId, 'questionId');
  const students = parseIds(data.studentSourcedIds, 'studentSourcedIds');
  const content = sanitizeStudentVersionContent(data.content);
  if (caller.uid === teacherUid) {
    await assertTeacherQuiz(db, teacherUid, quizId);
    await assertTeacherClass(db, teacherUid, classlinkClassId, students, deps);
  } else {
    const attached = await staffStudentsForQuiz(
      db,
      caller.email,
      teacherUid,
      classlinkClassId,
      quizId,
      now,
      deps
    );
    if (!students.every((s) => attached.has(s))) {
      throw new HttpsError(
        'permission-denied',
        'Not attached to this student.'
      );
    }
  }
  const batch = db.batch();
  const old = await sameKeyRefs(
    db,
    teacherUid,
    quizId,
    questionId,
    new Set(students),
    caller.email
  );
  for (const sid of students) {
    const id = studentVersionId(
      teacherUid,
      quizId,
      questionId,
      sid,
      caller.email
    );
    for (const d of old) {
      if (d.id !== id && d.get('studentSourcedId') === sid) batch.delete(d.ref);
    }
    const doc: StudentVersionDoc = {
      ...content,
      teacherUid,
      quizId,
      questionId,
      studentSourcedId: sid,
      classlinkClassId,
      authorEmail: caller.email,
      updatedAt: now,
      schoolYear: schoolYearOf(now),
    };
    batch.set(versionsCol(db).doc(id), doc);
    addLogEntry(db, batch, {
      action: 'student-version-saved',
      actorEmail: caller.email,
      at: now,
      staffEmail: caller.uid === teacherUid ? null : caller.email,
      teacherUid,
      classlinkClassId,
      studentSourcedId: sid,
      detail: { quizId, questionId },
    });
  }
  await batch.commit();
  await markSessions(db, teacherUid, quizId);
  return { saved: students.length };
}

export async function handleRemoveStudentVersion(
  db: Firestore,
  caller: Caller,
  data: Record<string, unknown>,
  now: number
): Promise<{ removed: boolean }> {
  const id = needStr(data.versionId, 'versionId');
  const ref = versionsCol(db).doc(id);
  const snap = await ref.get();
  const v = liveVersion(snap.data(), now);
  if (!v) return { removed: false };
  // S17: the teacher removes any version on their quiz; staff remove their own.
  if (v.teacherUid !== caller.uid && v.authorEmail !== caller.email) {
    throw new HttpsError('permission-denied', 'Not yours to remove.');
  }
  const batch = db.batch();
  batch.delete(ref);
  const twins = await sameKeyRefs(
    db,
    v.teacherUid,
    v.quizId,
    v.questionId,
    new Set([v.studentSourcedId]),
    v.authorEmail,
    id
  );
  for (const d of twins) batch.delete(d.ref);
  addLogEntry(db, batch, {
    action: 'student-version-removed',
    actorEmail: caller.email,
    at: now,
    staffEmail:
      v.teacherUid === caller.uid
        ? v.authorEmail === caller.email
          ? null
          : v.authorEmail
        : caller.email,
    teacherUid: v.teacherUid,
    classlinkClassId: v.classlinkClassId,
    studentSourcedId: v.studentSourcedId,
    detail: { quizId: v.quizId, questionId: v.questionId },
  });
  await batch.commit();
  return { removed: true };
}

/** S17: the teacher puts an older saved version back in use; it becomes the latest. */
export async function handleChooseStudentVersion(
  db: Firestore,
  caller: Caller,
  data: Record<string, unknown>,
  now: number
): Promise<{ chosen: boolean }> {
  const ref = versionsCol(db).doc(needStr(data.versionId, 'versionId'));
  const v = liveVersion((await ref.get()).data(), now);
  if (!v) return { chosen: false };
  if (v.teacherUid !== caller.uid) {
    throw new HttpsError('permission-denied', 'Only the teacher can choose.');
  }
  const batch = db.batch();
  batch.update(ref, { updatedAt: now });
  addLogEntry(db, batch, {
    action: 'student-version-chosen',
    actorEmail: caller.email,
    at: now,
    staffEmail: v.authorEmail === caller.email ? null : v.authorEmail,
    teacherUid: v.teacherUid,
    classlinkClassId: v.classlinkClassId,
    studentSourcedId: v.studentSourcedId,
    detail: { quizId: v.quizId, questionId: v.questionId },
  });
  await batch.commit();
  return { chosen: true };
}

export async function handleListStudentVersions(
  db: Firestore,
  caller: Caller,
  data: Record<string, unknown>,
  now: number,
  deps: VersionDeps = {}
): Promise<{ versions: StudentVersionRow[] }> {
  const teacherUid = needStr(data.teacherUid, 'teacherUid');
  const quizId = needStr(data.quizId, 'quizId');
  let visible: (sid: string) => boolean = () => true;
  if (caller.uid !== teacherUid) {
    const attached = await staffStudentsForQuiz(
      db,
      caller.email,
      teacherUid,
      needStr(data.classlinkClassId, 'classlinkClassId'),
      quizId,
      now,
      deps
    );
    visible = (sid) => attached.has(sid);
  }
  const snap = await versionsCol(db)
    .where('teacherUid', '==', teacherUid)
    .where('quizId', '==', quizId)
    .get();
  const docs: { id: string; v: StudentVersionDoc }[] = [];
  for (const d of snap.docs) {
    const v = liveVersion(d.data(), now);
    if (v && visible(v.studentSourcedId)) docs.push({ id: d.id, v });
  }
  const winners = new Set(pickStudentVersions(docs.map((d) => d.v)).values());
  return {
    versions: docs.map(({ id, v }) => ({
      id,
      questionId: v.questionId,
      studentSourcedId: v.studentSourcedId,
      classlinkClassId: v.classlinkClassId,
      authorEmail: v.authorEmail,
      updatedAt: v.updatedAt,
      text: v.text,
      stimuli: v.stimuli,
      inUse: winners.has(v),
    })),
  };
}

/** Question prompts (no key) of the copy frozen at assign time; staff need them to write a version. */
export type FrozenQuizQuestions = (
  teacherUid: string,
  sessionId: string,
  session: Record<string, unknown>
) => Promise<unknown[] | null>;

export async function handleStudentVersionQuestions(
  db: Firestore,
  caller: Caller,
  data: Record<string, unknown>,
  now: number,
  loadQuestions: FrozenQuizQuestions,
  deps: VersionDeps = {}
): Promise<{
  quizId: string;
  questions: StudentVersionQuestion[];
  level?: ServedModificationLevel;
}> {
  const teacherUid = needStr(data.teacherUid, 'teacherUid');
  const classlinkClassId = needStr(data.classlinkClassId, 'classlinkClassId');
  const sessionId = needStr(data.sessionId, 'sessionId');
  const studentSourcedId = str(data.studentSourcedId)
    ? data.studentSourcedId
    : null;
  const session: Record<string, unknown> | undefined = (
    await db.collection('quiz_sessions').doc(sessionId).get()
  ).data();
  const quizId: unknown = session?.quizId;
  if (!session || session.teacherUid !== teacherUid || !str(quizId)) {
    throw new HttpsError('not-found', 'Quiz not found.');
  }
  let reachable = true;
  if (caller.uid === teacherUid) {
    await assertTeacherClass(db, teacherUid, classlinkClassId, [], deps);
  } else {
    const students = await staffStudentsForQuiz(
      db,
      caller.email,
      teacherUid,
      classlinkClassId,
      quizId,
      now,
      deps
    );
    reachable = !studentSourcedId || students.has(studentSourcedId);
  }
  const raw = (await loadQuestions(teacherUid, sessionId, session)) ?? [];
  const questions: StudentVersionQuestion[] = [];
  for (const q of raw) {
    const r = q as Record<string, unknown> | null;
    if (r && str(r.id) && typeof r.text === 'string') {
      const level1 = modifiedTextFor(r, 1);
      const level2 = modifiedTextFor(r, 2);
      questions.push({
        id: r.id,
        text: r.text,
        ...(level1 || level2
          ? {
              levelText: {
                ...(level1 ? { 1: level1 } : {}),
                ...(level2 ? { 2: level2 } : {}),
              },
            }
          : {}),
      });
    }
  }
  if (!studentSourcedId || !reachable || !deps.studentUid) {
    return { quizId, questions };
  }
  // The student's Modified version, so a Student version is written over the wording they get.
  const pointer = (
    await db
      .doc(
        `student_assignments/${deps.studentUid(studentSourcedId)}/items/${sessionId}`
      )
      .get()
  ).data();
  const own =
    pointer && !isForeignPointer(pointer, { sessionId, teacherUid })
      ? pointer
      : undefined;
  return {
    quizId,
    questions,
    level: modificationLevelOf(own?.override as Record<string, unknown>),
  };
}

/** One question's prompt and each Modified version's wording (Level 2 with its fallback). */
export interface StudentVersionQuestion {
  id: string;
  text: string;
  levelText?: { 1?: string; 2?: string };
}

const servedDocId = (sessionId: string, uid: string) =>
  `served__${sessionId}__${uid}`;

/**
 * The calling student's versions for one session. S18: frozen at the first call after
 * they join, so work in progress never changes; versions saved after they joined are left out.
 */
export async function handleGetMyStudentVersions(
  db: Firestore,
  studentUid: string,
  sessionId: string,
  hmacSecret: string,
  now: number,
  /** Whether Support staff is still on for the quiz's teacher; off serves nothing. */
  featureOn: (teacherUid: string) => Promise<boolean>,
  /** View as previews a student; it reads but never freezes their set. */
  readOnly = false
): Promise<{ versions: StudentVersionServed }> {
  const servedRef = versionsCol(db).doc(servedDocId(sessionId, studentUid));
  const session = await db.collection('quiz_sessions').doc(sessionId).get();
  const teacherUid: unknown = session.get('teacherUid');
  const quizId: unknown = session.get('quizId');
  if (!str(teacherUid) || !str(quizId)) return { versions: {} };
  if (needsPassword(session.data() ?? {}, studentUid)) return { versions: {} };
  const [on, served, response] = await Promise.all([
    featureOn(teacherUid).catch(() => false),
    servedRef.get(),
    session.ref.collection('responses').doc(studentUid).get(),
  ]);
  if (!on) return { versions: {} };
  const joinedAt: unknown = response.get('joinedAt');
  const startedAt =
    response.exists && typeof joinedAt === 'number' ? joinedAt : null;
  const attempt: unknown = response.get('completedAttempts');
  const attemptNo = typeof attempt === 'number' ? attempt : 0;
  // A frozen set holds for one attempt; a reset or a new attempt is new work (S18).
  if (
    served.exists &&
    served.get('schoolYear') === schoolYearOf(now) &&
    served.get('joinedAt') === startedAt &&
    served.get('attempt') === attemptNo
  ) {
    return { versions: (served.get('versions') as StudentVersionServed) ?? {} };
  }
  // An attempt already under way when the first ask arrives keeps the class wording.
  const answers: unknown = response.get('answers');
  const underWay = Array.isArray(answers) && answers.length > 0;
  let versions: StudentVersionServed = {};
  if (!underWay) {
    const snap = await versionsCol(db)
      .where('teacherUid', '==', teacherUid)
      .where('quizId', '==', quizId)
      .get();
    const uidBySid = new Map<string, string>();
    const uidOf = (sid: string) => {
      let uid = uidBySid.get(sid);
      if (uid === undefined) {
        uid = computeStudentUid(sid, hmacSecret, DEFAULT_CLASSLINK_ORG_ID);
        uidBySid.set(sid, uid);
      }
      return uid;
    };
    const docs = snap.docs
      .map((d) => liveVersion(d.data(), now))
      .filter((v): v is StudentVersionDoc => v !== null)
      .filter((v) => startedAt === null || v.updatedAt <= startedAt)
      .filter((v) => uidOf(v.studentSourcedId) === studentUid);
    const sid = docs[0]?.studentSourcedId;
    versions = sid ? servedFor(docs, sid) : {};
  }
  if (response.exists && !readOnly) {
    await servedRef.set({
      servedFor: sessionId,
      studentUid,
      versions,
      joinedAt: startedAt,
      attempt: attemptNo,
      at: now,
      schoolYear: schoolYearOf(now),
    });
  }
  return { versions };
}

const callableOpts = {
  cors: ALLOWED_ORIGINS,
  memory: '256MiB' as const,
  invoker: 'public',
};
// The ClassLink class check can take several sequential requests.
const staffOpts = {
  ...callableOpts,
  timeoutSeconds: 120,
  secrets: [
    CLASSLINK_CLIENT_ID,
    CLASSLINK_CLIENT_SECRET,
    CLASSLINK_TENANT_URL,
    STUDENT_PSEUDONYM_HMAC_SECRET,
  ],
};

const liveEnrollment: ClassEnrollment = async (teacherUid, classId) => {
  const teacher = await admin.auth().getUser(teacherUid);
  if (!teacher.email) return null;
  return loadTaughtClassEnrollment(teacher.email, classId, {
    classlinkClientId: CLASSLINK_CLIENT_ID.value(),
    classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
    tenantUrl: CLASSLINK_TENANT_URL.value(),
  });
};

function liveDeps(): VersionDeps {
  const secret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
  if (!secret)
    throw new HttpsError('internal', 'Server configuration missing.');
  return {
    enrollment: liveEnrollment,
    studentUid: (sid) =>
      computeStudentUid(sid, secret, DEFAULT_CLASSLINK_ORG_ID),
  };
}

const FEATURE_CACHE_MS = 60_000;

/** Caches one teacher's answer briefly so a class joining at once shares one Auth lookup and flag check. */
export function cachePerTeacher(
  check: (teacherUid: string) => Promise<boolean>,
  now: () => number = Date.now
): (teacherUid: string) => Promise<boolean> {
  const seen = new Map<string, { at: number; on: Promise<boolean> }>();
  return (teacherUid) => {
    const hit = seen.get(teacherUid);
    if (hit && now() - hit.at < FEATURE_CACHE_MS) return hit.on;
    const on = check(teacherUid);
    seen.set(teacherUid, { at: now(), on });
    on.catch(() => {
      if (seen.get(teacherUid)?.on === on) seen.delete(teacherUid);
    });
    return on;
  };
}

const checkFeatureOn = async (teacherUid: string): Promise<boolean> => {
  const teacher = await admin
    .auth()
    .getUser(teacherUid)
    .catch((e: unknown) => {
      if ((e as { code?: string })?.code === 'auth/user-not-found') return null;
      throw e;
    });
  if (!teacher?.email) return false;
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  return isGlobalFeatureGranted(
    admin.firestore(),
    SUPPORT_STAFF_FEATURE_ID,
    teacher.email,
    teacherUid
  );
};

const liveFeatureOn = cachePerTeacher(checkFeatureOn);

const dataOf = (request: CallableRequest) =>
  (request.data ?? {}) as Record<string, unknown>;

// A saved version changes what a student is served, so View as needs it unlocked (outward).
export const saveStudentVersionV1 = onCall(staffOpts, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  const caller = await staffCaller(request);
  return handleSaveStudentVersion(
    admin.firestore(),
    caller,
    dataOf(request),
    Date.now(),
    liveDeps()
  );
});

export const removeStudentVersionV1 = onCall(callableOpts, async (request) => {
  await assertViewAsAllowed(request);
  const caller = await staffCaller(request);
  return handleRemoveStudentVersion(
    admin.firestore(),
    caller,
    dataOf(request),
    Date.now()
  );
});

// Choosing changes what a student is served, so View as needs it unlocked (outward).
export const chooseStudentVersionV1 = onCall(callableOpts, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  const caller = await staffCaller(request);
  return handleChooseStudentVersion(
    admin.firestore(),
    caller,
    dataOf(request),
    Date.now()
  );
});

export const listStudentVersionsV1 = onCall(staffOpts, async (request) => {
  await assertViewAsAllowed(request, { read: true });
  const caller = await staffCaller(request);
  return handleListStudentVersions(
    admin.firestore(),
    caller,
    dataOf(request),
    Date.now(),
    liveDeps()
  );
});

export const getStudentVersionQuestionsV1 = onCall(
  staffOpts,
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const caller = await staffCaller(request);
    const db = admin.firestore();
    const { frozenQuizQuestions } = await import('./caseloadCallables');
    return handleStudentVersionQuestions(
      db,
      caller,
      dataOf(request),
      Date.now(),
      (teacherUid, sessionId, session) =>
        frozenQuizQuestions(db, teacherUid, sessionId, session),
      liveDeps()
    );
  }
);

export const getMyStudentVersionsV1 = onCall(
  { ...callableOpts, secrets: [STUDENT_PSEUDONYM_HMAC_SECRET] },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const auth = request.auth;
    // Only ClassLink students have a pseudonym uid a version can be matched to.
    if (!auth || auth.token.studentRole !== true) return { versions: {} };
    const sessionId = needStr(
      (request.data as { sessionId?: unknown })?.sessionId,
      'sessionId'
    );
    const secret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!secret)
      throw new HttpsError('internal', 'Server configuration missing.');
    return handleGetMyStudentVersions(
      admin.firestore(),
      auth.uid,
      sessionId,
      secret,
      Date.now(),
      liveFeatureOn,
      readViewAsClaim(request) !== null
    );
  }
);

/** A new run of a quiz that already has Student versions gets the marker too. */
export const markStudentVersionSessionV1 = onDocumentCreated(
  { document: 'quiz_sessions/{sessionId}', memory: '256MiB' },
  async (event) => {
    const data = event.data?.data();
    if (!data || !str(data.teacherUid) || !str(data.quizId)) return;
    const db = admin.firestore();
    const hit = await versionsCol(db)
      .where('teacherUid', '==', data.teacherUid)
      .where('quizId', '==', data.quizId)
      .limit(1)
      .get();
    if (!hit.empty) {
      await event.data?.ref.set({ hasStudentVersions: true }, { merge: true });
    }
  }
);
