// Builds and writes `grade_index` rows from each activity's per-student docs (docs/plans/shipped/GRADEBOOK.md D10).
import { servedLevelOf } from '../quizModificationLevels.gen';
import type * as admin from '../firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import { withQuizSessionContent } from '../quizSessionContent';
import { GRADEBOOK_COLLECTIONS, isResourceSession } from '../gradebookCore';
import { servedFibAnswers as servedFibAnswersByLocale } from '../quizScoreOnSubmit';
import {
  assembleRow,
  keyQuestions,
  parseSessionMeta,
  legacyRowId,
  rowId,
  scoreCompletion,
  scoreMiniAppBest,
  scoreFlashcardProgress,
  scoreGuidedLearningResponse,
  scoreProjectMember,
  scoreQuizResponse,
  scoreVideoResponse,
  scoreWritingResponse,
  parseStepTargets,
  toMillis,
  type QuizContext,
  isReviewQuiz,
} from './gradeRowMath';
import { writingGradingMax } from '../writingResponseState';
import type { ClassStudents } from './projectMemberAuthority';
import { RosterUnavailableError } from './rosterUnavailable';
import {
  GRADE_INDEX_QUEUE,
  GRADE_INDEX_SETTINGS_PATH,
  SESSION_COLLECTION,
  __resetGradeIndexEnabledCache,
  isGradeIndexEnabled,
  markSessionDirty,
  sessionWriteMatters,
  stableStringify,
} from './gradeIndexQueue';
import type {
  IndexAttempt,
  IndexRow,
  GradeKind,
  RowScore,
  SessionMeta,
} from './types';
import { isForeignPointer } from '../pointerOwnership';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

export const GRADE_INDEX = GRADEBOOK_COLLECTIONS.index;
export {
  GRADE_INDEX_QUEUE,
  GRADE_INDEX_SETTINGS_PATH,
  SESSION_COLLECTION,
  __resetGradeIndexEnabledCache,
  isGradeIndexEnabled,
  markSessionDirty,
  sessionWriteMatters,
  stableStringify,
};

/** The per-student subcollection each kind keeps under its session. */
export const STUDENT_SUBCOLLECTION: Record<GradeKind, string> = {
  quiz: 'responses',
  'video-activity': 'responses',
  'guided-learning': 'responses',
  flashcards: 'progress',
  projects: 'grades',
  'mini-app': 'submissions',
  'activity-wall': 'submissions',
  writing: 'responses',
};

const asRecord = (v: unknown): Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Doc) : {};
const asString = (v: unknown): string => (typeof v === 'string' ? v : '');
const asStrings = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];

/** Everything needed to score any student of one session, loaded once. */
export interface SessionContext {
  kind: GradeKind;
  sessionId: string;
  session: Doc;
  meta: SessionMeta;
  score: (
    studentUid: string,
    perStudent: Doc,
    /** The per-student doc id (a quiz response key). */
    docId?: string
  ) => RowScore | null;
  /** Quiz sessions only: the key and per-student answer lookups. */
  quiz?: QuizContext;
}

const writingMaxPoints = (session: Doc): number | null =>
  writingGradingMax(session.grading);

/** A doc key the index can't tie to a stable student (anonymous PIN joins). */
const isPinKey = (docId: string): boolean => docId.startsWith('pin-');

export async function loadSessionContext(
  db: Firestore,
  kind: GradeKind,
  sessionId: string
): Promise<SessionContext | null> {
  const ref = db.collection(SESSION_COLLECTION[kind]).doc(sessionId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  let session = snap.data() ?? {};
  const teacherUid = asString(session.teacherUid);
  if (!teacherUid) return null;
  if (isResourceSession(kind, session)) return null;
  // Ungraded Writing has nothing to put in a column.
  if (kind === 'writing' && writingMaxPoints(session) === null) return null;

  if (kind === 'quiz') {
    session = await withQuizSessionContent(ref, session);
    const assignmentId = asString(session.assignmentId) || sessionId;
    const assignmentRef = db
      .collection('users')
      .doc(teacherUid)
      .collection('quiz_assignments')
      .doc(assignmentId);
    const [assignmentSnap, keySnap] = await Promise.all([
      assignmentRef.get(),
      assignmentRef.collection('key').doc('answers').get(),
    ]);
    const assignment = assignmentSnap.data() ?? {};
    if (isReviewQuiz(session, assignment)) return null;
    const ctx: QuizContext = {
      questions: keyQuestions(
        keySnap.data()?.questions,
        assignment.questionSnapshot,
        session.publicQuestions
      ),
      fibAnswersByStudent: (uid) => servedFibAnswersByLocale(assignment, uid),
      overrideQuestionIds: (uid) =>
        asStrings(
          asRecord(asRecord(assignment.overridesByStudentUid)[uid]).questionIds
        ),
      // Only a student-paced session shows the modified prompt.
      modificationLevel: (uid, response) =>
        session.sessionMode === 'student'
          ? servedLevelOf(
              response,
              asRecord(asRecord(assignment.overridesByStudentUid)[uid])
            )
          : 0,
      paperCopyBatchIds: new Set(asStrings(assignment.paperCopyBatchIds)),
    };
    const s = session;
    return {
      kind,
      sessionId,
      session: s,
      meta: parseSessionMeta(kind, sessionId, s, assignment),
      score: (_uid, response, docId) =>
        scoreQuizResponse(s, response, ctx, docId),
      quiz: ctx,
    };
  }

  if (kind === 'video-activity') {
    const keySnap = await ref.collection('key').doc('answers').get();
    const questions = keyQuestions(
      keySnap.data()?.questions ?? session.questions,
      [],
      session.publicQuestions
    );
    const s = session;
    return {
      kind,
      sessionId,
      session: s,
      meta: parseSessionMeta(kind, sessionId, s),
      score: (_uid, response) => scoreVideoResponse(s, response, questions),
    };
  }

  const s = session;
  const meta = parseSessionMeta(kind, sessionId, s);
  const stepTargets = parseStepTargets(
    kind === 'guided-learning'
      ? (
          await db
            .collection('users')
            .doc(teacherUid)
            .collection('guided_learning_assignments')
            .doc(sessionId)
            .get()
        ).data()?.stepTargets
      : undefined
  );
  const scorers: Record<
    Exclude<GradeKind, 'quiz' | 'video-activity'>,
    SessionContext['score']
  > = {
    'guided-learning': (_uid, response) =>
      scoreGuidedLearningResponse(s, response, stepTargets),
    // Study sets are not a column (D6); only check mode is scored.
    flashcards: (_uid, progress) =>
      s.kind === 'check' ? scoreFlashcardProgress(s, progress) : null,
    // Project rows are built from the group grade in `projectRows`.
    projects: () => null,
    'mini-app': (_uid, submission) => {
      const classId = meta.classIds.length === 1 ? meta.classIds[0] : null;
      return (
        (s.resultsVersion === 2
          ? scoreMiniAppBest(s, submission, classId)
          : null) ?? scoreCompletion(toMillis(submission.submittedAt), classId)
      );
    },
    'activity-wall': (_uid, submission) =>
      scoreCompletion(
        toMillis(submission.submittedAt),
        meta.classIds.length === 1 ? meta.classIds[0] : null
      ),
    writing: (_uid, response) =>
      scoreWritingResponse(writingMaxPoints(s), response),
  };
  return { kind, sessionId, session: s, meta, score: scorers[kind] };
}

/** The student a per-student doc belongs to; null for work the gradebook can't match. */
export function studentUidFor(
  kind: GradeKind,
  docId: string,
  data: Doc
): string | null {
  switch (kind) {
    case 'quiz':
    case 'video-activity':
      return hasNoStudentKey(kind, docId)
        ? null
        : asString(data.studentUid) || null;
    case 'guided-learning':
      return asString(data.pin) ? null : docId;
    case 'flashcards':
      return docId;
    case 'mini-app':
      return asString(data.studentUid) || null;
    case 'activity-wall':
      return data.isGuest === true ? null : asString(data.authorUid) || null;
    case 'writing':
      return docId;
    case 'projects':
      return null;
  }
}

/** PIN-keyed quiz and video docs never map to a student, whatever their data says. */
const hasNoStudentKey = (kind: GradeKind, docId: string): boolean =>
  (kind === 'quiz' || kind === 'video-activity') && isPinKey(docId);

interface TargetingInfo {
  assigned: boolean;
  pointerDueAt: number | null;
  pointerCloseAt: number | null;
}

/** D25: with individual targeting, only students holding a live pointer are assigned. */
async function targetingFor(
  db: Firestore,
  meta: SessionMeta,
  studentUid: string
): Promise<TargetingInfo> {
  const none = { pointerDueAt: null, pointerCloseAt: null };
  // A class-wide session saved with per-student windows still reads the pointer for its close.
  if (!meta.individualTargeting && !meta.studentWindows)
    return { assigned: true, ...none };
  const pointer = await db
    .collection('student_assignments')
    .doc(studentUid)
    .collection('items')
    .doc(meta.assignmentId)
    .get();
  const data = pointer.data();
  const live =
    pointer.exists &&
    !!data &&
    data.excluded !== true &&
    !isForeignPointer(data, {
      sessionId: meta.sessionId,
      teacherUid: meta.ownerUid,
    });
  if (!live || !data) return { assigned: !meta.individualTargeting, ...none };
  return {
    assigned: true,
    pointerDueAt: toMillis(data.dueAt),
    pointerCloseAt: meta.studentWindows ? toMillis(data.closeAt) : null,
  };
}

async function buildRow(
  db: Firestore,
  ctx: SessionContext,
  studentUid: string,
  score: RowScore,
  previous: Doc | undefined,
  now: number
): Promise<IndexRow> {
  const targeting = await targetingFor(db, ctx.meta, studentUid);
  return assembleRow({
    meta: ctx.meta,
    studentUid,
    score,
    previousAttempts: previousAttemptsOf(previous),
    previousCreatedAt:
      typeof previous?.createdAt === 'number' ? previous.createdAt : null,
    assigned: targeting.assigned,
    pointerDueAt: targeting.pointerDueAt,
    pointerCloseAt: targeting.pointerCloseAt,
    now,
  });
}

function previousAttemptsOf(data: Doc | undefined): IndexAttempt[] {
  const raw = data?.attempts;
  return Array.isArray(raw) ? (raw as IndexAttempt[]) : [];
}

function sameRow(row: IndexRow, previous: Doc | undefined): boolean {
  if (!previous) return false;
  const { updatedAt: _a, ...next } = row as unknown as Doc;
  const { updatedAt: _b, ...prev } = previous;
  void _a;
  void _b;
  return stableStringify(next) === stableStringify(prev);
}

/** The row to build on (undefined once a stale foreign one is retaken), or null when another live session holds this id. */
async function claimRow(
  db: Firestore,
  row: Pick<IndexRow, 'kind' | 'sessionId' | 'studentUid'>,
  current: Doc | undefined
): Promise<Doc | undefined | null> {
  if (!current) return undefined;
  const kind = asString(current.kind) || row.kind;
  const sessionId = asString(current.sessionId) || row.sessionId;
  if (kind === row.kind && sessionId === row.sessionId) return current;
  if (!(kind in SESSION_COLLECTION)) return undefined;
  const owner = asString(current.ownerUid);
  if (!owner) return undefined;
  const session = await db
    .collection(SESSION_COLLECTION[kind as GradeKind])
    .doc(sessionId)
    .get();
  if (!(session.exists && session.data()?.teacherUid === owner))
    return undefined;
  logger.warn('gradeIndex: row held by another session left alone', {
    kind: row.kind,
    sessionId: row.sessionId,
    heldByKind: kind,
    heldBySessionId: sessionId,
  });
  return null;
}

/** Docs `previousRow` read from a pre-kind id. */
const legacyDocs = new WeakSet<object>();

/** A pre-kind row of this same kind and session, which the kind-keyed row replaces. */
function ownLegacy(
  data: Doc | undefined,
  kind: GradeKind,
  sessionId: string
): Doc | undefined {
  return data &&
    (asString(data.kind) || 'quiz') === kind &&
    asString(data.sessionId) === sessionId
    ? data
    : undefined;
}

/** Write only when something besides `updatedAt` changed; the row is re-read and claimed in the same transaction. */
async function writeRow(
  db: Firestore,
  row: IndexRow,
  previous: Doc | undefined
): Promise<boolean> {
  // A pre-kind row still has to move to the kind-keyed id.
  if (!(previous && legacyDocs.has(previous)) && sameRow(row, previous))
    return false;
  const ref = db
    .collection(GRADE_INDEX)
    .doc(rowId(row.kind, row.sessionId, row.studentUid));
  const legacyRef = db
    .collection(GRADE_INDEX)
    .doc(legacyRowId(row.sessionId, row.studentUid));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.data();
    // A kind-keyed row only exists once its pre-kind row is gone.
    const stale = snap.exists
      ? undefined
      : ownLegacy((await tx.get(legacyRef)).data(), row.kind, row.sessionId);
    if (sameRow(row, current) && !stale) return false;
    if ((await claimRow(db, row, current)) === null) return false;
    tx.set(ref, row as unknown as Doc);
    if (stale) tx.delete(legacyRef);
    return true;
  });
}

/** Recompute write: a row a trigger rewrote after `startedAt` is newer than this snapshot, so it stays. */
async function writeRowIfNotNewer(
  db: Firestore,
  row: IndexRow,
  startedAt: number
): Promise<boolean> {
  const ref = db
    .collection(GRADE_INDEX)
    .doc(rowId(row.kind, row.sessionId, row.studentUid));
  const legacyRef = db
    .collection(GRADE_INDEX)
    .doc(legacyRowId(row.sessionId, row.studentUid));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.data();
    // A kind-keyed row only exists once its pre-kind row is gone.
    const stale = snap.exists
      ? undefined
      : ownLegacy((await tx.get(legacyRef)).data(), row.kind, row.sessionId);
    if (sameRow(row, current) && !stale) return false;
    if ((await claimRow(db, row, current)) === null) return false;
    if (typeof current?.updatedAt === 'number' && current.updatedAt > startedAt)
      return false;
    tx.set(ref, row as unknown as Doc);
    if (stale) tx.delete(legacyRef);
    return true;
  });
}

/** The per-student doc as it is now, so a late or repeated event can't write stale data. */
async function freshStudentDoc(
  db: Firestore,
  w: DocWrite
): Promise<Doc | undefined> {
  const snap = await db
    .collection(SESSION_COLLECTION[w.kind])
    .doc(w.sessionId)
    .collection(STUDENT_SUBCOLLECTION[w.kind])
    .doc(w.docId)
    .get();
  return snap.exists ? (snap.data() ?? undefined) : undefined;
}

async function deleteRow(
  db: Firestore,
  kind: GradeKind,
  sessionId: string,
  studentUid: string
): Promise<void> {
  const ref = db
    .collection(GRADE_INDEX)
    .doc(rowId(kind, sessionId, studentUid));
  const legacyRef = db
    .collection(GRADE_INDEX)
    .doc(legacyRowId(sessionId, studentUid));
  await db.runTransaction(async (tx) => {
    const [snap, legacy] = await Promise.all([tx.get(ref), tx.get(legacyRef)]);
    if (snap.exists) tx.delete(ref);
    if (ownLegacy(legacy.data(), kind, sessionId)) tx.delete(legacyRef);
  });
}

/** Activity Wall: one row per author from their earliest submission. */
async function wallSubmittedAt(
  db: Firestore,
  sessionId: string,
  authorUid: string
): Promise<number | null> {
  const snap = await db
    .collection(SESSION_COLLECTION['activity-wall'])
    .doc(sessionId)
    .collection('submissions')
    .where('authorUid', '==', authorUid)
    .get();
  const times = snap.docs
    .map((d) => toMillis(d.data().submittedAt))
    .filter((t): t is number => t !== null);
  if (snap.docs.length === 0) return null;
  return times.length > 0 ? Math.min(...times) : 0;
}

const ROSTER_CACHE_MS = 90_000;
const rosterCache = new Map<
  string,
  { at: number; students: Promise<ClassStudents> }
>();

export function __resetProjectRosterCache(): void {
  rosterCache.clear();
}

/** Looks each owner and class up once per 90 s, shared by the triggers and the recompute; a failed or empty lookup is not cached. */
export function defaultProjectMemberAuthority(
  db: Firestore
): ProjectMemberAuthority {
  return async (ownerUid, classId, memberUids) => {
    if (memberUids.length === 0) return new Set();
    const scope = classId.startsWith('local:') ? '' : classId;
    const key = `${ownerUid}\n${scope}`;
    const now = Date.now();
    let entry = rosterCache.get(key);
    if (!entry || now - entry.at > ROSTER_CACHE_MS) {
      const students = import('./projectMemberAuthority').then((m) =>
        m.loadClassStudentUids(db, ownerUid, scope)
      );
      entry = { at: now, students };
      rosterCache.set(key, entry);
      const stored = entry;
      void students.catch(() => {
        if (rosterCache.get(key) === stored) rosterCache.delete(key);
      });
    }
    const { uids, degraded } = await entry.students;
    if ((uids.size === 0 || degraded) && rosterCache.get(key) === entry)
      rosterCache.delete(key);
    const vouched = memberUids.filter((uid) => uids.has(uid));
    // A ClassLink outage leaves some members unchecked, so retry rather than treat them as unvouched.
    if (degraded && vouched.length < memberUids.length) throw degraded;
    return new Set(vouched);
  };
}

/** The uids among `memberUids` that the session owner may grade in `classId`. */
export type ProjectMemberAuthority = (
  ownerUid: string,
  classId: string,
  memberUids: string[]
) => Promise<Set<string>>;

/** Rows for every member of one project group; only members the owner's class roster vouches for get a row. */
async function projectRows(
  db: Firestore,
  ctx: SessionContext,
  groupId: string,
  grade: Doc | undefined,
  now: number,
  prevOf: (uid: string) => Promise<Doc | undefined | null>,
  authority: ProjectMemberAuthority
): Promise<{ upserts: IndexRow[]; memberUids: string[]; denied: string[] }> {
  const groupSnap = await db
    .collection(SESSION_COLLECTION.projects)
    .doc(ctx.sessionId)
    .collection('groups')
    .doc(groupId)
    .get();
  const group = groupSnap.data() ?? {};
  const memberUids = asStrings(group.memberUids);
  if (!grade) return { upserts: [], memberUids, denied: [] };
  // Per-member overrides live in their own docs; a legacy map on the grade is the fallback.
  const overrideSnap = await db
    .collection(SESSION_COLLECTION.projects)
    .doc(ctx.sessionId)
    .collection('grades')
    .doc(groupId)
    .collection('overrides')
    .get();
  const scored: Doc = {
    ...grade,
    overridesByUid: {
      ...asRecord(grade.overridesByUid),
      ...Object.fromEntries(overrideSnap.docs.map((d) => [d.id, d.data()])),
    },
  };
  const allowed = await authority(
    ctx.meta.ownerUid,
    asString(group.classId),
    memberUids
  );
  const denied = memberUids.filter((uid) => !allowed.has(uid));
  const upserts: IndexRow[] = [];
  for (const uid of memberUids) {
    if (!allowed.has(uid)) continue;
    const previous = await prevOf(uid);
    if (previous === null) continue;
    upserts.push(
      await buildRow(
        db,
        ctx,
        uid,
        scoreProjectMember(scored, group, uid),
        previous,
        now
      )
    );
  }
  return { upserts, memberUids, denied };
}

export interface DocWrite {
  kind: GradeKind;
  sessionId: string;
  docId: string;
  before: Doc | undefined;
  after: Doc | undefined;
}

/** Fields whose change can move a row; mid-attempt answer saves are skipped. */
const WATCHED: Record<GradeKind, string[]> = {
  quiz: [
    'status',
    'score',
    'grading',
    'resultsOverride',
    'completedAttempts',
    'submittedAt',
    'classId',
    'servedQuestionIds',
    'countedChoices',
    'turnIn',
  ],
  'video-activity': [
    'score',
    'grading',
    'completedAt',
    'completedAttempts',
    'resultsOverride',
    'classId',
    'turnIn',
  ],
  'guided-learning': [
    'score',
    'completedAt',
    'resultsOverride',
    'classId',
    'turnIn',
  ],
  flashcards: ['score', 'total', 'submittedAt', 'resultsOverride', 'classId'],
  projects: ['points', 'maxPoints', 'overridesByUid', 'released', 'gradedAt'],
  'mini-app': ['submittedAt', 'studentUid', 'best'],
  'activity-wall': ['submittedAt', 'authorUid'],
  writing: ['status', 'grade', 'turnedInAt', 'classId', 'startedAt'],
};

export function docWriteMatters(w: DocWrite): boolean {
  if (!w.before || !w.after) return true;
  const b = w.before;
  const a = w.after;
  if (
    WATCHED[w.kind].some((f) => stableStringify(b[f]) !== stableStringify(a[f]))
  )
    return true;
  // A completed quiz or video attempt can be regraded answer by answer.
  const done =
    w.kind === 'quiz'
      ? a.status === 'completed'
      : w.kind === 'video-activity'
        ? a.completedAt != null
        : false;
  return done && stableStringify(b.answers) !== stableStringify(a.answers);
}

/** The row at this id to build on: undefined if none or a stale foreign one, null if another kind's live session holds it. */
async function previousRow(
  db: Firestore,
  kind: GradeKind,
  sessionId: string,
  studentUid: string
): Promise<Doc | undefined | null> {
  const snap = await db
    .collection(GRADE_INDEX)
    .doc(rowId(kind, sessionId, studentUid))
    .get();
  if (!snap.exists) {
    // Carry a pre-kind row's attempts and createdAt into its replacement.
    const legacy = await db
      .collection(GRADE_INDEX)
      .doc(legacyRowId(sessionId, studentUid))
      .get();
    const own = ownLegacy(legacy.data(), kind, sessionId);
    if (own) legacyDocs.add(own);
    return own;
  }
  return claimRow(db, { kind, sessionId, studentUid }, snap.data());
}

/** Upserts or deletes the rows one per-student doc write affects. */
export async function applyDocWrite(
  db: Firestore,
  w: DocWrite,
  now = Date.now(),
  authority?: ProjectMemberAuthority
): Promise<number> {
  if (!docWriteMatters(w)) return 0;
  if (hasNoStudentKey(w.kind, w.docId)) return 0;
  const ctx = await loadSessionContext(db, w.kind, w.sessionId);
  if (!ctx) return 0;
  let writes = 0;
  const after = await freshStudentDoc(db, w);
  w = { ...w, after };

  if (w.kind === 'projects') {
    const { upserts, memberUids } = await projectRows(
      db,
      ctx,
      w.docId,
      w.after,
      now,
      (uid) => previousRow(db, 'projects', w.sessionId, uid),
      authority ?? defaultProjectMemberAuthority(db)
    );
    if (!w.after) {
      for (const uid of memberUids)
        await deleteRow(db, w.kind, w.sessionId, uid);
      return memberUids.length;
    }
    for (const row of upserts) {
      const prev = await previousRow(
        db,
        row.kind,
        row.sessionId,
        row.studentUid
      );
      if (prev === null) continue;
      if (await writeRow(db, row, prev)) writes++;
    }
    return writes;
  }

  const data = w.after ?? w.before ?? {};
  const studentUid = studentUidFor(w.kind, w.docId, data);
  if (!studentUid) return 0;
  const beforeUid = w.before ? studentUidFor(w.kind, w.docId, w.before) : null;
  if (beforeUid && beforeUid !== studentUid)
    await deleteRow(db, w.kind, w.sessionId, beforeUid);

  let score: RowScore | null;
  if (w.kind === 'activity-wall') {
    const at = await wallSubmittedAt(db, w.sessionId, studentUid);
    score = at === null ? null : ctx.score(studentUid, { submittedAt: at });
  } else {
    score = w.after ? ctx.score(studentUid, w.after, w.docId) : null;
  }
  if (!score) {
    await deleteRow(db, w.kind, w.sessionId, studentUid);
    return 1;
  }
  const prev = await previousRow(db, w.kind, w.sessionId, studentUid);
  if (prev === null) return 0;
  const row = await buildRow(db, ctx, studentUid, score, prev, now);
  return (await writeRow(db, row, prev)) ? 1 : 0;
}

/** Rebuilds every row of one session; rows whose work is gone are deleted. */
export async function recomputeSession(
  db: Firestore,
  kind: GradeKind,
  sessionId: string,
  now = Date.now(),
  authority?: ProjectMemberAuthority
): Promise<{ written: number; deleted: number }> {
  const existingSnap = await db
    .collection(GRADE_INDEX)
    .where('sessionId', '==', sessionId)
    .get();
  const existing = new Map(
    existingSnap.docs
      .filter((d) => (d.data().kind ?? kind) === kind)
      .map((d) => [d.id, d.data()])
  );
  const prevOf = (uid: string): Doc | undefined =>
    existing.get(rowId(kind, sessionId, uid)) ??
    existing.get(legacyRowId(sessionId, uid));
  const startedAt = now;
  const ctx = await loadSessionContext(db, kind, sessionId);
  const keep = new Set<string>();
  let written = 0;

  if (ctx) {
    const docs = await db
      .collection(SESSION_COLLECTION[kind])
      .doc(sessionId)
      .collection(STUDENT_SUBCOLLECTION[kind])
      .get();
    const rows: IndexRow[] = [];
    if (kind === 'projects') {
      const memberAuthority = authority ?? defaultProjectMemberAuthority(db);
      for (const d of docs.docs) {
        const { upserts, denied } = await projectRows(
          db,
          ctx,
          d.id,
          d.data(),
          now,
          (uid) => Promise.resolve(prevOf(uid)),
          memberAuthority
        );
        rows.push(...upserts);
        // A member the roster no longer vouches for gets no update, but their existing row is not dropped for that alone.
        for (const uid of denied) {
          for (const id of [
            rowId(kind, sessionId, uid),
            legacyRowId(sessionId, uid),
          ])
            if (existing.has(id)) keep.add(id);
        }
      }
    } else {
      const wallFirst = new Map<string, number>();
      for (const d of docs.docs) {
        const data = d.data();
        const uid = studentUidFor(kind, d.id, data);
        if (!uid) continue;
        if (kind === 'activity-wall') {
          const at = toMillis(data.submittedAt) ?? 0;
          wallFirst.set(uid, Math.min(wallFirst.get(uid) ?? at, at));
          continue;
        }
        const score = ctx.score(uid, data, d.id);
        if (!score) continue;
        rows.push(await buildRow(db, ctx, uid, score, prevOf(uid), now));
      }
      for (const [uid, at] of wallFirst) {
        const score = ctx.score(uid, { submittedAt: at });
        if (score)
          rows.push(await buildRow(db, ctx, uid, score, prevOf(uid), now));
      }
    }
    for (const row of rows) {
      const id = rowId(row.kind, row.sessionId, row.studentUid);
      keep.add(id);
      if (
        sameRow(row, existing.get(id)) &&
        !existing.has(legacyRowId(row.sessionId, row.studentUid))
      )
        continue;
      if (await writeRowIfNotNewer(db, row, startedAt)) written++;
    }
  }

  let deleted = 0;
  for (const id of existing.keys()) {
    if (keep.has(id)) continue;
    await db.collection(GRADE_INDEX).doc(id).delete();
    deleted++;
  }
  return { written, deleted };
}

export const RECOMPUTE_LIMIT = 200;
/** Stops taking new sessions well before the 540 s timeout; the rest wait for the next run. */
export const RECOMPUTE_BUDGET_MS = 420_000;

/** Roughly a day of outage; past this many retries the log escalates to an error. */
const ROSTER_UNAVAILABLE_ERROR_AFTER = 26;
const ROSTER_RETRY_BASE_MS = 5 * 60_000;
const ROSTER_RETRY_MAX_MS = 60 * 60_000;
/** A session that fails this many recomputes in a row is dropped (logged); a later change queues it afresh. */
export const MAX_RECOMPUTE_FAILURES = 12;

/** Drains the dirty queue; a session re-dirtied mid-run stays queued. */
export async function drainDirtySessions(
  db: Firestore,
  limit = RECOMPUTE_LIMIT
): Promise<{ recomputed: number; failed: number }> {
  const snap = await db
    .collection(GRADE_INDEX_QUEUE)
    .orderBy('dirtyAt', 'asc')
    .limit(limit)
    .get();
  let recomputed = 0;
  let failed = 0;
  const started = Date.now();
  for (const doc of snap.docs) {
    if (Date.now() - started > RECOMPUTE_BUDGET_MS) break;
    const data = doc.data();
    const kind = data.kind as GradeKind;
    if (!(kind in SESSION_COLLECTION)) {
      await doc.ref.delete();
      continue;
    }
    // An entry still backing off is not due yet.
    if (typeof data.retryAt === 'number' && data.retryAt > Date.now()) continue;
    // The attempt is recorded before the compute, so a run killed mid-compute still backs the entry off.
    const priorFailures = Number(data.failures) || 0;
    if (priorFailures >= MAX_RECOMPUTE_FAILURES) {
      // Failures are recorded at the claim, so a run killed mid-compute still reaches the cap.
      logger.error('gradeIndex: session recompute given up', {
        sessionId: asString(data.sessionId) || doc.id,
        kind,
        failures: priorFailures,
      });
      await doc.ref.delete();
      continue;
    }
    const attempt = priorFailures + 1;
    const claimedAt =
      Date.now() +
      Math.min(
        ROSTER_RETRY_BASE_MS * 2 ** Math.min(attempt - 1, 10),
        ROSTER_RETRY_MAX_MS
      );
    const claimed = await db.runTransaction(async (tx) => {
      const current = await tx.get(doc.ref);
      if (!current.exists || current.data()?.dirtyAt !== data.dirtyAt)
        return false;
      tx.update(doc.ref, {
        failures: attempt,
        retryAt: claimedAt,
        dirtyAt: claimedAt,
      });
      return true;
    });
    if (!claimed) continue;
    try {
      await recomputeSession(db, kind, asString(data.sessionId) || doc.id);
      recomputed++;
      await db.runTransaction(async (tx) => {
        const current = await tx.get(doc.ref);
        if (!current.exists) return;
        if (current.data()?.dirtyAt === claimedAt) tx.delete(doc.ref);
        // Re-dirtied mid-run: the compute succeeded, so drop the claim's failure backoff.
        else tx.update(doc.ref, { failures: 0, retryAt: Date.now() });
      });
    } catch (err) {
      failed++;
      if (err instanceof RosterUnavailableError) {
        // The roster service being down is not the session's fault: back off up to an hour, never drop it.
        const unavailable = (Number(data.unavailable) || 0) + 1;
        const log =
          unavailable > ROSTER_UNAVAILABLE_ERROR_AFTER
            ? logger.error
            : logger.warn;
        log('gradeIndex: class roster unavailable, session kept queued', {
          sessionId: asString(data.sessionId) || doc.id,
          kind,
          unavailable,
        });
        const retryAt =
          Date.now() +
          Math.min(
            ROSTER_RETRY_BASE_MS * 2 ** (unavailable - 1),
            ROSTER_RETRY_MAX_MS
          );
        await db.runTransaction(async (tx) => {
          const current = await tx.get(doc.ref);
          if (!current.exists || current.data()?.dirtyAt !== claimedAt) return;
          // dirtyAt moves to retryAt so newer work sorts ahead of the backed-off entry; a roster outage is not the session's failure.
          tx.update(doc.ref, {
            unavailable,
            retryAt,
            dirtyAt: retryAt,
            failures: priorFailures,
          });
        });
        continue;
      }
      const failures = attempt;
      logger.error('gradeIndex: session recompute failed', {
        sessionId: asString(data.sessionId) || doc.id,
        kind,
        failures,
        error: err instanceof Error ? err.message : String(err),
      });
      if (failures >= MAX_RECOMPUTE_FAILURES) {
        logger.error('gradeIndex: session recompute given up', {
          sessionId: asString(data.sessionId) || doc.id,
          kind,
          failures,
        });
        await db.runTransaction(async (tx) => {
          const current = await tx.get(doc.ref);
          if (!current.exists) return;
          // Re-dirtied mid-run: the new data gets its own tries.
          if (current.data()?.dirtyAt === claimedAt) tx.delete(doc.ref);
          else tx.update(doc.ref, { failures: 0 });
        });
        continue;
      }
      // Back off up to an hour and keep the entry until the cap.
      const retryAt =
        Date.now() +
        Math.min(
          ROSTER_RETRY_BASE_MS * 2 ** Math.min(failures - 1, 10),
          ROSTER_RETRY_MAX_MS
        );
      await db.runTransaction(async (tx) => {
        const current = await tx.get(doc.ref);
        if (!current.exists || current.data()?.dirtyAt !== claimedAt) return;
        // dirtyAt moves to retryAt so newer work sorts ahead of the backed-off entry.
        tx.update(doc.ref, { failures, retryAt, dirtyAt: retryAt });
      });
    }
  }
  return { recomputed, failed };
}
