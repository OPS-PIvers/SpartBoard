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
} from '../shared/supportStaff';
import { loadStaffGrants } from './grants';
import {
  CLASS_PAGES_COLLECTION,
  CLASS_PAGE_TEACHERS_SUBCOLLECTION,
} from '../shared/course';
import { isForeignPointer } from '../shared/pointerOwnership';
import { qualifyClassId, rawClassId } from '../shared/districtClassId';
import {
  isOperatorEmail,
  issuerOrgForEmail,
  teacherIssuerOrgs,
} from '../issuerClassId';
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
import { withGradeDocs } from '../gradebook/gradeReaders';
import { asRecord } from '../utils/guards';
import {
  ASSIGNMENT_COLLECTION_BY_KIND,
  SESSION_COLLECTION_BY_KIND,
  STUDENT_ASSIGNMENT_KINDS,
} from '../studentAssignmentTargets';
import { withQuizStudentTimes } from '../quizStudentTimes';

export const CASELOAD_KINDS = STUDENT_ASSIGNMENT_KINDS;
export type CaseloadKind = (typeof CASELOAD_KINDS)[number];

export const SESSION_COLLECTION = SESSION_COLLECTION_BY_KIND;

const STUDENT_SUBCOLLECTION: Record<CaseloadKind, string> = {
  quiz: 'responses',
  'video-activity': 'responses',
  'guided-learning': 'responses',
  'mini-app': 'submissions',
  flashcards: 'progress',
  writing: 'responses',
};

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

export const SESSION_FIELDS = [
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
  'sessionMode',
  'attemptLimit',
  'sessionOptions',
  'rules',
  'resultsVersion',
  'submissionsEnabled',
  'mode',
  'accessMode',
  'studentTimesHidden',
  'studentAccess',
  'studentAccessFrom',
  'studentOwnTimes',
  'ownTimesTaken',
  'studentLetIn',
  'studentWorked',
  'pausedStudents',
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

const asString = (v: unknown): string => (typeof v === 'string' ? v : '');
const asStrings = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x !== '')
    : [];

export function toMillis(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const r = asRecord(v);
  if (typeof r.toMillis === 'function') return (r.toMillis as () => number)();
  if (typeof r._seconds === 'number') return r._seconds * 1000;
  if (typeof r.seconds === 'number') return r.seconds * 1000;
  return null;
}

export function plain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plain);
  if (typeof v !== 'object' || v === null) return v;
  const ms = typeof (v as Doc).toMillis === 'function' ? toMillis(v) : null;
  if (ms !== null) return ms;
  const out: Doc = {};
  for (const [k, val] of Object.entries(v)) out[k] = plain(val);
  return out;
}

export function schoolYearStart(now: number): number {
  const start = Number(schoolYearOf(now).slice(0, 4));
  return Date.UTC(start, 7, 1, 5);
}

export function pointerKey(kind: CaseloadKind, id: string, s: Doc): string {
  const own = kind === 'mini-app' ? asString(s.assignmentId) : '';
  return own || id;
}

export function sessionClassIdsIn(s: Doc, pointer?: Doc): string[] {
  return [
    ...asStrings(s.classIds),
    ...asStrings([s.classId]),
    ...Object.keys(asRecord(s.periodAccess)),
    ...asStrings(s.studentTargetClassIds),
    ...Object.keys(asRecord(s.dueAtByClassId)),
    ...asStrings([pointer?.classId]),
  ];
}

export function dueAtForClass(
  s: Doc,
  classlinkClassId: string,
  issuerOrgId: string | null = null
): number | null {
  const byClass = asRecord(s.dueAtByClassId);
  const key =
    classlinkClassId in byClass
      ? classlinkClassId
      : Object.keys(byClass).find(
          (k) => rawClassId(k, issuerOrgId) === classlinkClassId
        );
  return (key ? toMillis(byClass[key]) : null) ?? toMillis(s.dueAt);
}

export function sessionTargetsClass(
  s: Doc,
  classlinkClassId: string,
  rosterId: string,
  issuerOrgId: string | null = null
): boolean {
  const raw = (id: string) => rawClassId(id, issuerOrgId);
  const classIds = new Set(
    [...asStrings(s.classIds), ...asStrings([s.classId])].map(raw)
  );
  if (classIds.has(classlinkClassId)) return true;
  if (asStrings(s.rosterIds).includes(rosterId)) return true;
  const access = asRecord(s.periodAccess);
  if (Object.keys(access).some((k) => raw(k) === classlinkClassId)) return true;
  return Object.values(access).some(
    (p) => asString(asRecord(p).rosterId) === rosterId
  );
}

export function assignedInClass(
  kind: CaseloadKind,
  sessionId: string,
  s: Doc,
  pointer: Doc | undefined,
  grant: Pick<
    SupportStaffGrant,
    'teacherUid' | 'classlinkClassId' | 'rosterId'
  >,
  issuerOrgId: string | null = null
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
    grant.rosterId,
    issuerOrgId
  );
  const pointerClass = own
    ? rawClassId(asString(own.classId), issuerOrgId)
    : '';
  if (own && (!pointerClass || pointerClass === grant.classlinkClassId))
    return pointerClass ? true : viaClass;
  if (s.individualTargeting === true) return false;
  if (
    asStrings(s.studentTargetClassIds)
      .map((id) => rawClassId(id, issuerOrgId))
      .includes(grant.classlinkClassId)
  )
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
  studentIds: string[];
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
  addedAt: number;
}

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

export async function loadTeacherSessions(
  db: Firestore,
  kind: CaseloadKind,
  teacherUid: string,
  since: number
): Promise<{ id: string; data: Doc }[]> {
  const col = db
    .collection('users')
    .doc(teacherUid)
    .collection(ASSIGNMENT_COLLECTION_BY_KIND[kind]);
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
  const issuerOrgs = teacherIssuerOrgs(db);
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
      const issuerOrgId = await issuerOrgs(
        group.teacherUid,
        sessions.flatMap((x) => sessionClassIdsIn(x.data))
      );
      const work: CaseloadWorkItem[] = [];
      for (const { kind, id, data } of sessions) {
        const key = pointerKey(kind, id, data);
        const studentIds = group.studentIds.filter((sid) =>
          assignedInClass(
            kind,
            id,
            data,
            pointersByStudent.get(sid)?.get(key),
            { ...group },
            issuerOrgId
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
  skipQuestions?: boolean;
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
  percent: number | null;
  awaitingGrade: boolean;
  submittedAt: number | null;
  answered: number | null;
  progress: CaseloadProgress | null;
  activeAt: number | null;
  response: Doc | null;
  detail?: CaseloadDetailItem[] | null;
}

export interface CaseloadWorkResult {
  kind: CaseloadKind;
  sessionId: string;
  title: string;
  dueAt: number | null;
  rows: CaseloadWorkRow[];
  answersShown: boolean;
  questions: unknown[] | null;
  questionOrder?: CaseloadQuestionOrder | null;
}

export interface CaseloadOrderQuestion {
  id: string;
  stimulusIds?: string[];
  modifiedStimulusIds?: string[];
  modifiedLevel2?: { stimulusIds?: string[] };
}

export interface CaseloadQuestionOrder {
  questions: CaseloadOrderQuestion[];
  shuffle: boolean;
  sections?: unknown[];
}

const idList = (v: unknown): string[] | undefined => {
  const ids = asStrings(v);
  return ids.length > 0 ? ids : undefined;
};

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
  quizQuestions: (
    teacherUid: string,
    sessionId: string,
    session: Doc
  ) => Promise<unknown[] | null>;
  sessionContent?: (ref: DocumentReference, session: Doc) => Promise<Doc>;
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

export function gradedStudentDocs(
  db: Firestore,
  kind: CaseloadKind,
  sessionId: string,
  found: ({ id: string; data: Doc } | null)[]
): Promise<({ id: string; data: Doc } | null)[]> {
  return withGradeDocs(
    db,
    kind,
    db.collection(SESSION_COLLECTION[kind]).doc(sessionId),
    found
  );
}

export async function gradedStudentDoc(
  db: Firestore,
  kind: CaseloadKind,
  sessionId: string,
  uid: string
): Promise<{ id: string; data: Doc } | null> {
  const found = await studentDoc(db, kind, sessionId, uid);
  return (await gradedStudentDocs(db, kind, sessionId, [found]))[0];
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

export interface RowProgressInput {
  kind: CaseloadKind;
  info: SessionProgressInfo | null;
  gl?: Doc | null;
}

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
  const issuerOrgId = await teacherIssuerOrgs(db)(
    input.teacherUid,
    sessionClassIdsIn(session)
  );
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
        group,
        issuerOrgId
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
  const loaded = await Promise.all(
    students.map(({ uid }) =>
      Promise.all([
        studentDoc(db, input.kind, input.sessionId, uid),
        input.kind === 'guided-learning'
          ? readGlProgress(db, input.sessionId, uid)
          : null,
      ])
    )
  );
  const graded = await gradedStudentDocs(
    db,
    input.kind,
    input.sessionId,
    loaded.map(([found]) => found)
  );
  const rows = students.map(({ sid, uid }, i): CaseloadWorkRow => {
    const found = graded[i];
    const gl = loaded[i][1];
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
  });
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

export const CASELOAD_STUDENT_KEY = 'caseload-student';

const PER_STUDENT_MAPS = [
  'studentAccess',
  'studentAccessFrom',
  'studentOwnTimes',
  'ownTimesTaken',
  'studentLetIn',
  'studentWorked',
  'absentUntil',
  'pausedStudents',
] as const;

const OPTION_KEYS = [
  'attemptLimit',
  'requireSchoolProfile',
  'tabWarningsEnabled',
] as const;

function pickKeys(v: unknown, keys: readonly string[]): Doc | undefined {
  const r = asRecord(v);
  const out: Doc = {};
  for (const k of keys) if (r[k] !== undefined) out[k] = r[k];
  return Object.keys(out).length ? out : undefined;
}

export function studentSessionView(data: Doc, uid: string): Doc {
  const out: Doc = {};
  for (const [k, v] of Object.entries(data)) {
    if (k === 'teacherUid' || k === 'studentTimesHidden') continue;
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
  closed: boolean;
  session: Doc;
  pointer: Doc | null;
  status: CaseloadRowStatus;
  percent: number | null;
  awaitingGrade: boolean;
  submittedAt: number | null;
  attemptLimit?: number | null;
  attemptsUsed?: number;
  retakeBlocked?: true;
}

const positive = (v: unknown): number | null =>
  typeof v === 'number' && v > 0 ? v : null;
const counted = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;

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
  classPage: Doc | null;
  work: CaseloadStudentWork[];
}

const CLASS_PAGE_FIELDS = ['teacherName', 'agenda', 'pinnedLinks'] as const;

export function parseStudentInput(raw: unknown): string {
  const sid = cleanId(asRecord(raw).studentSourcedId);
  if (!sid) throw new HttpsError('invalid-argument', 'Invalid student.');
  return sid;
}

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
  const issuerOrgs = teacherIssuerOrgs(db);
  const [pointers, seen, pageOrgId] = await Promise.all([
    loadPointers(db, uid),
    loadSeen(db, staffEmail, deps.now),
    isOperatorEmail(staffEmail) ? null : issuerOrgForEmail(db, staffEmail),
  ]);
  const rows = new Map<
    string,
    Promise<{ row: CaseloadWorkRow; data: Doc | null }>
  >();
  const rowOf = (kind: CaseloadKind, id: string) => {
    const key = seenKey(kind, id);
    let row = rows.get(key);
    if (!row) {
      row = Promise.all([
        gradedStudentDoc(db, kind, id, uid),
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
          .doc(qualifyClassId(pageOrgId, group.classlinkClassId))
          .collection(CLASS_PAGE_TEACHERS_SUBCOLLECTION)
          .doc(group.teacherUid)
          .get(),
      ]);
      const issuerOrgId = await issuerOrgs(
        group.teacherUid,
        sessions.flatMap((x) => sessionClassIdsIn(x.data))
      );
      const given = sessions.filter(({ kind, id, data }) =>
        assignedInClass(
          kind,
          id,
          data,
          pointers.get(pointerKey(kind, id, data)),
          group,
          issuerOrgId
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
            dueAt: dueAtForClass(data, group.classlinkClassId, issuerOrgId),
            closeAt,
            isNew:
              !(seenKey(kind, id) in seen) &&
              (createdAt === null || createdAt >= group.addedAt),
            closed:
              asString(data.status) === 'ended' ||
              toMillis(data.endedAt) !== null ||
              (closeAt !== null && closeAt <= deps.now),
            session: studentSessionView(
              await withQuizStudentTimes(
                db.collection(SESSION_COLLECTION[kind]).doc(id),
                data,
                undefined,
                uid
              ),
              uid
            ),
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

export async function markSeen(
  db: Firestore,
  staffEmail: string,
  input: CaseloadWorkInput,
  now: number
): Promise<void> {
  const ref = db.collection(SUPPORT_STAFF_SEEN_COLLECTION).doc(staffEmail);
  const year = schoolYearOf(now);
  const entry = { [seenKey(input.kind, input.sessionId)]: now };
  const sameYear = (await ref.get()).get('schoolYear') === year;
  await ref.set(
    { staffEmail, schoolYear: year, seen: entry },
    { merge: sameYear }
  );
}
