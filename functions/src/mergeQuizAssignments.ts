// Teacher merges finished assignments of one quiz into one; student work, attempts and grades move to the kept assignment.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import { randomUUID } from 'node:crypto';
import './functionsInit';
import { ALLOWED_ORIGINS, encodeResponseKeySegment } from './classlinkShared';
import { assertViewAsAllowed, readViewAsClaim } from './viewAsGuard';
import { loadSessionContext } from './gradebook/gradeIndex';
import { isReviewQuiz, keyQuestions } from './gradebook/gradeRowMath';
import type { GroupQuestion } from './plcAssessmentMath';
import { STUDENT_PSEUDONYM_HMAC_SECRET } from './secrets';
import {
  pointerRefsFromAssignment,
  uidForRef,
} from './studentAssignmentTargets';
import { STUDENT_VERSIONS_COLLECTION } from './supportStaff/shared.gen';

type Firestore = admin.firestore.Firestore;
type DocRef = admin.firestore.DocumentReference;
type Doc = Record<string, unknown>;

export const MAX_MERGE_ASSIGNMENTS = 10;
export const MAX_MERGE_RESPONSES = 600;
const MEDIA_ROOT = 'quiz_response_media';
const SESSIONS = 'quiz_sessions';
const LEDGER = 'quiz_attempt_ledger';
const MARKS = 'gradebook_marks';
const COLUMNS = 'gradebook_columns';
const TOOL_COLUMNS = 'lti_tool_columns';
const NORMING = 'plc_norming_sources';
const POINTERS_ROOT = 'student_assignments';
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const POOL = 8;
const MERGE_TIMEOUT_S = 540;
// Ends with the function's timeout, so a retry after a stopped merge is never refused.
export const MERGE_LOCK_MS = MERGE_TIMEOUT_S * 1000;

/** Why a set of assignments can't be merged; the client words each one. */
export type MergeBlock =
  | 'not-found'
  | 'different-quiz'
  | 'changed-questions'
  | 'different-settings'
  | 'still-open'
  | 'student-working'
  | 'paper'
  | 'view-only'
  | 'review'
  | 'classroom'
  | 'schoology-link'
  | 'plc'
  | 'plc-norming'
  | 'too-many'
  | 'student-pass'
  | 'schoology-many';

export interface MergeCell {
  state: string;
  /** Rounded percent, or null while it waits on a grade. */
  pct: number | null;
  submittedAt: number | null;
  attempts: number;
}

export interface MergeConflict {
  responseKey: string;
  studentUid: string;
  results: Record<string, MergeCell>;
  /** The result kept unless the teacher picks another: the latest submitted. */
  suggested: string;
}

export interface MergeAssignmentSummary {
  id: string;
  createdAt: number;
  students: number;
  classIds: string[];
  schoology: boolean;
}

export type MergePreview =
  | { ok: false; block: MergeBlock; assignmentId?: string }
  | {
      ok: true;
      targetId: string;
      assignments: MergeAssignmentSummary[];
      conflicts: MergeConflict[];
    };

export interface MergeApplied {
  targetId: string;
  merged: number;
}

export interface MergeCaller {
  uid: string;
  email: string;
  anonymous: boolean;
  studentRole: boolean;
}

/** Everything outside Firestore documents, so tests can stand in for it. */
export interface MergeDeps {
  db: Firestore;
  /** Names of a doc's subcollections. */
  subcollections: (ref: DocRef) => Promise<string[]>;
  /** Deletes a doc and everything under it. */
  deleteTree: (ref: DocRef) => Promise<void>;
  /** Copies every Storage object under one prefix to another. */
  copyPrefix: (from: string, to: string) => Promise<void>;
  /** Deletes every Storage object under one prefix. */
  deletePrefix: (prefix: string) => Promise<void>;
  /** Pointer doc ids for every student the assignment targets or skips. */
  pointerUids: (assignment: Doc) => string[];
  now: () => number;
}

interface Loaded {
  id: string;
  assignmentRef: DocRef;
  sessionRef: DocRef;
  assignment: Doc;
  session: Doc;
  questions: GroupQuestion[];
  responses: Map<string, Doc>;
  schoology: boolean;
  norming: boolean;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const rec = (v: unknown): Doc =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Doc) : {};
const millis = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const t = v as { toMillis?: () => number } | null;
  return t && typeof t.toMillis === 'function' ? t.toMillis() : null;
};

/** What decides scoring: the answer key, bank draws and sections, never wording. */
export function questionFingerprint(
  questions: readonly GroupQuestion[],
  session: Doc
): string {
  const sort = (xs: readonly string[] | undefined) => [...(xs ?? [])].sort();
  const qs = [...questions]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((q) => [
      q.id,
      q.type,
      q.points,
      sort(q.choices),
      q.correctAnswer,
      sort(q.alternateAnswers),
      (q.blankAlternates ?? []).map((b) => sort(b.answers)),
      q.allowPartialCredit,
      sort(q.rubricCriterionIds),
      q.calc ?? null,
    ]);
  const slots = (Array.isArray(session.bankSlots) ? session.bankSlots : [])
    .map((s) => rec(s))
    .map((s) => [
      str(s.id),
      num(s.count),
      num(s.points),
      sort(strs(s.poolQuestionIds)),
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return JSON.stringify([qs, slots, session.sections ?? null]);
}

const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x as Doc).sort(([a], [b]) => a.localeCompare(b))
        )
      : x
  );

/** Translated blank answers score students too, so they count as answers. */
const answersOf = (a: Loaded): string =>
  questionFingerprint(a.questions, a.session) +
  stable([
    a.assignment.localizedFibAnswers ?? null,
    [...strs(a.assignment.lenientFibLocales)].sort(),
  ]);

const settingsOf = (a: Loaded) =>
  JSON.stringify([
    str(a.session.sessionMode),
    a.session.extraPickScoring === true,
    a.assignment.answerPoints === true,
  ]);

const allClassesClosed = (session: Doc): boolean => {
  const rows = Object.values(rec(session.periodAccess)).map(rec);
  return rows.length > 0 && rows.every((r) => r.state === 'closed');
};

const isFinished = (a: Loaded): boolean =>
  a.session.status === 'ended' ||
  a.assignment.status === 'inactive' ||
  allClassesClosed(a.session);

const isPaper = (a: Loaded): boolean =>
  a.assignment.paper === true ||
  a.assignment.writtenOnPaper === true ||
  a.assignment.hasPaperResponses === true ||
  !!str(a.assignment.paperBatchId) ||
  [...a.responses.values()].some(
    (r) => !!str(r.paperBatchId) || !!str(r.paperWrittenBatchId)
  );

const hasClassroom = (a: Loaded): boolean =>
  !!a.assignment.classroomAttachment ||
  (Array.isArray(a.assignment.classroomAttachments) &&
    a.assignment.classroomAttachments.length > 0) ||
  !!a.session.classroomAttachment;

const plcOf = (a: Loaded): string =>
  str(a.session.plcId) || str(rec(a.assignment.plc).id);

/** A make-up hold, a per-student reopen or a pass that has not run out. */
const hasPass = (a: Loaded, now: number): boolean =>
  !!a.session.passHold ||
  strs(a.session.reopenedFor).length > 0 ||
  Object.values(rec(a.session.studentAccess)).some((until) => num(until) > now);

/** True when the response holds work worth keeping. */
const hasWork = (r: Doc): boolean =>
  r.status === 'completed' ||
  num(r.completedAttempts) > 0 ||
  (Array.isArray(r.answers) && r.answers.length > 0);

async function load(
  deps: MergeDeps,
  uid: string,
  id: string
): Promise<Loaded | null> {
  const { db } = deps;
  const assignmentRef = db
    .collection('users')
    .doc(uid)
    .collection('quiz_assignments')
    .doc(id);
  const sessionRef = db.collection(SESSIONS).doc(id);
  const [aSnap, sSnap, keySnap, toolSnap] = await Promise.all([
    assignmentRef.get(),
    sessionRef.get(),
    assignmentRef.collection('key').doc('answers').get(),
    db.collection(TOOL_COLUMNS).doc(id).get(),
  ]);
  const assignment = aSnap.data();
  const session = sSnap.data();
  if (!assignment || !session || session.teacherUid !== uid) return null;
  if (str(assignment.mergedInto)) return null;
  const [responseSnap, normingSnap] = await Promise.all([
    sessionRef.collection('responses').get(),
    db.collection(NORMING).where('sessionId', '==', id).limit(1).get(),
  ]);
  return {
    id,
    assignmentRef,
    sessionRef,
    assignment,
    session,
    questions: keyQuestions(
      keySnap.data()?.questions,
      assignment.questionSnapshot,
      session.publicQuestions
    ),
    responses: new Map(responseSnap.docs.map((d) => [d.id, d.data() ?? {}])),
    schoology: toolSnap.exists,
    norming: !normingSnap.empty,
  };
}

/** The first reason these assignments can't be merged, or null. */
export function blockFor(
  all: readonly Loaded[],
  now: number
): { block: MergeBlock; assignmentId?: string } | null {
  const first = all[0];
  const quizId = str(first.assignment.quizId);
  if (all.some((a) => str(a.assignment.quizId) !== quizId || !quizId))
    return { block: 'different-quiz' };
  for (const a of all) {
    const at = { assignmentId: a.id };
    if (a.assignment.mode === 'view-only' || a.session.mode === 'view-only')
      return { block: 'view-only', ...at };
    if (isReviewQuiz(a.session, a.assignment))
      return { block: 'review', ...at };
    if (isPaper(a)) return { block: 'paper', ...at };
    if (hasClassroom(a)) return { block: 'classroom', ...at };
    if (a.session.ltiAttachment) return { block: 'schoology-link', ...at };
    if (!isFinished(a)) return { block: 'still-open', ...at };
    // A granted retake or unsubmitted answers would read as a new retake once copied.
    if (
      [...a.responses.values()].some(
        (r) => r.status !== 'completed' && hasWork(r)
      ) ||
      [...a.responses.values()].some((r) => r.status === 'in-progress')
    )
      return { block: 'student-working', ...at };
    if (hasPass(a, now)) return { block: 'student-pass', ...at };
    if (a.norming) return { block: 'plc-norming', ...at };
  }
  const print = answersOf(first);
  if (first.questions.length === 0 || all.some((a) => answersOf(a) !== print))
    return { block: 'changed-questions' };
  if (all.some((a) => settingsOf(a) !== settingsOf(first)))
    return { block: 'different-settings' };
  if (all.some((a) => plcOf(a) !== plcOf(first))) return { block: 'plc' };
  if (all.filter((a) => a.schoology).length > 1)
    return { block: 'schoology-many' };
  const total = all.reduce((n, a) => n + a.responses.size, 0);
  if (total > MAX_MERGE_RESPONSES) return { block: 'too-many' };
  return null;
}

/** Keeps the one with a Schoology column, else the one with the most students, else the oldest. */
export function pickTarget(all: readonly Loaded[]): Loaded {
  const withColumn = all.filter((a) => a.schoology);
  if (withColumn.length === 1) return withColumn[0];
  return [...all].sort(
    (a, b) =>
      b.responses.size - a.responses.size ||
      num(a.assignment.createdAt) - num(b.assignment.createdAt) ||
      a.id.localeCompare(b.id)
  )[0];
}

interface Row {
  a: Loaded;
  key: string;
  work: boolean;
}

/** One student's rows across every assignment. */
interface Student {
  rows: Row[];
  /** The assignments holding work by this student, in selection order. */
  withWork: Loaded[];
}

const PIN_KEY_RE = /^pin-[a-z0-9_]+-([a-z0-9_]+)$/;

/** Where a moved source row lands when it takes the kept assignment's key. */
interface Rename {
  key: string;
  /** The class name the key encodes, which the rules require on the doc. */
  period: string;
}

/** The class name a kept PIN row's key encodes: its own, else a session name that encodes to it. */
function periodFor(
  key: string,
  target: Loaded,
  names: readonly string[]
): string {
  const seg = /^pin-([a-z0-9_]+)-[a-z0-9_]+$/.exec(key)?.[1] ?? '';
  const own = str(target.responses.get(key)?.classPeriod);
  if (seg && own && encodeResponseKeySegment(own) === seg) return own;
  return names.find((n) => encodeResponseKeySegment(n) === seg) ?? '';
}

/** Rows are one student when they share a response key, or a PIN in the same class under another class name; two rows of one assignment never join. */
export function groupStudents(all: readonly Loaded[]): Student[] {
  const rows: Row[] = [];
  const responses: Doc[] = [];
  for (const a of all)
    for (const [key, r] of a.responses) {
      rows.push({ a, key, work: hasWork(r) });
      responses.push(r);
    }
  const parent = rows.map((_, i) => i);
  const owners = rows.map((row) => new Set([row.a]));
  const find = (i: number): number => {
    if (parent[i] !== i) parent[i] = find(parent[i]);
    return parent[i];
  };
  const join = (i: number, j: number) => {
    const [x, y] = [find(i), find(j)];
    if (x === y || [...owners[y]].some((a) => owners[x].has(a))) return;
    parent[y] = x;
    for (const a of owners[y]) owners[x].add(a);
  };
  const linkBy = (label: (i: number) => string) => {
    const first = new Map<string, number>();
    rows.forEach((_, i) => {
      const l = label(i);
      if (!l) return;
      const at = first.get(l);
      if (at === undefined) first.set(l, i);
      else join(at, i);
    });
  };
  // Rows sharing a key always join: the kept assignment has one slot per key, so the teacher picks which stays.
  linkBy((i) => rows[i].key);
  linkBy((i) => {
    const pin = PIN_KEY_RE.exec(rows[i].key)?.[1];
    const cls = str(responses[i].classId);
    return pin && cls ? `${cls}|${pin}` : '';
  });
  const groups = new Map<number, Row[]>();
  rows.forEach((row, i) => {
    const g = find(i);
    groups.set(g, [...(groups.get(g) ?? []), row]);
  });
  return [...groups.values()].map((list) => ({
    rows: list,
    withWork: [...new Set(list.filter((r) => r.work).map((r) => r.a))],
  }));
}

async function buildConflicts(
  deps: MergeDeps,
  all: readonly Loaded[]
): Promise<MergeConflict[]> {
  const many = groupStudents(all).filter((s) => s.withWork.length > 1);
  if (many.length === 0) return [];
  const ctxs = new Map(
    await Promise.all(
      [...new Set(many.flatMap((s) => s.withWork))].map(
        async (a) =>
          [a.id, await loadSessionContext(deps.db, 'quiz', a.id)] as const
      )
    )
  );
  return many.map(({ rows, withWork }) => {
    const results: Record<string, MergeCell> = {};
    let suggested = withWork[0].id;
    let latest = -1;
    const workRows = rows.filter((row) => row.work);
    for (const a of withWork) {
      const key = workRows.find((row) => row.a === a)?.key ?? '';
      const r = a.responses.get(key) ?? {};
      const studentUid = str(r.studentUid) || key;
      const row = ctxs.get(a.id)?.score(studentUid, r, key) ?? null;
      const submittedAt = row?.submittedAt ?? millis(r.submittedAt);
      results[a.id] = {
        state: row?.state ?? (r.status === 'completed' ? 'scored' : 'none'),
        pct: row?.rawPct == null ? null : Math.round(row.rawPct),
        submittedAt,
        attempts: Math.max(num(r.completedAttempts), hasWork(r) ? 1 : 0),
      };
      if ((submittedAt ?? 0) > latest) {
        latest = submittedAt ?? 0;
        suggested = a.id;
      }
    }
    const first = workRows[0];
    const any = first.a.responses.get(first.key) ?? {};
    return {
      responseKey: first.key,
      studentUid: str(any.studentUid) || first.key,
      results,
      suggested,
    };
  });
}

function parseIds(raw: Doc): string[] {
  const ids = raw.assignmentIds;
  if (
    !Array.isArray(ids) ||
    ids.length < 2 ||
    ids.length > MAX_MERGE_ASSIGNMENTS ||
    !ids.every((id) => typeof id === 'string' && ID_RE.test(id)) ||
    new Set(ids).size !== ids.length
  )
    throw new HttpsError(
      'invalid-argument',
      `Select 2 to ${MAX_MERGE_ASSIGNMENTS} assignments.`
    );
  return ids as string[];
}

/** Checks the caller and the ids. */
function authorize(
  caller: MergeCaller | null,
  raw: Doc
): { uid: string; ids: string[] } {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.anonymous || caller.studentRole)
    throw new HttpsError('permission-denied', 'Teachers only.');
  return { uid: caller.uid, ids: parseIds(raw) };
}

async function loadIds(
  deps: MergeDeps,
  uid: string,
  ids: readonly string[]
): Promise<Loaded[] | { ok: false; block: MergeBlock }> {
  const all = await Promise.all(ids.map((id) => load(deps, uid, id)));
  if (all.some((a) => a === null)) return { ok: false, block: 'not-found' };
  return all as Loaded[];
}

export async function previewMerge(
  deps: MergeDeps,
  caller: MergeCaller | null,
  raw: Doc,
  opts: { sweep: boolean } = { sweep: true }
): Promise<MergePreview> {
  const { uid, ids } = authorize(caller, raw);
  const all = await loadIds(deps, uid, ids);
  if (!Array.isArray(all)) {
    // A source a stopped merge left behind is finished here, so its row leaves the teacher's list.
    if (opts.sweep)
      await sweepOrphans(deps, uid, ids).catch((e: unknown) =>
        logger.warn('mergeQuizAssignments: sweep failed', { error: String(e) })
      );
    return all;
  }
  const blocked = blockFor(all, deps.now());
  if (blocked) return { ok: false, ...blocked };
  return {
    ok: true,
    targetId: pickTarget(all).id,
    assignments: all.map((a) => ({
      id: a.id,
      createdAt: num(a.assignment.createdAt),
      students: [...a.responses.values()].filter(hasWork).length,
      classIds: strs(a.session.classIds),
      schoology: a.schoology,
    })),
    conflicts: await buildConflicts(deps, all),
  };
}

/** Rewrites a source's session id and media paths to the target's inside copied data, and a re-keyed row's media folder. */
export function rewriteIds(
  value: unknown,
  from: string,
  to: string,
  keys?: { from: string; to: string }
): unknown {
  if (typeof value === 'string') {
    if (value === from) return to;
    const prefix = `${MEDIA_ROOT}/${from}/`;
    if (!value.startsWith(prefix)) return value;
    const rest = value.slice(prefix.length);
    const folder = keys ? `${keys.from}/` : '';
    return `${MEDIA_ROOT}/${to}/${
      folder && rest.startsWith(folder)
        ? `${keys?.to}/${rest.slice(folder.length)}`
        : rest
    }`;
  }
  if (Array.isArray(value))
    return value.map((v) => rewriteIds(v, from, to, keys));
  if (
    value &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  )
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, rewriteIds(v, from, to, keys)])
    );
  return value;
}

/** A class narrowed to assigned students stays narrowed only where no assignment gave it to the whole class. */
export function mergedTargeting(
  target: Loaded,
  sources: readonly Loaded[],
  keptFromSource: ReadonlySet<string>,
  now: number
): { session: Doc; assignment: Doc } {
  const all = [target, ...sources];
  const union = (field: string, of: (a: Loaded) => Doc) => [
    ...new Set(all.flatMap((a) => strs(of(a)[field]))),
  ];
  const classIdsOf = (a: Loaded) => {
    const ids = strs(a.session.classIds);
    const one = str(a.session.classId);
    return ids.length > 0 ? ids : one ? [one] : [];
  };
  const classIds = [...new Set(all.flatMap(classIdsOf))];
  const students = (a: Loaded) => a.assignment.targetMode === 'students';
  const whole = new Set(
    all
      .filter((a) => !students(a))
      .flatMap((a) => {
        const narrowed = new Set(strs(a.session.studentTargetClassIds));
        return classIdsOf(a).filter((id) => !narrowed.has(id));
      })
  );
  const allStudents = all.every(students);
  const narrowed = allStudents ? [] : classIds.filter((id) => !whole.has(id));
  // Earlier entries lose to later ones, so the target's own values win.
  const mapOf = (field: string, of: (a: Loaded) => Doc): Doc =>
    Object.assign(
      {},
      ...[...sources, target].map((a) => rec(of(a)[field]))
    ) as Doc;
  const refKey = (r: unknown) => {
    const d = rec(r);
    return `${str(d.sourcedId)}|${str(d.email).toLowerCase()}`;
  };
  const targetStudents = [
    ...new Map(
      all
        .flatMap((a) =>
          Array.isArray(a.assignment.targetStudents)
            ? (a.assignment.targetStudents as unknown[])
            : []
        )
        .map((r) => [refKey(r), r] as const)
    ).values(),
  ];
  const targeted = new Set(targetStudents.map(refKey));
  const excluded = [
    ...new Map(
      all
        .flatMap((a) =>
          Array.isArray(a.assignment.excludedTargets)
            ? (a.assignment.excludedTargets as unknown[])
            : []
        )
        .filter((r) => !targeted.has(refKey(r)))
        .map((r) => [refKey(r), r] as const)
    ).values(),
  ];
  // A source's class never reopens on the kept assignment.
  const periodAccess: Doc = {};
  for (const s of sources)
    for (const [cls, row] of Object.entries(rec(s.session.periodAccess)))
      periodAccess[cls] = {
        ...rec(row),
        state: 'closed',
        closedAt: num(rec(row).closedAt) || now,
      };
  Object.assign(periodAccess, rec(target.session.periodAccess));
  // Each class keeps the due date its own assignment gave it.
  const dueAtByClassId: Doc = {};
  for (const a of [...sources, target]) {
    const own = rec(a.session.dueAtByClassId);
    const base = millis(a.session.dueAt);
    for (const cls of classIdsOf(a)) {
      const due = typeof own[cls] === 'number' ? own[cls] : base;
      if (due !== null) dueAtByClassId[cls] = due;
    }
  }
  // A student whose result comes from a source keeps that source's modifications.
  const byUid = (field: string) => {
    const out = mapOf(field, (a) => a.assignment);
    for (const s of sources)
      for (const [uid, v] of Object.entries(rec(s.assignment[field])))
        if (keptFromSource.has(uid)) out[uid] = v;
    return out;
  };
  const shared: Doc = {
    classIds,
    rosterIds: union('rosterIds', (a) => a.session),
    periodNames: union('periodNames', (a) => a.session),
    classPeriodByClassId: mapOf('classPeriodByClassId', (a) => a.session),
    periodAccess,
    ...(allStudents ? {} : { studentTargetClassIds: narrowed }),
  };
  const session: Doc = {
    ...shared,
    ...(Object.keys(dueAtByClassId).length > 0 ? { dueAtByClassId } : {}),
    ...(all.some((a) => a.session.individualTargeting === true)
      ? { individualTargeting: true }
      : {}),
    ...(all.some((a) => a.session.hasStudentVersions === true)
      ? { hasStudentVersions: true }
      : {}),
  };
  const assignment: Doc = {
    ...shared,
    rosterIds: union('rosterIds', (a) => a.assignment),
    periodNames: union('periodNames', (a) => a.assignment),
    classIds: [
      ...new Set([...classIds, ...union('classIds', (a) => a.assignment)]),
    ],
    dueAtByRosterId: mapOf('dueAtByRosterId', (a) => a.assignment),
    targetMode: allStudents
      ? 'students'
      : (target.assignment.targetMode ?? 'class'),
    targetStudents,
    excludedTargets: excluded,
    overridesBySourcedId: mapOf('overridesBySourcedId', (a) => a.assignment),
    overridesByStudentUid: byUid('overridesByStudentUid'),
    servedLanguageByStudentUid: byUid('servedLanguageByStudentUid'),
  };
  return { session, assignment };
}

/** Runs `fn` over `items`, at most `size` at a time. */
async function inPool<T>(
  items: readonly T[],
  size: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, worker)
  );
}

/** Copies every doc under `from` (not `from` itself) to the same place under `to`. */
async function copyChildren(
  deps: MergeDeps,
  from: DocRef,
  to: DocRef,
  map: (d: Doc) => Doc
): Promise<void> {
  for (const name of await deps.subcollections(from)) {
    const docs = (await from.collection(name).get()).docs;
    await inPool(docs, POOL, async (d) => {
      const dest = to.collection(name).doc(d.id);
      await copyChildren(deps, d.ref, dest, map);
      await dest.set(map(d.data() ?? {}));
    });
  }
}

/** Deletes every doc under `ref` (not `ref` itself), so a later set never fires a delete trigger on it. */
async function clearChildren(deps: MergeDeps, ref: DocRef): Promise<void> {
  for (const name of await deps.subcollections(ref))
    await inPool((await ref.collection(name).get()).docs, POOL, (d) =>
      deps.deleteTree(d.ref)
    );
}

/** A turn-in stamp that vouches for itself, so the trigger never re-stamps it with the merge time. */
function keepTurnIn(r: Doc): Doc {
  const at = millis(rec(r.turnIn).at);
  const claimed = millis(r.submittedAt);
  if (r.status !== 'completed' || claimed === null) return r;
  return { ...r, turnIn: { at: at ?? claimed, claimed: r.submittedAt } };
}

async function moveResponse(
  deps: MergeDeps,
  source: Loaded,
  target: Loaded,
  key: string,
  dest: Rename | undefined,
  mode: 'replace' | 'create'
): Promise<void> {
  const { db } = deps;
  const destKey = dest?.key ?? key;
  const keys = dest ? { from: key, to: destKey } : undefined;
  const map = (d: Doc) => rewriteIds(d, source.id, target.id, keys) as Doc;
  const rekey = (d: Doc, field: string) =>
    str(d[field]) === key ? { ...d, [field]: destKey } : d;
  const fromRef = source.sessionRef.collection('responses').doc(key);
  const toRef = target.sessionRef.collection('responses').doc(destKey);
  const live = source.responses.get(key) ?? {};
  const studentUid = str(live.studentUid);

  for (const folder of new Set([key, studentUid].filter(Boolean)))
    await deps.copyPrefix(
      `${MEDIA_ROOT}/${source.id}/${folder}/`,
      `${MEDIA_ROOT}/${target.id}/${folder === key ? destKey : folder}/`
    );
  await clearChildren(deps, toRef);
  await copyChildren(deps, fromRef, toRef, map);

  const scores = await source.sessionRef
    .collection('attemptScores')
    .doc(key)
    .get();
  const scoresTo = target.sessionRef.collection('attemptScores').doc(destKey);
  if (scores.exists) await scoresTo.set(map(scores.data() ?? {}));
  else await scoresTo.delete();

  const seats = await source.sessionRef
    .collection('seats')
    .where('responseKey', '==', key)
    .get();
  for (const s of seats.docs) {
    const seatTo = target.sessionRef.collection('seats').doc(s.id);
    const holder = str((await seatTo.get()).data()?.responseKey);
    // A seat another student on this device holds stays theirs.
    if (holder && holder !== destKey) continue;
    await seatTo.set(rekey(s.data() ?? {}, 'responseKey'));
  }

  const log = await source.assignmentRef
    .collection('live_log')
    .where('responseKey', '==', key)
    .get();
  for (const e of log.docs)
    await target.assignmentRef
      .collection('live_log')
      .doc(e.id)
      .set(rekey(map(e.data() ?? {}), 'responseKey'));

  // Removed occupants' answers for this seat stay with the teacher.
  const archived = await source.sessionRef
    .collection('archived_responses')
    .where('originalResponseKey', '==', key)
    .get();
  for (const d of archived.docs) {
    const dest = target.sessionRef.collection('archived_responses').doc(d.id);
    await copyChildren(deps, d.ref, dest, map);
    await dest.set(rekey(map(d.data() ?? {}), 'originalResponseKey'));
  }

  const moved = keepTurnIn(map(live));
  // The response itself goes last: its write is what the grade triggers act on.
  await toRef.set(dest ? { ...moved, classPeriod: dest.period } : moved);

  if (!studentUid) return;
  // In create mode another kept row owns the sign-in, so its docs are only ever created.
  const shared = mode === 'create';
  const taken = async (ref: DocRef) => shared && (await ref.get()).exists;
  const served = await db
    .collection(STUDENT_VERSIONS_COLLECTION)
    .doc(`served__${source.id}__${studentUid}`)
    .get();
  const servedTo = db
    .collection(STUDENT_VERSIONS_COLLECTION)
    .doc(`served__${target.id}__${studentUid}`);
  if (served.exists && !(await taken(servedTo)))
    await servedTo.set(map(served.data() ?? {}));
  const ledger = await db
    .collection(LEDGER)
    .doc(`${source.id}__${studentUid}`)
    .get();
  const ledgerTo = db.collection(LEDGER).doc(`${target.id}__${studentUid}`);
  if (ledger.exists) {
    if (!(await taken(ledgerTo)))
      await ledgerTo.set({
        ...(ledger.data() ?? {}),
        lastSessionId: target.id,
      });
  } else if (!shared) await ledgerTo.delete();

  const mark = db.collection(MARKS).doc(`${source.id}__${studentUid}`);
  const markTo = db.collection(MARKS).doc(`${target.id}__${studentUid}`);
  const markSnap = await mark.get();
  if (shared && (!markSnap.exists || (await markTo.get()).exists)) return;
  await deps.deleteTree(markTo);
  if (markSnap.exists) {
    await copyChildren(deps, mark, markTo, map);
    await markTo.set(map(markSnap.data() ?? {}));
  }
}

/** Points each student the source reached at the kept assignment, unless the target already reaches them with its own result. */
async function movePointers(
  deps: MergeDeps,
  source: Loaded,
  target: Loaded,
  keepTargetFor: ReadonlySet<string>
): Promise<void> {
  const { db } = deps;
  const classOf = new Map<string, string>();
  for (const r of source.responses.values())
    if (str(r.studentUid)) classOf.set(str(r.studentUid), str(r.classId));
  const uids = [
    ...new Set([...classOf.keys(), ...deps.pointerUids(source.assignment)]),
  ];
  const dueFor = (cls: string): number | null => {
    const own = rec(source.session.dueAtByClassId)[cls];
    return typeof own === 'number' ? own : millis(source.session.dueAt);
  };
  await inPool(uids, POOL, async (uid) => {
    const from = await db
      .collection(POINTERS_ROOT)
      .doc(uid)
      .collection('items')
      .doc(source.id)
      .get();
    if (!from.exists || from.data()?.teacherUid !== target.session.teacherUid)
      return;
    const to = db
      .collection(POINTERS_ROOT)
      .doc(uid)
      .collection('items')
      .doc(target.id);
    if (keepTargetFor.has(uid) && (await to.get()).exists) return;
    const data = from.data() ?? {};
    // A pointer's due date beats the class's, so the student keeps the source's date.
    const due =
      typeof data.dueAt === 'number'
        ? null
        : dueFor(str(data.classId) || classOf.get(uid) || '');
    await to.set({
      ...data,
      ...(due !== null ? { dueAt: due } : {}),
      sessionId: target.id,
      updatedAt: deps.now(),
    });
  });
}

/** Deletes what points at a merged-away session: its join code entry, PLC index, ledgers, marks and column. */
async function removeLinks(
  deps: MergeDeps,
  ownerUid: string,
  id: string,
  session: Doc | null,
  assignment: Doc,
  studentUids: readonly string[]
): Promise<void> {
  const { db } = deps;
  const mine = (d: Doc | undefined) => d?.ownerUid === ownerUid;
  const code = str(session?.code);
  if (code)
    await db
      .collection('quiz_join_codes')
      .doc(code)
      .collection('sessions')
      .doc(id)
      .delete();
  // Only the caller's own session names a PLC, and only the caller's own index row goes.
  const plcId = session
    ? str(session.plcId) || str(rec(assignment.plc).id)
    : '';
  if (ID_RE.test(plcId)) {
    const index = db
      .collection('plcs')
      .doc(plcId)
      .collection('assignment_index')
      .doc(id);
    if (mine((await index.get()).data())) await index.delete();
  }
  for (const uid of new Set(studentUids.filter(Boolean)))
    await db.collection(LEDGER).doc(`${id}__${uid}`).delete();
  for (const m of (
    await db.collection(MARKS).where('sessionId', '==', id).get()
  ).docs)
    if (mine(m.data())) await deps.deleteTree(m.ref);
  const column = db.collection(COLUMNS).doc(id);
  if (mine((await column.get()).data())) await column.delete();
}

async function removeSource(
  deps: MergeDeps,
  source: Loaded,
  targetId: string
): Promise<void> {
  // Marked first, so a merge stopped part way never loads this as live again; sweepOrphans finishes it.
  await source.assignmentRef.update({ mergedInto: targetId });
  await removeLinks(
    deps,
    str(source.session.teacherUid),
    source.id,
    source.session,
    source.assignment,
    [...source.responses.values()].map((r) => str(r.studentUid))
  );
  // The session goes before the assignment, so a stopped merge leaves the marked row.
  await deps.deleteTree(source.sessionRef);
  await deps.deleteTree(source.assignmentRef);
}

const assignmentsOf = (deps: MergeDeps, uid: string) =>
  deps.db.collection('users').doc(uid).collection('quiz_assignments');

const lockUntil = (v: unknown): number =>
  typeof v === 'number' ? v : num(rec(v).until);

interface Lock {
  release: () => Promise<void>;
  /** Throws when another run took over any of these assignments. */
  held: (ids: readonly string[]) => Promise<void>;
}

/** Marks every picked assignment as merging, so a second merge can't run alongside. */
async function takeLock(
  deps: MergeDeps,
  uid: string,
  ids: readonly string[]
): Promise<Lock> {
  const refOf = (id: string) => assignmentsOf(deps, uid).doc(id);
  const refs = ids.map(refOf);
  const now = deps.now();
  const token = randomUUID();
  await deps.db.runTransaction(async (tx) => {
    const snaps = await tx.getAll(...refs);
    if (snaps.some((s) => lockUntil(s.data()?.mergeLock) > now))
      throw new HttpsError('aborted', 'These assignments are merging now.');
    if (snaps.some((s) => !s.exists || str(s.data()?.mergedInto)))
      throw new HttpsError('failed-precondition', 'not-found');
    for (const ref of refs)
      tx.update(ref, { mergeLock: { until: now + MERGE_LOCK_MS, token } });
  });
  const ours = (d: Doc | undefined) => rec(d?.mergeLock).token === token;
  return {
    release: async () => {
      // Only this run's lock goes; a merged-away assignment is already gone.
      await Promise.all(
        refs.map((ref) =>
          deps.db
            .runTransaction(async (tx) => {
              if (ours((await tx.get(ref)).data()))
                tx.update(ref, {
                  mergeLock: admin.firestore.FieldValue.delete(),
                });
            })
            .catch(() => undefined)
        )
      );
    },
    held: async (some) => {
      const snaps = await Promise.all(some.map((id) => refOf(id).get()));
      if (!snaps.every((s) => ours(s.data())))
        throw new HttpsError(
          'aborted',
          'These assignments changed. Try again.'
        );
    },
  };
}

/** Finishes removing a merged-away assignment: one marked as merged, or gone while its session outlived it. */
async function sweepOrphans(
  deps: MergeDeps,
  uid: string,
  ids: readonly string[]
): Promise<void> {
  const { db } = deps;
  for (const id of ids) {
    const assignmentRef = assignmentsOf(deps, uid).doc(id);
    const assignment = (await assignmentRef.get()).data();
    if (assignment && !str(assignment.mergedInto)) continue;
    const sessionRef = db.collection(SESSIONS).doc(id);
    const data = (await sessionRef.get()).data();
    // Another teacher's session under this id is theirs: only the caller's own row goes.
    if (data && data.teacherUid !== uid) {
      if (assignment) await deps.deleteTree(assignmentRef);
      continue;
    }
    const session = data ?? null;
    if (!session && !assignment) continue;
    const uids = session
      ? (await sessionRef.collection('responses').get()).docs.map((d) =>
          str(d.data()?.studentUid)
        )
      : [];
    await removeLinks(deps, uid, id, session, assignment ?? {}, uids);
    if (session) await deps.deleteTree(sessionRef);
    if (assignment) await deps.deleteTree(assignmentRef);
  }
}

/** Removes a kept-assignment row whose student's result comes from another assignment under another key. */
async function dropResponse(
  deps: MergeDeps,
  target: Loaded,
  key: string,
  keptUids: ReadonlySet<string>
): Promise<void> {
  const { db } = deps;
  await deps.deleteTree(target.sessionRef.collection('responses').doc(key));
  await target.sessionRef.collection('attemptScores').doc(key).delete();
  for (const [ref, name] of [
    [target.sessionRef, 'seats'],
    [target.assignmentRef, 'live_log'],
  ] as const)
    for (const d of (
      await ref.collection(name).where('responseKey', '==', key).get()
    ).docs)
      await d.ref.delete();
  await deps.deletePrefix(`${MEDIA_ROOT}/${target.id}/${key}/`);
  // The ledger and mark are per sign-in, so they go only when no kept row shares it.
  const uid = str(target.responses.get(key)?.studentUid);
  if (!uid || keptUids.has(uid)) return;
  await db.collection(LEDGER).doc(`${target.id}__${uid}`).delete();
  await deps.deleteTree(db.collection(MARKS).doc(`${target.id}__${uid}`));
}

export async function applyMerge(
  deps: MergeDeps,
  caller: MergeCaller | null,
  raw: Doc
): Promise<MergeApplied> {
  const { uid, ids } = authorize(caller, raw);
  // A retry after a stopped merge finds a source gone, so it finishes that removal.
  const lock = await takeLock(deps, uid, ids).catch(async (err: unknown) => {
    if (err instanceof HttpsError && err.message === 'not-found')
      await sweepOrphans(deps, uid, ids).catch(() => undefined);
    throw err;
  });
  try {
    return await runMerge(deps, uid, ids, raw, lock.held);
  } catch (err) {
    await sweepOrphans(deps, uid, ids).catch((e: unknown) =>
      logger.warn('mergeQuizAssignments: sweep failed', { error: String(e) })
    );
    throw err;
  } finally {
    await lock.release();
  }
}

async function runMerge(
  deps: MergeDeps,
  uid: string,
  ids: readonly string[],
  raw: Doc,
  held: Lock['held']
): Promise<MergeApplied> {
  const all = await loadIds(deps, uid, ids);
  if (!Array.isArray(all))
    throw new HttpsError('failed-precondition', all.block);
  const blocked = blockFor(all, deps.now());
  if (blocked) throw new HttpsError('failed-precondition', blocked.block);
  const target = pickTarget(all);
  if (str(raw.targetId) !== target.id)
    throw new HttpsError('aborted', 'These assignments changed. Try again.');
  const sources = all.filter((a) => a !== target);
  const keep = rec(raw.keep);
  const byId = new Map(all.map((a) => [a.id, a]));
  // An earlier merge into this one that stopped part way may have left sessions behind.
  await sweepOrphans(
    deps,
    uid,
    strs(
      (Array.isArray(target.assignment.mergedFrom)
        ? (target.assignment.mergedFrom as unknown[])
        : []
      ).map((m) => rec(m).id)
    ).filter((id) => ID_RE.test(id) && !byId.has(id))
  );

  // Which assignment each student's result comes from, by response key.
  const from = new Map<string, Loaded>();
  // A source row kept under the kept assignment's own key for that student.
  const destOf = new Map<string, Rename>();
  const periodNames = [
    ...new Set(all.flatMap((a) => strs(a.session.periodNames))),
  ];
  const drop: string[] = [];
  for (const s of groupStudents(all)) {
    let pick: Loaded;
    if (s.withWork.length > 1) {
      const chosen = s.rows
        .map((r) => byId.get(str(keep[r.key])))
        .find((a) => a !== undefined);
      if (!chosen || !s.withWork.includes(chosen))
        throw new HttpsError('aborted', 'Select a result for every student.');
      pick = chosen;
    } else if (s.withWork.length === 1) pick = s.withWork[0];
    // Students with no work anywhere keep a row, from the target when it has one.
    else
      pick = s.rows.some((r) => r.a === target)
        ? target
        : s.rows[s.rows.length - 1].a;
    const keys = s.rows
      .filter((r) => r.a === pick && (r.work || s.withWork.length === 0))
      .map((r) => r.key);
    for (const key of keys) from.set(key, pick);
    if (pick === target) continue;
    const own = s.rows.filter((r) => r.a === target && !keys.includes(r.key));
    for (const r of own) drop.push(r.key);
    // A PIN student rejoins under the kept assignment's class name, so their result takes that key.
    if (own.length === 1 && keys.length === 1) {
      const period = periodFor(own[0].key, target, periodNames);
      if (period) destOf.set(keys[0], { key: own[0].key, period });
    }
  }

  const keptFromSource = new Set<string>();
  const keepTargetFor = new Set<string>();
  for (const [key, a] of from) {
    const uid = str(a.responses.get(key)?.studentUid) || key;
    (a === target ? keepTargetFor : keptFromSource).add(uid);
  }

  const now = deps.now();
  const { session, assignment } = mergedTargeting(
    target,
    sources,
    keptFromSource,
    now
  );
  const earlier = (
    Array.isArray(target.assignment.mergedFrom)
      ? (target.assignment.mergedFrom as unknown[])
      : []
  ).filter((m) => !sources.some((s) => s.id === str(rec(m).id)));
  await target.sessionRef.set(session, { merge: true });
  await target.assignmentRef.set(
    {
      ...assignment,
      mergedFrom: [
        ...earlier,
        ...sources.map((s) => ({
          id: s.id,
          createdAt: num(s.assignment.createdAt),
          mergedAt: now,
        })),
      ],
      updatedAt: now,
    },
    { merge: true }
  );

  const keptUids = new Set([...keptFromSource, ...keepTargetFor]);
  for (const [key, r] of target.responses)
    if (!drop.includes(key) && str(r.studentUid))
      keptUids.add(str(r.studentUid));
  await inPool(drop, POOL, (key) => dropResponse(deps, target, key, keptUids));
  // Sign-ins that end on more than one kept row, as PIN students sharing a device do.
  const finalUid = new Map<string, string>();
  for (const [key, r] of target.responses)
    if (!drop.includes(key)) finalUid.set(key, str(r.studentUid));
  const moves = [...from].filter(([, a]) => a !== target);
  for (const [key, a] of moves)
    finalUid.set(
      destOf.get(key)?.key ?? key,
      str(a.responses.get(key)?.studentUid)
    );
  const uidCount = new Map<string, number>();
  for (const u of finalUid.values())
    if (u) uidCount.set(u, (uidCount.get(u) ?? 0) + 1);
  const uidOf = ([key, a]: [string, Loaded]) =>
    str(a.responses.get(key)?.studentUid);
  const isShared = (m: [string, Loaded]) => (uidCount.get(uidOf(m)) ?? 0) > 1;
  // A sign-in a kept target row still holds is that row's.
  const movedTo = new Set(moves.map(([key]) => destOf.get(key)?.key ?? key));
  const heldByTarget = new Set(
    [...target.responses]
      .filter(([key]) => !drop.includes(key) && !movedTo.has(key))
      .map(([, r]) => str(r.studentUid))
  );
  const move = ([key, a]: [string, Loaded], mode: 'replace' | 'create') =>
    moveResponse(deps, a, target, key, destOf.get(key), mode);
  await inPool(
    moves.filter((m) => !isShared(m)),
    POOL,
    (m) => move(m, 'replace')
  );
  // One at a time: the first moved row replaces a dropped row's docs, later ones only create.
  const seen = new Set<string>();
  const shared = moves.filter(isShared);
  if (shared.length > 0) await held(ids);
  for (const m of shared) {
    const u = uidOf(m);
    await move(m, heldByTarget.has(u) || seen.has(u) ? 'create' : 'replace');
    seen.add(u);
  }
  for (const s of sources) await movePointers(deps, s, target, keepTargetFor);
  for (const s of sources) {
    await held([target.id, s.id]);
    await removeSource(deps, s, target.id);
  }

  logger.info('mergeQuizAssignments: merged', {
    targetId: target.id,
    sources: sources.map((s) => s.id),
    moved: [...from.values()].filter((a) => a !== target).length,
  });
  return { targetId: target.id, merged: sources.length };
}

function callerOf(request: {
  auth?: { uid: string; token: Record<string, unknown> };
}): MergeCaller | null {
  const auth = request.auth;
  if (!auth) return null;
  const firebase = rec(auth.token.firebase);
  return {
    uid: auth.uid,
    email: typeof auth.token.email === 'string' ? auth.token.email : '',
    anonymous: firebase.sign_in_provider === 'anonymous',
    studentRole: auth.token.studentRole === true,
  };
}

function liveDeps(): MergeDeps {
  const db = admin.firestore();
  return {
    db,
    subcollections: async (ref) =>
      (await ref.listCollections()).map((c) => c.id),
    deleteTree: (ref) => db.recursiveDelete(ref),
    copyPrefix: async (from, to) => {
      const bucket = admin.storage().bucket();
      const [files] = await bucket.getFiles({ prefix: from });
      for (const f of files)
        await f.copy(bucket.file(`${to}${f.name.slice(from.length)}`));
    },
    deletePrefix: (prefix) =>
      admin.storage().bucket().deleteFiles({ prefix, force: true }),
    pointerUids: (assignment) => {
      const secret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
      return secret
        ? pointerRefsFromAssignment(assignment).map((r) => uidForRef(r, secret))
        : [];
    },
    now: () => Date.now(),
  };
}

export const mergeQuizAssignmentsV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: MERGE_TIMEOUT_S,
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [STUDENT_PSEUDONYM_HMAC_SECRET],
  },
  async (request) => {
    const raw = rec(request.data);
    const deps = liveDeps();
    const caller = callerOf(request);
    if (raw.apply !== true) {
      await assertViewAsAllowed(request, { read: true });
      // View-as previews stay read-only.
      return previewMerge(deps, caller, raw, {
        sweep: readViewAsClaim(request) === null,
      });
    }
    await assertViewAsAllowed(request);
    return applyMerge(deps, caller, raw);
  }
);
