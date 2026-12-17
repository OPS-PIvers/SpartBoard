// Dev-only Sample data: mock ClassLink classes, student work on real assignments, Gradebook marks and targets.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { isLiveAdmin } from './authz';
import * as admin from './firebaseAdmin';
import { createHmac } from 'crypto';
import './functionsInit';
import { STUDENT_PSEUDONYM_HMAC_SECRET } from './secrets';
import { normalizeEmailDomain, resolveOrgIdForDomain } from './classlinkShared';
import { DEV_PROJECT_ID, currentProjectId } from './devSyncFromProd';
import {
  ASSIGNMENTS,
  CLASSES,
  MARKS,
  MOCK_STUDENT_EMAIL,
  MOCK_STUDENT_NAME,
  PREFIX,
  TARGETS,
  demoEmail,
  tag,
  type DemoAccommodation,
  type DemoAssignment,
  type DemoMark,
  type DemoTarget,
  type WorkState,
} from './devGradebookDemo/data';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  fillSession,
  type FillKeyQuestion,
  type FillKind,
  type FillResult,
} from './devGradebookDemo/studentWork';
import { SESSION_COLLECTION, recomputeSession } from './gradebook/gradeIndex';
import { computeAssignmentPseudonym } from './assignmentPseudonym';
import { writingGradingMax } from './writingResponseState';
import { projectRow } from './gradebook/gradeProjection';
import type { IndexRow } from './gradebook/types';

type Firestore = admin.firestore.Firestore;
type DocRef = admin.firestore.DocumentReference;
type DocSnap = admin.firestore.QueryDocumentSnapshot;
type Doc = Record<string, unknown>;

const SETTINGS_ID = `${PREFIX}settings`;
const PERIOD_SET_ID = `${PREFIX}periods`;
const DAY = 86_400_000;
const COLLECTION: Record<DemoAssignment['kind'], string> = {
  quiz: 'quiz_sessions',
  'video-activity': 'video_activity_sessions',
  'guided-learning': 'guided_learning_sessions',
  flashcards: 'flashcard_sessions',
  'mini-app': 'mini_app_sessions',
  writing: 'writing_assignment_sessions',
  'activity-wall': 'activity_wall_sessions',
};

// ── Deterministic randomness, so a rerun rewrites the same data ──────────

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

type Rand = () => number;

function rng(key: string): Rand {
  let a = hashSeed(key);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sleep = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

// Central time, so due dates land at 11:59 pm for the teacher.
function endOfDay(now: number, offsetDays: number): number {
  const d = new Date(now + offsetDays * DAY - 5 * 3_600_000);
  d.setUTCHours(23, 59, 0, 0);
  return d.getTime() + 5 * 3_600_000;
}

const ymd = (ms: number): string =>
  new Date(ms - 5 * 3_600_000).toISOString().slice(0, 10);

/** Same formula as computeTestStudentUid in classlinkShared.ts. */
export const demoStudentUid = (secret: string, email: string): string =>
  createHmac('sha256', secret)
    .update(`sid:test:${email.toLowerCase()}`)
    .digest('hex');

// ── Content builders ─────────────────────────────────────────────────────

/** A sample question in the library item's own shape; ids are stable so the server key matches the session. */
export interface SampleQuestion {
  id: string;
  type: 'MC' | 'free-response';
  text: string;
  correctAnswer: string;
  incorrectAnswers: string[];
  points: number;
  targets: DemoTarget[];
  timestamp?: number;
}

export function sampleQuestions(a: DemoAssignment): SampleQuestion[] {
  const all = a.questions ?? [];
  // A flashcard's wrong choices are three other cards' definitions.
  const others = (i: number): string[] =>
    [1, 2, 3].map((k) => all[(i + k) % all.length][1]);
  const qs: SampleQuestion[] = all.map(([text, correct, wrong, target], i) => ({
    id: `${a.key}-q${i + 1}`,
    type: 'MC',
    text,
    correctAnswer: correct,
    incorrectAnswers: a.kind === 'flashcards' ? others(i) : wrong,
    points: a.points ?? 1,
    targets: [tag(target)],
    ...(a.kind === 'video-activity' ? { timestamp: 30 + i * 45 } : {}),
  }));
  if (a.freeResponse) {
    qs.push({
      id: `${a.key}-fr`,
      type: 'free-response',
      text: a.freeResponse.text,
      correctAnswer: '',
      incorrectAnswers: [],
      points: a.freeResponse.points,
      targets: [tag(a.freeResponse.target)],
    });
  }
  return qs;
}

const fillKey = (a: DemoAssignment): FillKeyQuestion[] =>
  sampleQuestions(a).map((q) => ({
    id: q.id,
    type: q.type,
    correctAnswer: q.correctAnswer,
    incorrectAnswers: q.incorrectAnswers,
    points: q.points,
    target: q.targets[0]?.code,
  }));

/** Library items the client saves and assigns through the real Quiz and Video Activity code. */
export interface SampleItem {
  key: string;
  kind: FillKind;
  title: string;
  questions: SampleQuestion[];
  attemptLimit: number;
  dueAt: number;
  /** Scheduled only: when it opens. */
  openAt?: number;
  /** Live sample that gets modifications for a few students. */
  modifications?: boolean;
  /** Video Activity only. */
  youtubeUrl?: string;
}

const SAMPLE_VIDEO = 'https://www.youtube.com/watch?v=3lMl4bjrOh0';

const isRealKind = (
  a: DemoAssignment
): a is DemoAssignment & { kind: FillKind } =>
  a.kind === 'quiz' ||
  a.kind === 'video-activity' ||
  a.kind === 'guided-learning' ||
  a.kind === 'flashcards' ||
  a.kind === 'mini-app' ||
  a.kind === 'writing' ||
  a.kind === 'activity-wall';

function sampleDates(
  a: DemoAssignment,
  now: number
): { dueAt: number; openAt: number; createdAt: number } {
  const dueAt = endOfDay(now, a.due);
  // Scheduled samples open at 8 am on their day.
  const openAt =
    a.live === 'scheduled'
      ? endOfDay(now, (a.opens ?? 1) - 1) + 8 * 3_600_000 + 60_000
      : Math.min(dueAt - 6 * DAY, now - DAY);
  return { dueAt, openAt, createdAt: Math.min(openAt, now) - 3_600_000 };
}

export function sampleItems(now: number): SampleItem[] {
  return ASSIGNMENTS.filter(isRealKind).map((a) => {
    const { dueAt, openAt } = sampleDates(a, now);
    return {
      key: a.key,
      kind: a.kind,
      title: a.title,
      questions: sampleQuestions(a),
      attemptLimit: a.attemptLimit ?? 1,
      dueAt,
      ...(a.live === 'scheduled' ? { openAt } : {}),
      ...(a.live === 'active' &&
      (a.kind === 'quiz' ||
        a.kind === 'video-activity' ||
        a.kind === 'guided-learning')
        ? { modifications: true }
        : {}),
      ...(a.kind === 'video-activity' ? { youtubeUrl: SAMPLE_VIDEO } : {}),
    };
  });
}

// ── Guided Learning demo sessions (one per class, Gradebook and Analysis only) ──

interface Student {
  uid: string;
  email: string;
}

/** One assignment's work in one class, for picking which students get marks. */
interface ClassWork {
  a: DemoAssignment;
  sid: string;
  dueAt: number;
  rosterId: string;
  students: Student[];
  state: Record<string, WorkState>;
}

function pickStudent(
  w: ClassWork,
  m: DemoMark,
  taken: Set<string>
): Student | null {
  const n = w.students.length;
  for (const want of m.want) {
    for (let k = 0; k < n; k++) {
      const st = w.students[(m.s + k) % n];
      if (taken.has(`${w.sid}__${st.uid}`)) continue;
      if (w.state[st.uid] === want) return st;
    }
  }
  return null;
}
// ── Writes ───────────────────────────────────────────────────────────────

class Writer {
  private batch: admin.firestore.WriteBatch;
  private n = 0;
  total = 0;
  constructor(private readonly db: Firestore) {
    this.batch = db.batch();
  }
  async set(ref: DocRef, data: Doc): Promise<void> {
    this.batch.set(ref, data);
    await this.bump();
  }
  async delete(ref: DocRef): Promise<void> {
    this.batch.delete(ref);
    await this.bump();
  }
  private async bump(): Promise<void> {
    this.total++;
    if (++this.n >= 400) await this.flush();
  }
  async flush(): Promise<void> {
    if (this.n === 0) return;
    await this.batch.commit();
    this.batch = this.db.batch();
    this.n = 0;
  }
}

async function ensureFlagRow(db: Firestore, featureId: string): Promise<void> {
  const ref = db.doc(`global_permissions/${featureId}`);
  if ((await ref.get()).exists) return;
  await ref.set({
    featureId,
    accessLevel: 'admin',
    betaUsers: [],
    enabled: true,
    buildings: [],
  });
}

export interface DemoClassInfo {
  slug: string;
  title: string;
  students: { firstName: string; lastName: string; email: string }[];
  /** Student teams by member email. */
  teams: { name: string; emails: string[] }[];
  /** Standing accommodations by student email. */
  accommodations: Record<string, DemoAccommodation>;
}

/** What one sample library item became: the saved item and its assignment. */
export interface CreatedItem {
  key: string;
  kind: FillKind;
  sessionId: string;
  libraryId: string;
  driveFileId: string;
}

const MANIFEST = (uid: string) => `dev_sample_data/${uid}`;
const ASSIGNMENT_COLLECTION: Record<FillKind, string> = {
  quiz: 'quiz_assignments',
  'video-activity': 'video_activity_assignments',
  'guided-learning': 'guided_learning_assignments',
  flashcards: 'flashcard_assignments',
  'mini-app': 'miniapp_assignments',
  writing: 'writing_assignment_records',
  'activity-wall': 'activity_wall_assignments',
};
const LIBRARY_COLLECTION: Record<FillKind, string> = {
  quiz: 'quizzes',
  'video-activity': 'video_activities',
  'guided-learning': 'guided_learning',
  flashcards: 'flashcard_sets',
  'mini-app': 'miniapps',
  writing: 'writing_assignments',
  'activity-wall': 'activity_wall_activities',
};
const SAMPLE_SLUGS = CLASSES.map((c) => c.slug);
/** Kinds whose library item is a Drive file. */
const DRIVE_KINDS: ReadonlySet<string> = new Set([
  'quiz',
  'video-activity',
  'guided-learning',
]);

/** One Add run at a time per teacher; a run that died frees the lock after this long. */
export const RUN_LOCK_MS = 15 * 60_000;

/** Claims the run lock in the manifest; a second Add while one runs would make every item twice. */
export async function claimRunLock(
  db: Firestore,
  uid: string,
  now: number
): Promise<void> {
  const ref = db.doc(MANIFEST(uid));
  await db.runTransaction(async (tx) => {
    const since = Number((await tx.get(ref)).get('runningSince')) || 0;
    if (now - since < RUN_LOCK_MS)
      throw new HttpsError(
        'already-exists',
        'Sample data is already being added.'
      );
    tx.set(ref, { runningSince: now }, { merge: true });
  });
}

/** Frees the run lock when Add finishes or fails. */
export async function releaseRunLock(
  db: Firestore,
  uid: string
): Promise<void> {
  await db
    .doc(MANIFEST(uid))
    .set(
      { runningSince: admin.firestore.FieldValue.delete() },
      { merge: true }
    );
}

/** Adds one item to the manifest as soon as it exists, so a run that fails later never makes it twice. */
export async function recordCreatedItem(
  db: Firestore,
  uid: string,
  item: CreatedItem
): Promise<void> {
  const ref = db.doc(MANIFEST(uid));
  await db.runTransaction(async (tx) => {
    const raw: unknown = (await tx.get(ref)).get('items');
    const items = Array.isArray(raw) ? (raw as CreatedItem[]) : [];
    tx.set(
      ref,
      { items: [...items.filter((i) => i.key !== item.key), item] },
      { merge: true }
    );
  });
}

async function readManifest(
  db: Firestore,
  uid: string
): Promise<CreatedItem[]> {
  const items: unknown = (await db.doc(MANIFEST(uid)).get()).get('items');
  return Array.isArray(items) ? (items as CreatedItem[]) : [];
}

export interface PrepareResult {
  classes: DemoClassInfo[];
  items: SampleItem[];
  /** Sample items already saved and assigned whose session still exists. */
  existing: CreatedItem[];
}

/** Test classes and flag rows; returns what the client needs to import the classes and make the items. */
/** Older sample data made one Quiz and Video Activity session per class; those give way to the real assignments. */
async function dropPerClassSessions(db: Firestore, uid: string): Promise<void> {
  const w = new Writer(db);
  for (const cls of CLASSES)
    for (const a of ASSIGNMENTS) {
      if (!isRealKind(a)) continue;
      const sid = `${cls.slug}-${a.key}`;
      const ref = db.collection(COLLECTION[a.kind]).doc(sid);
      const snap = await ref.get();
      if (!snap.exists || snap.get('teacherUid') !== uid) continue;
      await db.recursiveDelete(ref);
      await db.recursiveDelete(
        db.doc(`users/${uid}/${ASSIGNMENT_COLLECTION[a.kind]}/${sid}`)
      );
      const rows = await db
        .collection('grade_index')
        .where('sessionId', '==', sid)
        .get();
      for (const d of rows.docs) await w.delete(d.ref);
      await w.delete(db.doc(`gradebook_columns/${sid}`));
      await w.delete(db.doc(`grade_index_sessions/${sid}`));
      for (const kind of Object.keys(SESSION_COLLECTION))
        await w.delete(db.doc(`grade_index_sessions/${kind}__${sid}`));
    }
  const marks = await db
    .collection('gradebook_marks')
    .where('ownerUid', '==', uid)
    .get();
  const legacy = new Set(
    CLASSES.flatMap((c) =>
      ASSIGNMENTS.filter(isRealKind).map((a) => `${c.slug}-${a.key}`)
    )
  );
  for (const d of marks.docs)
    if (legacy.has(String(d.get('sessionId')))) await db.recursiveDelete(d.ref);
  await w.flush();
}

/** Deletes a sample session whose library item is gone, with its assignment record and gradebook rows. */
async function dropOrphanSession(
  db: Firestore,
  uid: string,
  kind: FillKind,
  sessionRef: DocRef
): Promise<void> {
  const sid = sessionRef.id;
  const w = new Writer(db);
  for (const ref of await assignmentRefs(db, uid, kind, sid))
    await db.recursiveDelete(ref);
  await db.recursiveDelete(sessionRef);
  const rows = await db
    .collection('grade_index')
    .where('sessionId', '==', sid)
    .get();
  for (const d of rows.docs) await w.delete(d.ref);
  const marks = await db
    .collection('gradebook_marks')
    .where('ownerUid', '==', uid)
    .where('sessionId', '==', sid)
    .get();
  for (const d of marks.docs) await db.recursiveDelete(d.ref);
  await w.delete(db.doc(`gradebook_columns/${sid}`));
  await w.delete(db.doc(`grade_index_sessions/${sid}`));
  for (const k of Object.keys(SESSION_COLLECTION))
    await w.delete(db.doc(`grade_index_sessions/${k}__${sid}`));
  await w.flush();
}

export async function prepareGradebookDemo(
  db: Firestore,
  orgId: string,
  uid: string,
  teacherEmail: string,
  now: number
): Promise<PrepareResult> {
  await claimRunLock(db, uid, now);
  const w = new Writer(db);
  for (const cls of CLASSES) {
    await w.set(db.doc(`organizations/${orgId}/testClasses/${cls.slug}`), {
      title: cls.title,
      subject: 'Science',
      memberEmails: [...cls.names.map(demoEmail), MOCK_STUDENT_EMAIL],
      memberNames: Object.fromEntries(
        [...cls.names, MOCK_STUDENT_NAME].map((n) => [
          n === MOCK_STUDENT_NAME ? MOCK_STUDENT_EMAIL : demoEmail(n),
          { givenName: n[0], familyName: n[1] },
        ])
      ),
      createdAt: now,
      createdBy: teacherEmail,
    });
  }
  await w.flush();
  await ensureFlagRow(db, 'gradebook');
  await ensureFlagRow(db, 'student-gradebook');
  await dropPerClassSessions(db, uid);
  const existing: CreatedItem[] = [];
  for (const item of await readManifest(db, uid)) {
    const sessionRef = db.collection(COLLECTION[item.kind]).doc(item.sessionId);
    if (!(await sessionRef.get()).exists) continue;
    const libraryRef = db.doc(
      `users/${uid}/${LIBRARY_COLLECTION[item.kind]}/${item.libraryId}`
    );
    if ((await libraryRef.get()).exists) existing.push(item);
    // Its library item was deleted: drop the orphan so this run makes a fresh pair.
    else await dropOrphanSession(db, uid, item.kind, sessionRef);
  }
  return {
    classes: CLASSES.map((cls) => ({
      slug: cls.slug,
      title: cls.title,
      students: [
        ...cls.names.map((n) => ({
          firstName: n[0],
          lastName: n[1],
          email: demoEmail(n),
        })),
        {
          firstName: MOCK_STUDENT_NAME[0],
          lastName: MOCK_STUDENT_NAME[1],
          email: MOCK_STUDENT_EMAIL,
        },
      ],
      teams: cls.teams.map((t) => ({
        name: t.name,
        emails: t.members.map(demoEmail),
      })),
      accommodations: Object.fromEntries(
        cls.accommodations.map(([n, a]) => [demoEmail(n), a])
      ),
    })),
    items: sampleItems(now),
    existing,
  };
}

export interface SeedResult {
  assignments: number;
  submissions: number;
  marks: number;
  /** Past sample runs the client ends through the real End. */
  end: { kind: FillKind; sessionId: string }[];
  /** Live quizzes the client pauses for everyone. */
  pause: string[];
  /** Students the client pauses on a live quiz, by session. */
  studentPauses: { sessionId: string; keys: string[] }[];
}

/** Backdates the real sample assignments, fills in student work and builds the Gradebook around it. */
export async function seedGradebookDemo(
  db: Firestore,
  uid: string,
  orgId: string,
  secret: string,
  created: CreatedItem[],
  now: number
): Promise<SeedResult> {
  const rosterSnap = await db.collection(`users/${uid}/rosters`).get();
  const rosters = CLASSES.map((cls) =>
    rosterSnap.docs.find((d) => d.get('testClassId') === cls.slug)
  );
  if (rosters.some((r) => !r)) {
    throw new HttpsError(
      'failed-precondition',
      'Import the demo classes first.'
    );
  }
  const rosterIdBySlug = new Map(
    CLASSES.map((cls, i) => [cls.slug, (rosters[i] as DocSnap).id])
  );

  const switchRef = db.doc('admin_settings/gradebook_index');
  if ((await switchRef.get()).get('enabled') !== true)
    await switchRef.set({ enabled: true }, { merge: true });

  const ltRef = db.doc(`users/${uid}/userProfile/learningTargets`);
  const kept = ((await ltRef.get()).get('targets') ?? []) as Doc[];
  await ltRef.set(
    {
      targets: [
        ...kept.filter((t) => !String(t.id).startsWith(PREFIX)),
        ...TARGETS.map((t) => ({
          id: t.id,
          code: t.code,
          label: t.label,
          subject: 'science',
          grades: ['8'],
          createdAt: now,
          updatedAt: now,
        })),
      ],
      updatedAt: now,
    },
    { merge: true }
  );

  const w = new Writer(db);
  await w.set(db.doc(`users/${uid}/gradebook_settings/${SETTINGS_ID}`), {
    name: 'Science 8',
    flags: [
      {
        id: 'missing',
        name: 'Missing',
        key: 'M',
        color: 'rose',
        value: 0,
        visibility: 'students',
        builtIn: true,
      },
      {
        id: 'excused',
        name: 'Excused',
        key: 'X',
        color: 'slate',
        value: 'excluded',
        visibility: 'students',
        builtIn: true,
      },
      {
        id: 'late',
        name: 'Late',
        key: 'L',
        color: 'amber',
        value: null,
        visibility: 'teacher',
        builtIn: true,
      },
      {
        id: 'incomplete',
        name: 'Incomplete',
        key: 'I',
        color: 'orange',
        value: null,
        visibility: 'students',
        builtIn: false,
      },
      {
        id: 'absent',
        name: 'Absent',
        key: 'A',
        color: 'sky',
        value: null,
        visibility: 'teacher',
        builtIn: false,
      },
    ],
    categoriesEnabled: true,
    categories: [
      { id: 'achievement', name: 'Assessments', weight: 70 },
      { id: 'practice', name: 'Practice', weight: 30 },
    ],
    scale: { source: 'district' },
    method: 'decaying',
    studentVisibility: {
      scores: true,
      flags: true,
      comments: true,
      standards: true,
    },
    autoFlags: true,
    ownerUid: uid,
    editorUids: [],
    isDefault: false,
    updatedAt: now,
  });
  for (const rosterId of rosterIdBySlug.values()) {
    await w.set(db.doc(`users/${uid}/gradebook_classes/${rosterId}`), {
      rosterId,
      ownerUid: uid,
      editorUids: [],
      configRef: { source: 'personal', configId: SETTINGS_ID },
      sort: null,
      nameFormat: 'last-first',
      cellFormat: 'percent',
      cardLayouts: {},
      updatedAt: now,
    });
  }
  const column = (
    a: DemoAssignment,
    sid: string,
    targets: DemoTarget[]
  ): Promise<void> =>
    w.set(db.doc(`gradebook_columns/${sid}`), {
      kind: a.kind,
      sessionId: sid,
      ownerUid: uid,
      editorUids: [],
      category: a.category,
      countsTowardOverall: a.counts !== false,
      maxPointsOverride: null,
      attemptPolicy: a.attemptPolicy ?? 'latest',
      targets,
      hiddenInRosterIds: [],
      updatedAt: now,
    });

  const work: ClassWork[] = [];

  // Real assignments: backdate, publish past scores, fill work.
  const result: SeedResult = {
    assignments: 0,
    submissions: 0,
    marks: 0,
    end: [],
    pause: [],
    studentPauses: [],
  };
  const uidFor = (email: string) => demoStudentUid(secret, email);
  for (const item of created) {
    const a = ASSIGNMENTS.find((x) => x.key === item.key);
    if (!a || a.kind !== item.kind) continue;
    const sessionRef = db.collection(COLLECTION[item.kind]).doc(item.sessionId);
    const session = (await sessionRef.get()).data();
    if (!session || session.teacherUid !== uid) continue;
    const { dueAt, openAt, createdAt } = sampleDates(a, now);
    const past = dueAt < now;
    const publishedAt =
      a.unpublished || !past ? null : Math.min(now - 3_600_000, dueAt + DAY);
    await sessionRef.update({
      // Scheduled samples keep the window the assign wrote; the rest only look older.
      createdAt,
      ...(item.kind === 'quiz' && a.live !== 'scheduled'
        ? { startedAt: openAt }
        : {}),
      gbDemo: true,
      ...(publishedAt ? { scorePublishedAt: publishedAt } : {}),
    });
    for (const ref of await assignmentRefs(db, uid, item.kind, item.sessionId))
      await backdateIfExists(ref, createdAt);
    // The library item predates its backdated assignment, or the row reads "Edited since assigned".
    await backdateIfExists(
      db.doc(`users/${uid}/${LIBRARY_COLLECTION[item.kind]}/${item.libraryId}`),
      createdAt
    );
    const filled: FillResult = await fillSession(db, {
      kind: item.kind,
      sessionId: item.sessionId,
      teacherUid: uid,
      orgId,
      key: fillKey(a),
      sampleSlugs: SAMPLE_SLUGS,
      skipEmail: MOCK_STUDENT_EMAIL,
      uidFor,
      now,
      overwrite: true,
      ...studentDocIds(item.kind, secret),
    });
    result.assignments++;
    result.submissions += filled.written;
    await column(a, item.sessionId, (a.columnTargets ?? []).map(tag));
    for (const cls of CLASSES) {
      const rosterId = rosterIdBySlug.get(cls.slug) ?? '';
      const mine = filled.states.filter((x) => x.classId === cls.slug);
      work.push({
        a,
        sid: item.sessionId,
        dueAt,
        rosterId,
        students: mine.map((x) => ({ uid: x.uid, email: x.email })),
        state: Object.fromEntries(mine.map((x) => [x.uid, x.state])),
      });
    }
    const ended = session.status === 'ended' || session.status === 'inactive';
    // Guided Learning has no End; a past due date closes it.
    if (past && !ended && item.kind !== 'guided-learning')
      result.end.push({ kind: item.kind, sessionId: item.sessionId });
    if (a.live === 'paused' && session.status !== 'paused')
      result.pause.push(item.sessionId);
    if (a.live === 'active' && item.kind === 'quiz')
      result.studentPauses.push({
        sessionId: item.sessionId,
        keys: filled.inProgressKeys.slice(0, 3),
      });
  }
  await w.flush();
  await db
    .doc(MANIFEST(uid))
    .set({ items: created, updatedAt: now }, { merge: true });

  for (const cls of CLASSES) {
    const taken = new Set<string>();
    const rosterId = rosterIdBySlug.get(cls.slug) ?? '';
    for (const m of MARKS[cls.slug] ?? []) {
      const cw = work.find((x) => x.a.key === m.a && x.rosterId === rosterId);
      const st = cw ? pickStudent(cw, m, taken) : null;
      if (!cw || !st) continue;
      const markId = `${cw.sid}__${st.uid}`;
      taken.add(markId);
      result.marks++;
      const at = Math.min(now - 3_600_000, cw.dueAt + DAY + m.s * 600_000);
      const mark = {
        kind: cw.a.kind,
        sessionId: cw.sid,
        studentUid: st.uid,
        ownerUid: uid,
        editorUids: [],
        rosterIds: [rosterId],
        override: m.override !== undefined ? { points: m.override, at } : null,
        comment: m.comment
          ? { text: m.comment[0], shared: m.comment[1], at }
          : null,
        flags: m.flags ?? [],
        suppressedAuto: m.suppressedAuto ?? [],
        publishOverride: m.publishOverride ?? null,
        updatedAt: at,
      };
      const markRef = db.doc(`gradebook_marks/${markId}`);
      await w.set(markRef, mark);
      const history = (field: string, after: unknown) =>
        w.set(markRef.collection('history').doc(`${PREFIX}${field}`), {
          ownerUid: uid,
          byUid: uid,
          at,
          field,
          before: field === 'flags' ? [] : null,
          after,
          batchId: null,
        });
      if (mark.override) await history('override', mark.override);
      if (mark.comment) await history('comment', mark.comment);
      if (mark.flags.length || mark.suppressedAuto.length)
        await history('flags', mark.flags);
      if (mark.publishOverride) await history('publish', mark.publishOverride);
    }
  }
  await w.flush();

  const periods = await db
    .collection('grading_period_sets')
    .where('orgId', '==', orgId)
    .limit(1)
    .get();
  const buildings: unknown = (await db.doc(`users/${uid}`).get()).get(
    'buildings'
  );
  if (periods.empty && Array.isArray(buildings) && buildings.length > 0) {
    const q1End = endOfDay(now, 40);
    await db.doc(`grading_period_sets/${PERIOD_SET_ID}`).set({
      name: 'Demo quarters',
      orgId,
      buildingIds: buildings,
      periods: [
        {
          id: 'q1',
          label: 'Quarter 1',
          start: ymd(endOfDay(now, -35)),
          end: ymd(q1End),
        },
        {
          id: 'q2',
          label: 'Quarter 2',
          start: ymd(q1End + DAY),
          end: ymd(q1End + 80 * DAY),
        },
      ],
      updatedAt: now,
    });
  }
  return result;
}

/** After the client's End and Pause: backdate End, add retakes and build Gradebook rows. */
export async function finishGradebookDemo(
  db: Firestore,
  uid: string,
  now: number
): Promise<{ rowsBuilt: number; retakes: number }> {
  const items = await readManifest(db, uid);
  const sessions: { kind: string; sid: string }[] = [];
  const retakeSids: string[] = [];
  const w = new Writer(db);
  for (const item of items) {
    const a = ASSIGNMENTS.find((x) => x.key === item.key);
    if (!a) continue;
    const coll = COLLECTION[item.kind];
    const ref = db.collection(coll).doc(item.sessionId);
    const snap = await ref.get();
    if (!snap.exists) continue;
    sessions.push({ kind: item.kind, sid: item.sessionId });
    const { dueAt } = sampleDates(a, now);
    if (dueAt < now && snap.get('status') === 'ended')
      await ref.update({ endedAt: dueAt });
    if (item.kind === 'quiz' && (a.attemptLimit ?? 1) > 1)
      retakeSids.push(item.sessionId);
  }
  await w.flush();

  const rebuild = async (list: { kind: string; sid: string }[]) => {
    for (const s of list)
      await recomputeSession(db, s.kind as DemoAssignment['kind'], s.sid);
  };
  await rebuild(sessions);

  // Weaker first attempts on a retake-enabled quiz try again and do better.
  let retakes = 0;
  for (const sid of retakeSids) {
    const item = items.find((x) => x.sessionId === sid);
    const a = ASSIGNMENTS.find((x) => x.key === item?.key);
    if (!a) continue;
    const key = fillKey(a);
    const right = new Map(key.map((q) => [q.id, q.correctAnswer]));
    const snap = await db.collection(`quiz_sessions/${sid}/responses`).get();
    for (const d of snap.docs) {
      const r = d.data();
      if (r.status !== 'completed' || (r.completedAttempts ?? 0) > 1) continue;
      const answers = (r.answers ?? []) as Doc[];
      const pct =
        answers.filter((x) => right.get(String(x.questionId)) === x.answer)
          .length / Math.max(1, answers.length);
      const rr = rng(`retake:${sid}:${d.id}`);
      if (pct >= 0.7 || rr() >= 0.8) continue;
      const submittedAt = Number(r.submittedAt) || now - DAY;
      const retakeAt = Math.min(now - 600_000, submittedAt + 2 * DAY);
      await w.set(d.ref, {
        ...r,
        answers: key.map((q, i) => ({
          questionId: q.id,
          answer: rr() < 0.85 ? q.correctAnswer : (q.incorrectAnswers[0] ?? ''),
          answeredAt: retakeAt - (key.length - i) * 45_000,
          takeIndex: 1,
        })),
        submittedAt: retakeAt,
        completedAttempts: 2,
      });
      retakes++;
    }
  }
  await w.flush();
  await rebuild(sessions.filter((s) => retakeSids.includes(s.sid)));

  const sids = sessions.map((s) => s.sid);
  let rowsBuilt = 0;
  for (let i = 0; i < sids.length; i += 30) {
    const snap = await db
      .collection('grade_index')
      .where('sessionId', 'in', sids.slice(i, i + 30))
      .get();
    rowsBuilt += snap.size;
    for (const d of snap.docs) await projectRow(db, d.data() as IndexRow, null);
  }
  await releaseRunLock(db, uid);
  return { rowsBuilt, retakes };
}

/** A Check's cards as multiple choice, answered the way the player shows them; Study sets get no work. */
async function flashcardKey(
  db: Firestore,
  sessionId: string
): Promise<FillKeyQuestion[]> {
  const ref = db.collection(COLLECTION.flashcards).doc(sessionId);
  const session = (await ref.get()).data() ?? {};
  if (session.kind !== 'check') return [];
  const raw: unknown = session.cardsInContent
    ? (await ref.collection('content').doc('cards').get()).get('cards')
    : session.cards;
  const cards = (Array.isArray(raw) ? (raw as Doc[]) : []).filter(
    (c) => typeof c.id === 'string'
  );
  const settings = (session.lockedSettings ?? {}) as Doc;
  const side = settings.showFirst === 'definition' ? 'term' : 'definition';
  const answers = cards.map((c) =>
    typeof c[side] === 'string' ? c[side] : ''
  );
  const count =
    typeof settings.testCount === 'number'
      ? Math.min(settings.testCount, cards.length)
      : cards.length;
  return cards.slice(0, count).map((c, i) => ({
    id: String(c.id),
    type: 'MC',
    correctAnswer: answers[i],
    incorrectAnswers: [1, 2, 3]
      .map((k) => answers[(i + k) % answers.length])
      .filter((x) => x !== answers[i]),
  }));
}

/** Backdates a doc only if it still exists; a merge set on a deleted item left a title-less stub that crashed the library. */
export async function backdateIfExists(
  ref: DocRef,
  createdAt: number
): Promise<void> {
  try {
    await ref.update({ createdAt, updatedAt: createdAt });
  } catch (err) {
    const code: unknown =
      typeof err === 'object' && err !== null && 'code' in err
        ? err.code
        : undefined;
    if (code !== 5 && code !== 'not-found') throw err;
  }
}

/** A kind's assignment rows for a session; a wall's rows have their own ids and name the session. */
async function assignmentRefs(
  db: Firestore,
  uid: string,
  kind: FillKind,
  sessionId: string
): Promise<DocRef[]> {
  const coll = db.collection(`users/${uid}/${ASSIGNMENT_COLLECTION[kind]}`);
  if (kind !== 'activity-wall') return [coll.doc(sessionId)];
  const snap = await coll.where('sessionId', '==', sessionId).get();
  return snap.docs.map((d) => d.ref);
}

/** Mini App work is keyed by the student's per-assignment pseudonym, as `submitMiniAppResultV1` keys it. */
const studentDocIds = (
  kind: FillKind,
  secret: string
): { docIdFor?: (uid: string, sessionId: string) => string } =>
  kind === 'mini-app'
    ? {
        docIdFor: (uid, sessionId) =>
          computeAssignmentPseudonym(uid, sessionId, secret),
      }
    : kind === 'activity-wall'
      ? { docIdFor: (uid) => `${PREFIX}${uid.slice(0, 40)}` }
      : {};

/** A wrong answer in each manifest type's own format, since an app's choices live in its HTML. */
const miniAppWrong = (type: unknown, correct: unknown): string[] => {
  if (type === 'tf') return [String(correct) === 'true' ? 'false' : 'true'];
  if (type === 'numeric' && typeof correct === 'number')
    return [String(correct + 1)];
  return ['not sure'];
};

/** A results app's graded questions from its manifest and the session's copy of the key. */
async function miniAppKey(
  db: Firestore,
  sessionId: string
): Promise<FillKeyQuestion[]> {
  const ref = db.collection(COLLECTION['mini-app']).doc(sessionId);
  const session = (await ref.get()).data() ?? {};
  if (session.resultsVersion !== 2 || session.mode !== 'submissions') return [];
  const manifest = (session.manifest ?? {}) as Doc;
  const keyed: unknown = (await ref.collection('private').doc('key').get()).get(
    'questions'
  );
  const keys = (keyed && typeof keyed === 'object' ? keyed : {}) as Record<
    string,
    Doc
  >;
  const questions = Array.isArray(manifest.questions)
    ? (manifest.questions as Doc[])
    : [];
  return questions.flatMap((q) => {
    const id = typeof q.id === 'string' ? q.id : '';
    const k = keys[id];
    if (!id || !k || q.type === 'other') return [];
    const correct: unknown =
      q.type === 'short' && Array.isArray(k.accepted)
        ? (k.accepted as unknown[])[0]
        : k.correct;
    // Multi and order keys are lists; the app reports them as lists, which the fill can't build.
    if (
      typeof correct !== 'string' &&
      typeof correct !== 'number' &&
      typeof correct !== 'boolean'
    )
      return [];
    return [
      {
        id,
        type: 'MC',
        correctAnswer: String(correct),
        incorrectAnswers: miniAppWrong(q.type, correct),
        points: typeof q.points === 'number' ? q.points : 1,
      },
    ];
  });
}

/** Fills mock student work on one of the caller's own assignments that targets the sample classes. */
export async function fillAssignment(
  db: Firestore,
  uid: string,
  orgId: string,
  secret: string,
  input: { kind: FillKind; sessionId: string; key?: FillKeyQuestion[] },
  now: number
): Promise<FillResult> {
  let key = input.key;
  if (!key && input.kind === 'video-activity') {
    const raw: unknown = (
      await db
        .doc(`${COLLECTION['video-activity']}/${input.sessionId}/key/answers`)
        .get()
    ).get('questions');
    key = Array.isArray(raw) ? (raw as FillKeyQuestion[]) : [];
  }
  if (!key && input.kind === 'guided-learning') {
    // The answer keys ride the teacher's own assignment doc; multiple choice steps only.
    const raw: unknown = (
      await db
        .doc(`users/${uid}/guided_learning_assignments/${input.sessionId}`)
        .get()
    ).get('answerKeys');
    key = Object.entries(
      raw && typeof raw === 'object' ? (raw as Record<string, Doc>) : {}
    ).flatMap(([id, k]) => {
      const choices = Array.isArray(k.choices) ? k.choices.map(String) : [];
      const correct =
        typeof k.correctAnswer === 'string' ? k.correctAnswer : '';
      return k.type === 'multiple-choice' && correct
        ? [
            {
              id,
              type: 'MC',
              correctAnswer: correct,
              incorrectAnswers: choices.filter((c) => c !== correct),
            },
          ]
        : [];
    });
  }
  if (!key && input.kind === 'flashcards') {
    key = await flashcardKey(db, input.sessionId);
  }
  if (!key && input.kind === 'mini-app') {
    key = await miniAppKey(db, input.sessionId);
  }
  if (!key && input.kind === 'activity-wall') {
    key = [
      {
        id: 'post',
        type: 'free-response',
        correctAnswer: '',
        incorrectAnswers: [],
      },
    ];
  }
  if (!key && input.kind === 'writing') {
    // One written piece, worth what the session's grading is worth.
    const grading: unknown = (
      await db.collection(COLLECTION.writing).doc(input.sessionId).get()
    ).get('grading');
    key = [
      {
        id: 'piece',
        type: 'free-response',
        correctAnswer: '',
        incorrectAnswers: [],
        points: writingGradingMax(grading) ?? 0,
      },
    ];
  }
  if (!key || key.length === 0) {
    throw new HttpsError('failed-precondition', 'No questions to answer.');
  }
  try {
    return await fillSession(db, {
      kind: input.kind,
      sessionId: input.sessionId,
      teacherUid: uid,
      orgId,
      key: key.map((q) => ({
        id: String(q.id),
        type: String(q.type),
        correctAnswer: String(q.correctAnswer ?? ''),
        incorrectAnswers: Array.isArray(q.incorrectAnswers)
          ? q.incorrectAnswers.map(String)
          : [],
        points: typeof q.points === 'number' ? q.points : 1,
      })),
      sampleSlugs: SAMPLE_SLUGS,
      skipEmail: MOCK_STUDENT_EMAIL,
      uidFor: (email) => demoStudentUid(secret, email),
      now,
      ...studentDocIds(input.kind, secret),
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'not-owner')
      throw new HttpsError('permission-denied', 'Not your assignment.');
    throw err;
  }
}

/** Deletes everything the seed wrote; returns what the client deletes through the real library code. */
export async function removeGradebookDemo(
  db: Firestore,
  uid: string,
  orgId: string,
  secret: string,
  sweepDelayMs = 20_000
): Promise<{
  sessions: number;
  rosterIds: string[];
  library: { kind: FillKind; libraryId: string; driveFileId: string }[];
}> {
  const w = new Writer(db);
  const studentUids = new Set<string>();
  for (const cls of CLASSES) {
    const ref = db.doc(`organizations/${orgId}/testClasses/${cls.slug}`);
    const emails: unknown = (await ref.get()).get('memberEmails');
    for (const e of Array.isArray(emails) ? emails : cls.names.map(demoEmail))
      if (typeof e === 'string') studentUids.add(demoStudentUid(secret, e));
    await w.delete(ref);
  }
  await w.flush();

  const items = await readManifest(db, uid);
  const sids: string[] = [];
  // Items a lost or doubled run made are not in the manifest; their assignment docs still name them.
  const library = new Map(items.map((i) => [i.libraryId, i]));
  for (const [kind, coll] of Object.entries(COLLECTION)) {
    const snap = await db
      .collection(coll)
      .where('teacherUid', '==', uid)
      .where('gbDemo', '==', true)
      .get();
    for (const d of snap.docs) {
      sids.push(d.id);
      await db.recursiveDelete(d.ref);
      if (isKind(kind))
        for (const ref of await assignmentRefs(db, uid, kind, d.id)) {
          const a = (await ref.get()).data() ?? {};
          const libraryId: unknown =
            a.quizId ?? a.activityId ?? a.setId ?? a.appId ?? a.itemId;
          const driveFileId: unknown =
            a.quizDriveFileId ??
            a.activityDriveFileId ??
            a.setDriveFileId ??
            '';
          // Only Quiz, Video Activity and Guided Learning items are Drive files.
          if (
            typeof libraryId === 'string' &&
            typeof driveFileId === 'string' &&
            (driveFileId || !DRIVE_KINDS.has(kind)) &&
            !library.has(libraryId)
          )
            library.set(libraryId, {
              key: '',
              kind,
              sessionId: d.id,
              libraryId,
              driveFileId,
            });
          await db.recursiveDelete(ref);
        }
    }
  }
  const sweep = async (): Promise<void> => {
    for (let i = 0; i < sids.length; i += 30) {
      const snap = await db
        .collection('grade_index')
        .where('sessionId', 'in', sids.slice(i, i + 30))
        .get();
      for (const d of snap.docs) await w.delete(d.ref);
    }
    for (const suid of studentUids)
      for (const cls of CLASSES)
        await w.delete(db.doc(`student_grades/${suid}/classes/${cls.slug}`));
    await w.flush();
  };
  await sweep();

  const sidSet = new Set(sids);
  const marks = await db
    .collection('gradebook_marks')
    .where('ownerUid', '==', uid)
    .get();
  for (const d of marks.docs)
    if (sidSet.has(String(d.get('sessionId')))) await db.recursiveDelete(d.ref);
  for (const sid of sids) {
    await w.delete(db.doc(`gradebook_columns/${sid}`));
    await w.delete(db.doc(`grade_index_sessions/${sid}`));
    for (const kind of Object.keys(SESSION_COLLECTION))
      await w.delete(db.doc(`grade_index_sessions/${kind}__${sid}`));
  }

  const rosterIds: string[] = [];
  const rosterSnap = await db.collection(`users/${uid}/rosters`).get();
  for (const d of rosterSnap.docs) {
    if (CLASSES.some((c) => c.slug === d.get('testClassId'))) {
      rosterIds.push(d.id);
      await w.delete(db.doc(`users/${uid}/gradebook_classes/${d.id}`));
    }
  }
  await w.delete(db.doc(`users/${uid}/gradebook_settings/${SETTINGS_ID}`));
  await w.delete(db.doc(`grading_period_sets/${PERIOD_SET_ID}`));
  await w.delete(db.doc(MANIFEST(uid)));
  await w.flush();

  const ltRef = db.doc(`users/${uid}/userProfile/learningTargets`);
  const targets: unknown = (await ltRef.get()).get('targets');
  if (Array.isArray(targets))
    await ltRef.set(
      {
        targets: (targets as Doc[]).filter(
          (t) => !String(t.id).startsWith(PREFIX)
        ),
        updatedAt: Date.now(),
      },
      { merge: true }
    );

  // Delete triggers can rewrite a row or projection moments later; sweep once more.
  await sleep(sweepDelayMs);
  await sweep();
  return {
    sessions: sids.length,
    rosterIds,
    library: [...library.values()].map(({ kind, libraryId, driveFileId }) => ({
      kind,
      libraryId,
      driveFileId,
    })),
  };
}

type DemoRequest = {
  action?: unknown;
  created?: unknown;
  item?: unknown;
  kind?: unknown;
  sessionId?: unknown;
  key?: unknown;
};

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const isKind = (k: unknown): k is FillKind =>
  k === 'quiz' ||
  k === 'video-activity' ||
  k === 'guided-learning' ||
  k === 'flashcards' ||
  k === 'mini-app' ||
  k === 'writing' ||
  k === 'activity-wall';

function readCreated(raw: unknown): CreatedItem[] {
  if (!Array.isArray(raw) || raw.length > ASSIGNMENTS.length) {
    throw new HttpsError('invalid-argument', 'Bad item list.');
  }
  return raw.map((x: unknown) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const ok =
      typeof o.key === 'string' &&
      isKind(o.kind) &&
      [o.sessionId, o.libraryId].every(
        (v) => typeof v === 'string' && ID.test(v)
      ) &&
      typeof o.driveFileId === 'string' &&
      (ID.test(o.driveFileId) ||
        (!DRIVE_KINDS.has(o.kind) && o.driveFileId === ''));
    if (!ok) throw new HttpsError('invalid-argument', 'Bad item.');
    return {
      key: o.key as string,
      kind: o.kind as FillKind,
      sessionId: o.sessionId as string,
      libraryId: o.libraryId as string,
      driveFileId: o.driveFileId as string,
    };
  });
}

export const gradebookDemoV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 540,
    maxInstances: 2,
    secrets: [STUDENT_PSEUDONYM_HMAC_SECRET],
  },
  async (request) => {
    await assertViewAsAllowed(request);
    // Never in prod: every write below lands in whatever project runs this.
    if (currentProjectId() !== DEV_PROJECT_ID) {
      throw new HttpsError(
        'failed-precondition',
        'This only runs in the dev project.'
      );
    }
    const email = request.auth?.token.email?.toLowerCase();
    if (!request.auth || !email || !request.auth.token.email_verified) {
      throw new HttpsError('unauthenticated', 'Sign in with Google first.');
    }
    const db = admin.firestore();
    if (!(await isLiveAdmin(db, email, request.auth.token))) {
      throw new HttpsError('permission-denied', 'Admins only.');
    }
    const domain = normalizeEmailDomain(email);
    const orgId = domain ? await resolveOrgIdForDomain(db, domain) : null;
    if (!orgId) {
      throw new HttpsError('failed-precondition', 'No organization found.');
    }
    const secret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!secret)
      throw new HttpsError('internal', 'Server configuration missing.');
    const data = (request.data ?? {}) as DemoRequest;
    const uid = request.auth.uid;
    const now = Date.now();
    switch (data.action) {
      case 'prepare':
        return prepareGradebookDemo(db, orgId, uid, email, now);
      case 'seed':
        return seedGradebookDemo(
          db,
          uid,
          orgId,
          secret,
          readCreated(data.created),
          now
        );
      case 'record': {
        const [item] = readCreated([data.item]);
        await recordCreatedItem(db, uid, item);
        return { recorded: true };
      }
      case 'finish':
        return finishGradebookDemo(db, uid, now);
      case 'release':
        await releaseRunLock(db, uid);
        return { released: true };
      case 'fill': {
        if (
          !isKind(data.kind) ||
          typeof data.sessionId !== 'string' ||
          !ID.test(data.sessionId) ||
          (data.key !== undefined &&
            (!Array.isArray(data.key) || data.key.length > 500))
        )
          throw new HttpsError('invalid-argument', 'Bad fill request.');
        return fillAssignment(
          db,
          uid,
          orgId,
          secret,
          {
            kind: data.kind,
            sessionId: data.sessionId,
            key: data.key as FillKeyQuestion[] | undefined,
          },
          now
        );
      }
      case 'remove':
        return removeGradebookDemo(db, uid, orgId, secret);
      default:
        throw new HttpsError('invalid-argument', 'Unknown action.');
    }
  }
);
