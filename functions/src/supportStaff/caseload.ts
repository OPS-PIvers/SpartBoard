// Caseload page reads (SUPPORT_STAFF.md S3-S6, S23): every row is filtered to the caller's attached students.
import { HttpsError } from 'firebase-functions/v2/https';
import {
  Timestamp,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore';
import {
  SUPPORT_STAFF_SEEN_COLLECTION,
  schoolYearOf,
  type SupportStaffGrant,
} from './shared.gen';
import { loadStaffGrants } from './grants';
import {
  CLASS_PAGES_COLLECTION,
  CLASS_PAGE_TEACHERS_SUBCOLLECTION,
} from '../course/shared.gen';
import { isForeignPointer } from '../pointerOwnership';
import {
  activeAtOf,
  detailOf,
  progressOf,
  readGlProgress,
  sessionProgressInfo,
  type CaseloadDetailItem,
  type CaseloadProgress,
  type SessionProgressInfo,
} from './progress';

export const CASELOAD_KINDS = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'flashcards',
  'writing',
] as const;
export type CaseloadKind = (typeof CASELOAD_KINDS)[number];

export const SESSION_COLLECTION: Record<CaseloadKind, string> = {
  quiz: 'quiz_sessions',
  'video-activity': 'video_activity_sessions',
  'guided-learning': 'guided_learning_sessions',
  'mini-app': 'mini_app_sessions',
  flashcards: 'flashcard_sessions',
  writing: 'writing_assignment_sessions',
};

/** The per-student subcollection each kind keeps under its session (matches the grade index). */
const STUDENT_SUBCOLLECTION: Record<CaseloadKind, string> = {
  quiz: 'responses',
  'video-activity': 'responses',
  'guided-learning': 'responses',
  'mini-app': 'submissions',
  flashcards: 'progress',
  writing: 'responses',
};

/** Kinds whose per-student doc carries a `studentUid` field; the others are keyed by uid. */
const QUERY_BY_FIELD: ReadonlySet<CaseloadKind> = new Set([
  'quiz',
  'video-activity',
  'mini-app',
]);

const TITLE_FIELDS: Record<CaseloadKind, string[]> = {
  quiz: ['quizTitle', 'title'],
  'video-activity': ['assignmentName', 'activityTitle', 'title'],
  'guided-learning': ['title'],
  'mini-app': ['assignmentName', 'appTitle', 'title'],
  flashcards: ['title'],
  writing: ['title'],
};

const SESSION_FIELDS = [
  'teacherUid',
  'rosterIds',
  'classIds',
  'classId',
  'periodAccess',
  'individualTargeting',
  'studentTargetClassIds',
  'assignmentId',
  'createdAt',
  'startedAt',
  'openAt',
  'dueAt',
  'closeAt',
  'dueAtByClassId',
  'status',
  'endedAt',
  'workKind',
  'kind',
  'widgetKind',
  // Attempt caps, for attemptLimitOf.
  'sessionMode',
  'attemptLimit',
  'sessionOptions',
  'rules',
  'resultsVersion',
  'submissionsEnabled',
  'mode',
  // The rest of what the student's own page reads (buildAssignmentSummary).
  'accessMode',
  'studentAccess',
  'studentAccessFrom',
  'studentLetIn',
  'absentUntil',
  'studentWindows',
  'dueLocks',
  'acceptingResponses',
  'currentQuestionIndex',
  'assignmentMode',
  'requireSchoolProfile',
  'tabWarningsEnabled',
  ...new Set(Object.values(TITLE_FIELDS).flat()),
];

type Doc = Record<string, unknown>;

const asRecord = (v: unknown): Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Doc) : {};
const asString = (v: unknown): string => (typeof v === 'string' ? v : '');
const asStrings = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x !== '')
    : [];

/** Epoch ms from a number or a Firestore Timestamp; null otherwise. */
export function toMillis(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const r = asRecord(v);
  if (typeof r.toMillis === 'function') return (r.toMillis as () => number)();
  if (typeof r._seconds === 'number') return r._seconds * 1000;
  if (typeof r.seconds === 'number') return r.seconds * 1000;
  return null;
}

/** Deep copy with every Timestamp turned into epoch ms, so the callable returns plain JSON. */
export function plain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plain);
  if (typeof v !== 'object' || v === null) return v;
  const ms = typeof (v as Doc).toMillis === 'function' ? toMillis(v) : null;
  if (ms !== null) return ms;
  const out: Doc = {};
  for (const [k, val] of Object.entries(v)) out[k] = plain(val);
  return out;
}

/** 1 August, midnight Central, of the current school year (matches `schoolYearOf`). */
export function schoolYearStart(now: number): number {
  const start = Number(schoolYearOf(now).slice(0, 4));
  return Date.UTC(start, 7, 1, 5);
}

/** The id a student's pointer for this session is keyed by. */
export function pointerKey(kind: CaseloadKind, id: string, s: Doc): string {
  const own = kind === 'mini-app' ? asString(s.assignmentId) : '';
  return own || id;
}

/** The session reaches this Class through its class channel. */
export function sessionTargetsClass(
  s: Doc,
  classlinkClassId: string,
  rosterId: string
): boolean {
  const classIds = new Set([
    ...asStrings(s.classIds),
    ...asStrings([s.classId]),
  ]);
  if (classIds.has(classlinkClassId)) return true;
  if (asStrings(s.rosterIds).includes(rosterId)) return true;
  const access = asRecord(s.periodAccess);
  if (classlinkClassId in access) return true;
  return Object.values(access).some(
    (p) => asString(asRecord(p).rosterId) === rosterId
  );
}

/**
 * Whether one student was given this session in this Class: their own pointer decides
 * (a skip hides it, a pointer for this Class gives it), else the class channel does.
 */
export function assignedInClass(
  kind: CaseloadKind,
  sessionId: string,
  s: Doc,
  pointer: Doc | undefined,
  grant: Pick<SupportStaffGrant, 'teacherUid' | 'classlinkClassId' | 'rosterId'>
): boolean {
  const own =
    pointer &&
    !isForeignPointer(pointer, { sessionId, teacherUid: grant.teacherUid })
      ? pointer
      : undefined;
  if (own?.excluded === true) return false;
  const viaClass = sessionTargetsClass(
    s,
    grant.classlinkClassId,
    grant.rosterId
  );
  const pointerClass = own ? asString(own.classId) : '';
  if (own && (!pointerClass || pointerClass === grant.classlinkClassId))
    return pointerClass ? true : viaClass;
  if (s.individualTargeting === true) return false;
  // A narrowed Class reaches only the students with a pointer.
  if (asStrings(s.studentTargetClassIds).includes(grant.classlinkClassId))
    return false;
  void kind;
  return viaClass;
}

export interface CaseloadStudent {
  sourcedId: string;
  givenName: string;
  familyName: string;
}

export interface CaseloadWorkItem {
  kind: CaseloadKind;
  sessionId: string;
  title: string;
  createdAt: number | null;
  openAt: number | null;
  dueAt: number | null;
  closeAt: number | null;
  /** The caller's students in this Class who were given it. */
  studentIds: string[];
  /** Assigned after the caller was added and not opened yet (S23). */
  isNew: boolean;
}

export interface CaseloadClass {
  teacherUid: string;
  teacherName: string;
  rosterId: string;
  classlinkClassId: string;
  className: string;
  students: CaseloadStudent[];
  work: CaseloadWorkItem[];
}

export interface CaseloadDeps {
  now: number;
  classLive: ClassLive;
  studentUid: (sourcedId: string) => string;
  names: (sourcedIds: string[]) => Promise<Map<string, CaseloadStudent>>;
  teacherName: (uid: string) => Promise<string>;
}

interface ClassGroup {
  teacherUid: string;
  rosterId: string;
  classlinkClassId: string;
  studentIds: string[];
  /** The earliest add in this Class; older work is not marked new. */
  addedAt: number;
}

/** Each group cut to the students the live check still passes; groups left empty are dropped. */
export async function liveGroups(
  groups: ClassGroup[],
  classLive: ClassLive
): Promise<ClassGroup[]> {
  const checked = await Promise.all(
    groups.map(async (g) => {
      const keep = await Promise.all(
        g.studentIds.map((sid) => classLive({ ...g, studentSourcedId: sid }))
      );
      return { ...g, studentIds: g.studentIds.filter((_, i) => keep[i]) };
    })
  );
  return checked.filter((g) => g.studentIds.length > 0);
}

export function groupGrants(grants: SupportStaffGrant[]): ClassGroup[] {
  const groups = new Map<string, ClassGroup>();
  for (const g of grants) {
    const key = `${g.teacherUid}/${g.rosterId}/${g.classlinkClassId}`;
    const group = groups.get(key) ?? {
      teacherUid: g.teacherUid,
      rosterId: g.rosterId,
      classlinkClassId: g.classlinkClassId,
      studentIds: [],
      addedAt: g.addedAt,
    };
    if (!group.studentIds.includes(g.studentSourcedId))
      group.studentIds.push(g.studentSourcedId);
    group.addedAt = Math.min(group.addedAt, g.addedAt);
    groups.set(key, group);
  }
  return [...groups.values()];
}

async function loadSeen(db: Firestore, staffEmail: string, now: number) {
  const snap = await db
    .collection(SUPPORT_STAFF_SEEN_COLLECTION)
    .doc(staffEmail)
    .get();
  const data = snap.data();
  if (!data || data.schoolYear !== schoolYearOf(now)) return {};
  return asRecord(data.seen);
}

export const seenKey = (kind: CaseloadKind, sessionId: string) =>
  `${kind}:${sessionId}`;

/** Every pointer a student holds, by pointer key. */
async function loadPointers(
  db: Firestore,
  studentUid: string
): Promise<Map<string, Doc>> {
  const snap = await db
    .collection('student_assignments')
    .doc(studentUid)
    .collection('items')
    .get();
  return new Map(snap.docs.map((d) => [d.id, d.data()]));
}

/** Where each kind keeps the teacher's assignment docs; an assignment's `sessionId`, else its id, names the session. */
const ASSIGNMENT_COLLECTION: Record<CaseloadKind, string> = {
  quiz: 'quiz_assignments',
  'video-activity': 'video_activity_assignments',
  'guided-learning': 'guided_learning_assignments',
  'mini-app': 'miniapp_assignments',
  flashcards: 'flashcard_assignments',
  writing: 'writing_assignment_records',
};

/** This school year's sessions, found through the teacher's assignment docs so old history is never read. */
export async function loadTeacherSessions(
  db: Firestore,
  kind: CaseloadKind,
  teacherUid: string,
  since: number
): Promise<{ id: string; data: Doc }[]> {
  const col = db
    .collection('users')
    .doc(teacherUid)
    .collection(ASSIGNMENT_COLLECTION[kind]);
  // Firestore orders values by type, so a number bound and a Timestamp bound each match only their own type.
  const snaps = await Promise.all(
    [since, Timestamp.fromMillis(since)].map((bound) =>
      col.where('createdAt', '>=', bound).select('sessionId', 'createdAt').get()
    )
  );
  const createdBySession = new Map<string, number | null>();
  for (const d of snaps.flatMap((s) => s.docs)) {
    const sid = asString(d.get('sessionId')) || d.id;
    createdBySession.set(sid, toMillis(d.get('createdAt')));
  }
  const ids = [...createdBySession.keys()];
  const sessions = db.collection(SESSION_COLLECTION[kind]);
  const out: { id: string; data: Doc }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const docs = await db.getAll(...chunk.map((id) => sessions.doc(id)), {
      fieldMask: [...SESSION_FIELDS],
    });
    for (const d of docs) {
      const data = d.data();
      if (!data || data.teacherUid !== teacherUid) continue;
      // Quiz sessions carry no createdAt; the assignment's stands in.
      out.push({
        id: d.id,
        data:
          data.createdAt === undefined
            ? { ...data, createdAt: createdBySession.get(d.id) ?? null }
            : data,
      });
    }
  }
  return out;
}

export const titleOf = (kind: CaseloadKind, s: Doc) =>
  TITLE_FIELDS[kind].map((f) => asString(s[f])).find((t) => t) ?? '';

type KindSession = { kind: CaseloadKind; id: string; data: Doc };

/** Every kind's sessions this school year, loaded once per teacher. */
export function teacherSessions(
  db: Firestore,
  groups: ClassGroup[],
  since: number
): Map<string, Promise<KindSession[]>> {
  const out = new Map<string, Promise<KindSession[]>>();
  for (const teacherUid of new Set(groups.map((g) => g.teacherUid))) {
    out.set(
      teacherUid,
      Promise.all(
        CASELOAD_KINDS.map(async (kind) =>
          (await loadTeacherSessions(db, kind, teacherUid, since)).map((s) => ({
            kind,
            ...s,
          }))
        )
      ).then((lists) => lists.flat())
    );
  }
  return out;
}

/** The caller's Classes, their attached students and the work each was given (S3, S4, S23). */
export async function buildCaseload(
  db: Firestore,
  staffEmail: string,
  deps: CaseloadDeps
): Promise<{ classes: CaseloadClass[] }> {
  const grants = await loadStaffGrants(db, staffEmail, deps.now);
  if (grants.length === 0) return { classes: [] };
  const groups = await liveGroups(groupGrants(grants), deps.classLive);
  if (groups.length === 0) return { classes: [] };
  const since = schoolYearStart(deps.now);
  const allStudentIds = [...new Set(groups.flatMap((g) => g.studentIds))];

  const sessionsByTeacher = teacherSessions(db, groups, since);
  const pointersByStudent = new Map(
    await Promise.all(
      allStudentIds.map(
        async (sid) =>
          [sid, await loadPointers(db, deps.studentUid(sid))] as const
      )
    )
  );
  const [seen, names] = await Promise.all([
    loadSeen(db, staffEmail, deps.now),
    deps.names(allStudentIds),
  ]);

  const classes = await Promise.all(
    groups.map(async (group): Promise<CaseloadClass> => {
      const [roster, teacherName, sessions] = await Promise.all([
        db.doc(`users/${group.teacherUid}/rosters/${group.rosterId}`).get(),
        deps.teacherName(group.teacherUid),
        sessionsByTeacher.get(group.teacherUid) ?? Promise.resolve([]),
      ]);
      const work: CaseloadWorkItem[] = [];
      for (const { kind, id, data } of sessions) {
        const key = pointerKey(kind, id, data);
        const studentIds = group.studentIds.filter((sid) =>
          assignedInClass(
            kind,
            id,
            data,
            pointersByStudent.get(sid)?.get(key),
            { ...group }
          )
        );
        if (studentIds.length === 0) continue;
        const createdAt = toMillis(data.createdAt) ?? toMillis(data.startedAt);
        work.push({
          kind,
          sessionId: id,
          title: titleOf(kind, data),
          createdAt,
          openAt: toMillis(data.openAt),
          dueAt: toMillis(data.dueAt),
          closeAt: toMillis(data.closeAt),
          studentIds,
          isNew:
            !(seenKey(kind, id) in seen) &&
            (createdAt === null || createdAt >= group.addedAt),
        });
      }
      work.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      return {
        teacherUid: group.teacherUid,
        teacherName,
        rosterId: group.rosterId,
        classlinkClassId: group.classlinkClassId,
        className: asString(roster.get('name')) || 'Class',
        students: group.studentIds.map(
          (sid) =>
            names.get(sid) ?? { sourcedId: sid, givenName: '', familyName: '' }
        ),
        work,
      };
    })
  );
  classes.sort(
    (a, b) =>
      a.className.localeCompare(b.className, undefined, { numeric: true }) ||
      a.teacherName.localeCompare(b.teacherName)
  );
  return { classes };
}

export interface CaseloadWorkInput {
  teacherUid: string;
  rosterId: string;
  kind: CaseloadKind;
  sessionId: string;
  /** A poll that already holds the questions skips re-reading them. */
  skipQuestions?: boolean;
  /** One student's drilldown: that row also carries its item-by-item detail. */
  studentSourcedId?: string;
}

const MAX_ID = 200;
export const cleanId = (v: unknown): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length <= MAX_ID && !s.includes('/') ? s : '';
};

export function parseWorkInput(raw: unknown): CaseloadWorkInput {
  const r = asRecord(raw);
  const teacherUid = cleanId(r.teacherUid);
  const rosterId = cleanId(r.rosterId);
  const sessionId = cleanId(r.sessionId);
  const kind = CASELOAD_KINDS.find((k) => k === r.kind);
  if (!teacherUid || !rosterId || !sessionId || !kind) {
    throw new HttpsError('invalid-argument', 'Invalid work request.');
  }
  return {
    teacherUid,
    rosterId,
    kind,
    sessionId,
    ...(r.skipQuestions === true ? { skipQuestions: true } : {}),
    ...(cleanId(r.studentSourcedId)
      ? { studentSourcedId: cleanId(r.studentSourcedId) }
      : {}),
  };
}

export type CaseloadRowStatus = 'notStarted' | 'inProgress' | 'done';

export interface CaseloadWorkRow {
  sourcedId: string;
  status: CaseloadRowStatus;
  /** Rounded percent; null when there is no score yet. */
  percent: number | null;
  /** A written answer still needs the teacher's grade. */
  awaitingGrade: boolean;
  submittedAt: number | null;
  /** Answers saved so far, for live progress. */
  answered: number | null;
  /** How far the student is, counted the way the kind's monitor counts it. */
  progress: CaseloadProgress | null;
  /** When the student last did something on this work. */
  activeAt: number | null;
  /** Quiz: the student's response, timestamps as ms, for the shared answer view. */
  response: Doc | null;
  /** Sent only for the student a drilldown names: cards, slides or video answers one by one. */
  detail?: CaseloadDetailItem[] | null;
}

export interface CaseloadWorkResult {
  kind: CaseloadKind;
  sessionId: string;
  title: string;
  dueAt: number | null;
  rows: CaseloadWorkRow[];
  /** Quiz: every one of the caller's students has submitted, so answers and the key show. */
  answersShown: boolean;
  /** Quiz: the questions as frozen at assign time; null when they can't be read or aren't shown yet. */
  questions: unknown[] | null;
  /** Quiz: what the client needs to number questions in each student's own order; sent with `questions`. */
  questionOrder?: CaseloadQuestionOrder | null;
}

/** A served question's id and stimuli, the only parts the student's shuffle reads. */
export interface CaseloadOrderQuestion {
  id: string;
  stimulusIds?: string[];
  modifiedStimulusIds?: string[];
  modifiedLevel2?: { stimulusIds?: string[] };
}

/** The session's served questions in order, and whether each student's device shuffles them. */
export interface CaseloadQuestionOrder {
  questions: CaseloadOrderQuestion[];
  shuffle: boolean;
  sections?: unknown[];
}

const idList = (v: unknown): string[] | undefined => {
  const ids = asStrings(v);
  return ids.length > 0 ? ids : undefined;
};

/** The order inputs from a session whose content is folded in; no answer key leaves. */
export function questionOrderOf(full: Doc): CaseloadQuestionOrder {
  const questions = (
    Array.isArray(full.publicQuestions) ? full.publicQuestions : []
  ).flatMap((raw): CaseloadOrderQuestion[] => {
    const q = asRecord(raw);
    const id = asString(q.id);
    if (!id) return [];
    const out: CaseloadOrderQuestion = { id };
    const stimulusIds = idList(q.stimulusIds);
    if (stimulusIds) out.stimulusIds = stimulusIds;
    const modified = idList(q.modifiedStimulusIds);
    if (modified) out.modifiedStimulusIds = modified;
    const level2 = idList(asRecord(q.modifiedLevel2).stimulusIds);
    if (level2) out.modifiedLevel2 = { stimulusIds: level2 };
    return [out];
  });
  // Only a student-paced attempt shuffles per student, as on the device.
  const shuffle =
    full.sessionMode === 'student' && full.shuffleQuestions === true;
  return {
    questions,
    shuffle,
    ...(shuffle && Array.isArray(full.sections)
      ? { sections: full.sections }
      : {}),
  };
}

/** The grant's Class is still the teacher's and still enrolls its student (see classStillTaught). */
export type ClassLive = (
  grant: Pick<
    SupportStaffGrant,
    'teacherUid' | 'rosterId' | 'classlinkClassId' | 'studentSourcedId'
  >
) => Promise<boolean>;

export interface WorkDeps {
  now: number;
  classLive: ClassLive;
  studentUid: (sourcedId: string) => string;
  /** Quiz questions from the copy frozen at assign time. */
  quizQuestions: (
    teacherUid: string,
    sessionId: string,
    session: Doc
  ) => Promise<unknown[] | null>;
  /** The session with its student-facing questions folded in, for `questionOrder`. */
  sessionContent?: (ref: DocumentReference, session: Doc) => Promise<Doc>;
  /** The gradebook's per-kind scorer, or null for work it doesn't score. */
  scorer: (
    kind: CaseloadKind,
    sessionId: string
  ) => Promise<
    | ((
        uid: string,
        doc: Doc,
        docId: string
      ) => {
        state: string;
        rawPct: number | null;
        submittedAt: number | null;
      } | null)
    | null
  >;
}

export async function studentDoc(
  db: Firestore,
  kind: CaseloadKind,
  sessionId: string,
  uid: string
): Promise<{ id: string; data: Doc } | null> {
  const col = db
    .collection(SESSION_COLLECTION[kind])
    .doc(sessionId)
    .collection(STUDENT_SUBCOLLECTION[kind]);
  if (!QUERY_BY_FIELD.has(kind)) {
    const snap = await col.doc(uid).get();
    return snap.exists ? { id: snap.id, data: snap.data() ?? {} } : null;
  }
  const snap = await col.where('studentUid', '==', uid).get();
  if (snap.empty) return null;
  const docs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  const rank = (d: Doc) =>
    toMillis(d.submittedAt) ??
    toMillis(d.completedAt) ??
    toMillis(d.lastActivityAt) ??
    toMillis(d.updatedAt) ??
    toMillis(d.joinedAt) ??
    0;
  return (
    docs.find((d) => d.id === uid) ??
    docs.sort((a, b) => rank(b.data) - rank(a.data))[0]
  );
}

/** What the shared answer view reads; a join PIN, device signals and recordings never leave the server. */
export const RESPONSE_FIELDS = [
  'studentUid',
  'status',
  'answers',
  'servedQuestionIds',
  'grading',
  'submittedAt',
  'completedAt',
  'joinedAt',
  'completedAttempts',
  'countedChoices',
] as const;

export const pick = (d: Doc, fields: readonly string[]): Doc =>
  Object.fromEntries(fields.filter((f) => f in d).map((f) => [f, d[f]]));

const answeredCount = (d: Doc): number | null =>
  Array.isArray(d.answers) ? d.answers.length : null;

type Scorer = Awaited<ReturnType<WorkDeps['scorer']>>;

/** What progress reads beyond the student's own doc. */
export interface RowProgressInput {
  kind: CaseloadKind;
  info: SessionProgressInfo | null;
  /** Guided Learning's slide progress doc. */
  gl?: Doc | null;
}

/** One student's status and score on one piece of work, from their own doc. */
export function workRow(
  sid: string,
  uid: string,
  found: { id: string; data: Doc } | null,
  score: Scorer,
  p?: RowProgressInput
): CaseloadWorkRow {
  const gl = p?.gl ?? null;
  const progress = p
    ? progressOf(p.kind, found?.data ?? null, p.info, gl)
    : null;
  const activeAt = p ? activeAtOf(p.kind, found?.data ?? null, gl) : null;
  if (!found)
    return {
      sourcedId: sid,
      // Guided Learning writes its response at the end; slide progress shows the work started or finished.
      status: gl
        ? gl.completed === true
          ? 'done'
          : 'inProgress'
        : 'notStarted',
      percent: null,
      awaitingGrade: false,
      submittedAt: null,
      answered: null,
      progress,
      activeAt,
      response: null,
    };
  const scored = score ? score(uid, found.data, found.id) : null;
  const submittedAt =
    scored?.submittedAt ??
    toMillis(found.data.submittedAt) ??
    toMillis(found.data.completedAt);
  const done =
    scored?.state === 'scored' ||
    scored?.state === 'awaiting-grade' ||
    (!scored && submittedAt !== null) ||
    asString(found.data.status) === 'completed';
  return {
    sourcedId: sid,
    status: done ? 'done' : 'inProgress',
    percent: done && scored?.rawPct != null ? Math.round(scored.rawPct) : null,
    awaitingGrade: scored?.state === 'awaiting-grade',
    submittedAt,
    answered: answeredCount(found.data),
    progress,
    activeAt,
    response: null,
  };
}

/** Results and live progress for one piece of work, only for the caller's students (S3, S4, S6). */
export async function buildCaseloadWork(
  db: Firestore,
  staffEmail: string,
  input: CaseloadWorkInput,
  deps: WorkDeps
): Promise<CaseloadWorkResult> {
  const grants = (await loadStaffGrants(db, staffEmail, deps.now)).filter(
    (g) => g.teacherUid === input.teacherUid && g.rosterId === input.rosterId
  );
  const denied = () =>
    new HttpsError('permission-denied', 'Not assigned to your students.');
  // A roster re-linked mid-year can hold grants for two classes; each is checked on its own.
  const groups = groupGrants(grants);
  if (groups.length === 0) throw denied();

  const sessionRef = db
    .collection(SESSION_COLLECTION[input.kind])
    .doc(input.sessionId);
  const sessionSnap = await sessionRef.get();
  const session = sessionSnap.data();
  if (!session || asString(session.teacherUid) !== input.teacherUid)
    throw denied();
  const createdAt = toMillis(session.createdAt) ?? toMillis(session.startedAt);
  if (createdAt !== null && createdAt < schoolYearStart(deps.now))
    throw denied();
  const key = pointerKey(input.kind, input.sessionId, session);
  const live = await liveGroups(groups, deps.classLive);
  const pairs = live.flatMap((g) =>
    g.studentIds.map((sid) => ({ sid, group: g }))
  );
  const attached = await Promise.all(
    pairs.map(async ({ sid, group }) => {
      const uid = deps.studentUid(sid);
      const pointer = await db
        .collection('student_assignments')
        .doc(uid)
        .collection('items')
        .doc(key)
        .get();
      return assignedInClass(
        input.kind,
        input.sessionId,
        session,
        pointer.data(),
        group
      )
        ? { sid, uid }
        : null;
    })
  );
  const students = attached.filter(
    (s): s is { sid: string; uid: string } => s !== null
  );
  if (students.length === 0) throw denied();

  const [score, info] = await Promise.all([
    deps.scorer(input.kind, input.sessionId),
    sessionProgressInfo(input.kind, sessionRef, session).catch(() => null),
  ]);
  const docs = new Map<string, Doc>();
  const rows = await Promise.all(
    students.map(async ({ sid, uid }): Promise<CaseloadWorkRow> => {
      const [found, gl] = await Promise.all([
        studentDoc(db, input.kind, input.sessionId, uid),
        input.kind === 'guided-learning'
          ? readGlProgress(db, input.sessionId, uid)
          : null,
      ]);
      if (found) docs.set(sid, found.data);
      const row = workRow(sid, uid, found, score, {
        kind: input.kind,
        info,
        gl,
      });
      return sid === input.studentSourcedId
        ? {
            ...row,
            detail: detailOf(input.kind, found?.data ?? null, info, gl),
          }
        : row;
    })
  );
  // The key and answers show only once every one of the caller's students has submitted (S6).
  const answersShown =
    input.kind === 'quiz' && rows.every((r) => r.status === 'done');
  const questions =
    answersShown && !input.skipQuestions
      ? await deps.quizQuestions(input.teacherUid, input.sessionId, session)
      : null;
  const questionOrder =
    questions && deps.sessionContent
      ? questionOrderOf(await deps.sessionContent(sessionRef, session))
      : null;
  return {
    kind: input.kind,
    sessionId: input.sessionId,
    title: titleOf(input.kind, session),
    dueAt: toMillis(session.dueAt),
    rows: answersShown
      ? rows.map((r) => {
          const d = docs.get(r.sourcedId);
          return d
            ? { ...r, response: plain(pick(d, RESPONSE_FIELDS)) as Doc }
            : r;
        })
      : rows,
    answersShown,
    questions,
    questionOrder,
  };
}

/** Stands in for the student's uid in a caseload session view, so staff never see it. */
export const CASELOAD_STUDENT_KEY = 'caseload-student';

const PER_STUDENT_MAPS = [
  'studentAccess',
  'studentAccessFrom',
  'studentLetIn',
  'absentUntil',
  'pausedStudents',
] as const;

/** Focus mode options and the attempt cap: the only sub-keys the student's page reads (useStudentAssignments). */
const OPTION_KEYS = [
  'attemptLimit',
  'requireSchoolProfile',
  'tabWarningsEnabled',
] as const;

/** Copies only the listed keys that are set; undefined when none are. */
function pickKeys(v: unknown, keys: readonly string[]): Doc | undefined {
  const r = asRecord(v);
  const out: Doc = {};
  for (const k of keys) if (r[k] !== undefined) out[k] = r[k];
  return Object.keys(out).length ? out : undefined;
}

/** A session as the student's page reads it: top-level times in ms, per-student maps cut to this student. */
export function studentSessionView(data: Doc, uid: string): Doc {
  const out: Doc = {};
  for (const [k, v] of Object.entries(data)) {
    if (k === 'teacherUid') continue;
    out[k] = typeof asRecord(v).toMillis === 'function' ? toMillis(v) : v;
  }
  const options = pickKeys(data.sessionOptions, OPTION_KEYS);
  if (options) out.sessionOptions = options;
  else delete out.sessionOptions;
  const rulesOptions = pickKeys(
    asRecord(data.rules).sessionOptions,
    OPTION_KEYS
  );
  const rules = {
    ...pickKeys(data.rules, ['attemptLimit']),
    ...(rulesOptions ? { sessionOptions: rulesOptions } : {}),
  };
  // A Check's rules must stay present even when empty: their absence means one attempt.
  if ('rules' in data && data.rules) out.rules = rules;
  else delete out.rules;
  for (const field of PER_STUDENT_MAPS) {
    if (!(field in out)) continue;
    const own = asRecord(out[field])[uid];
    if (own === undefined) delete out[field];
    else out[field] = { [CASELOAD_STUDENT_KEY]: own };
  }
  return out;
}

const POINTER_FIELDS = [
  'classId',
  'openAt',
  'closeAt',
  'dueAt',
  'override',
] as const;

export function pointerView(pointer: Doc | undefined): Doc | null {
  if (!pointer || pointer.excluded === true) return null;
  const out: Doc = {};
  for (const k of POINTER_FIELDS) {
    if (pointer[k] === undefined) continue;
    out[k] =
      k === 'override' || k === 'classId' ? pointer[k] : toMillis(pointer[k]);
  }
  return out;
}

export interface CaseloadStudentWork extends Omit<
  CaseloadWorkItem,
  'studentIds'
> {
  /** The teacher ended it, or its close time has passed. */
  closed: boolean;
  /** The session fields the student's own page reads, with only this student's entries in per-student maps. */
  session: Doc;
  /** This student's own pointer (dates and overrides), if the teacher set one. */
  pointer: Doc | null;
  status: CaseloadRowStatus;
  percent: number | null;
  awaitingGrade: boolean;
  submittedAt: number | null;
  /** Multi-attempt work: the cap (null = unlimited); absent when retakes don't apply. */
  attemptLimit?: number | null;
  /** Attempts submitted so far, with attemptLimit. */
  attemptsUsed?: number;
  /** Another attempt waits on the teacher. */
  retakeBlocked?: true;
}

const positive = (v: unknown): number | null =>
  typeof v === 'number' && v > 0 ? v : null;
const counted = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;

/** The attempt cap each kind's join reads (mirrors attemptLimitOf in hooks/useStudentAssignments.ts). */
export function attemptLimitOf(
  kind: CaseloadKind,
  session: Doc
): number | null | undefined {
  switch (kind) {
    case 'quiz':
      return session.sessionMode === 'student'
        ? positive(session.attemptLimit)
        : undefined;
    case 'video-activity':
      return positive(asRecord(session.sessionOptions).attemptLimit);
    case 'flashcards':
      if (session.kind !== 'check') return undefined;
      return session.rules ? positive(asRecord(session.rules).attemptLimit) : 1;
    case 'mini-app':
      return session.resultsVersion === 2 &&
        session.submissionsEnabled === true &&
        session.mode !== 'view-only'
        ? positive(session.attemptLimit)
        : undefined;
    default:
      return undefined;
  }
}

/** Attempts used, as each kind's join counts them (mirrors attemptFields in hooks/useStudentTurnIns.ts). */
export function attemptsUsedOf(
  kind: CaseloadKind,
  d: Doc
): { attemptsUsed: number; retakeBlocked?: true } {
  switch (kind) {
    case 'quiz':
      return {
        attemptsUsed: Math.max(
          counted(d.completedAttempts) + counted(d.discardedAttempts),
          d.status === 'completed' ? 1 : 0
        ),
      };
    case 'video-activity':
      return {
        attemptsUsed: Math.max(
          counted(d.completedAttempts),
          toMillis(d.completedAt) !== null ? 1 : 0
        ),
      };
    case 'flashcards':
      return {
        attemptsUsed: Math.max(counted(d.completedAttempts), 1),
        ...(d.forcedSubmit === 'tab' ? { retakeBlocked: true as const } : {}),
      };
    case 'mini-app':
      return { attemptsUsed: Math.max(counted(d.attemptCount), 1) };
    default:
      return { attemptsUsed: 0 };
  }
}

export interface CaseloadStudentClass {
  teacherUid: string;
  teacherName: string;
  rosterId: string;
  classlinkClassId: string;
  className: string;
  /** The teacher's Class page copy (Agenda and links) as stored; the client cleans it. */
  classPage: Doc | null;
  work: CaseloadStudentWork[];
}

const CLASS_PAGE_FIELDS = ['teacherName', 'agenda', 'pinnedLinks'] as const;

export function parseStudentInput(raw: unknown): string {
  const sid = cleanId(asRecord(raw).studentSourcedId);
  if (!sid) throw new HttpsError('invalid-argument', 'Invalid student.');
  return sid;
}

/** One attached student's work in each granted Class with their own status, and each Class's Agenda (CASELOAD_REDESIGN.md C5, C6). */
export async function buildCaseloadStudent(
  db: Firestore,
  staffEmail: string,
  studentSourcedId: string,
  deps: Omit<CaseloadDeps, 'names'> & Pick<WorkDeps, 'scorer'>
): Promise<{ classes: CaseloadStudentClass[] }> {
  const grants = (await loadStaffGrants(db, staffEmail, deps.now)).filter(
    (g) => g.studentSourcedId === studentSourcedId
  );
  const groups = await liveGroups(groupGrants(grants), deps.classLive);
  if (groups.length === 0)
    throw new HttpsError('permission-denied', 'Not attached to this student.');
  const uid = deps.studentUid(studentSourcedId);
  const sessionsByTeacher = teacherSessions(
    db,
    groups,
    schoolYearStart(deps.now)
  );
  const [pointers, seen] = await Promise.all([
    loadPointers(db, uid),
    loadSeen(db, staffEmail, deps.now),
  ]);
  // A session given in two of the student's Classes is read and scored once.
  const rows = new Map<
    string,
    Promise<{ row: CaseloadWorkRow; data: Doc | null }>
  >();
  const rowOf = (kind: CaseloadKind, id: string) => {
    const key = seenKey(kind, id);
    let row = rows.get(key);
    if (!row) {
      row = Promise.all([
        studentDoc(db, kind, id, uid),
        kind === 'guided-learning' ? readGlProgress(db, id, uid) : null,
      ]).then(async ([found, gl]) => ({
        row: workRow(
          studentSourcedId,
          uid,
          found,
          found ? await deps.scorer(kind, id) : null,
          { kind, info: null, gl }
        ),
        data: found?.data ?? null,
      }));
      rows.set(key, row);
    }
    return row;
  };

  const classes = await Promise.all(
    groups.map(async (group): Promise<CaseloadStudentClass> => {
      const [roster, teacherName, sessions, page] = await Promise.all([
        db.doc(`users/${group.teacherUid}/rosters/${group.rosterId}`).get(),
        deps.teacherName(group.teacherUid),
        sessionsByTeacher.get(group.teacherUid) ?? Promise.resolve([]),
        db
          .collection(CLASS_PAGES_COLLECTION)
          .doc(group.classlinkClassId)
          .collection(CLASS_PAGE_TEACHERS_SUBCOLLECTION)
          .doc(group.teacherUid)
          .get(),
      ]);
      const given = sessions.filter(({ kind, id, data }) =>
        assignedInClass(
          kind,
          id,
          data,
          pointers.get(pointerKey(kind, id, data)),
          group
        )
      );
      const work = await Promise.all(
        given.map(async ({ kind, id, data }): Promise<CaseloadStudentWork> => {
          const { row, data: own } = await rowOf(kind, id);
          const attemptLimit = attemptLimitOf(kind, data);
          const attempts =
            attemptLimit !== undefined && own
              ? { attemptLimit, ...attemptsUsedOf(kind, own) }
              : {};
          const createdAt =
            toMillis(data.createdAt) ?? toMillis(data.startedAt);
          const closeAt = toMillis(data.closeAt);
          return {
            kind,
            sessionId: id,
            title: titleOf(kind, data),
            createdAt,
            openAt: toMillis(data.openAt),
            dueAt:
              toMillis(asRecord(data.dueAtByClassId)[group.classlinkClassId]) ??
              toMillis(data.dueAt),
            closeAt,
            isNew:
              !(seenKey(kind, id) in seen) &&
              (createdAt === null || createdAt >= group.addedAt),
            closed:
              asString(data.status) === 'ended' ||
              toMillis(data.endedAt) !== null ||
              (closeAt !== null && closeAt <= deps.now),
            session: studentSessionView(data, uid),
            pointer: pointerView(pointers.get(pointerKey(kind, id, data))),
            status: row.status,
            percent: row.percent,
            awaitingGrade: row.awaitingGrade,
            submittedAt: row.submittedAt,
            ...attempts,
          };
        })
      );
      work.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      const pageData = page.data();
      return {
        teacherUid: group.teacherUid,
        teacherName,
        rosterId: group.rosterId,
        classlinkClassId: group.classlinkClassId,
        className: asString(roster.get('name')) || 'Class',
        classPage: pageData
          ? (plain(pick(pageData, CLASS_PAGE_FIELDS)) as Doc)
          : null,
        work,
      };
    })
  );
  classes.sort(
    (a, b) =>
      a.className.localeCompare(b.className, undefined, { numeric: true }) ||
      a.teacherName.localeCompare(b.teacherName)
  );
  return { classes };
}

/** S23: the caller opened this work; read-only View as sessions skip it. */
export async function markSeen(
  db: Firestore,
  staffEmail: string,
  input: CaseloadWorkInput,
  now: number
): Promise<void> {
  const ref = db.collection(SUPPORT_STAFF_SEEN_COLLECTION).doc(staffEmail);
  const year = schoolYearOf(now);
  const entry = { [seenKey(input.kind, input.sessionId)]: now };
  // A new school year starts the map over, so it never grows past one year.
  const sameYear = (await ref.get()).get('schoolYear') === year;
  await ref.set(
    { staffEmail, schoolYear: year, seen: entry },
    { merge: sameYear }
  );
}
