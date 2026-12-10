// Teacher merges finished assignments of one quiz into one; student work, attempts and grades move to the kept assignment.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { isGlobalFeatureGranted } from './featureGrant';
import { loadSessionContext } from './gradebook/gradeIndex';
import { isReviewQuiz, keyQuestions } from './gradebook/gradeRowMath';
import type { GroupQuestion } from './plcAssessmentMath';

type Firestore = admin.firestore.Firestore;
type DocRef = admin.firestore.DocumentReference;
type Doc = Record<string, unknown>;

export const MERGE_FEATURE = 'merge-assignments';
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
  | 'too-many';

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
  /** Merged-away assignments that still have Schoology columns; the client removes them. */
  schoologySources: string[];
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
  /** Whether the caller may use the preview flag. */
  allowed: (caller: MergeCaller) => Promise<boolean>;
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
  all: readonly Loaded[]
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
    if ([...a.responses.values()].some((r) => r.status === 'in-progress'))
      return { block: 'student-working', ...at };
    if (a.norming) return { block: 'plc-norming', ...at };
  }
  const print = questionFingerprint(first.questions, first.session);
  if (
    first.questions.length === 0 ||
    all.some((a) => questionFingerprint(a.questions, a.session) !== print)
  )
    return { block: 'changed-questions' };
  if (all.some((a) => settingsOf(a) !== settingsOf(first)))
    return { block: 'different-settings' };
  if (all.some((a) => plcOf(a) !== plcOf(first))) return { block: 'plc' };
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

/** Response keys with work in more than one assignment. */
function workByKey(all: readonly Loaded[]): Map<string, Loaded[]> {
  const out = new Map<string, Loaded[]>();
  for (const a of all)
    for (const [key, r] of a.responses)
      if (hasWork(r)) out.set(key, [...(out.get(key) ?? []), a]);
  return out;
}

async function buildConflicts(
  deps: MergeDeps,
  all: readonly Loaded[]
): Promise<MergeConflict[]> {
  const many = [...workByKey(all)].filter(([, list]) => list.length > 1);
  if (many.length === 0) return [];
  const ctxs = new Map(
    await Promise.all(
      [...new Set(many.flatMap(([, l]) => l))].map(
        async (a) =>
          [a.id, await loadSessionContext(deps.db, 'quiz', a.id)] as const
      )
    )
  );
  return many.map(([key, list]) => {
    const results: Record<string, MergeCell> = {};
    let suggested = list[0].id;
    let latest = -1;
    for (const a of list) {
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
    const any = list[0].responses.get(key) ?? {};
    return {
      responseKey: key,
      studentUid: str(any.studentUid) || key,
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

async function loadAll(
  deps: MergeDeps,
  caller: MergeCaller | null,
  raw: Doc
): Promise<Loaded[] | { ok: false; block: MergeBlock }> {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.anonymous || caller.studentRole)
    throw new HttpsError('permission-denied', 'Teachers only.');
  if (!(await deps.allowed(caller)))
    throw new HttpsError('permission-denied', 'Merging is not turned on.');
  const ids = parseIds(raw);
  const all = await Promise.all(ids.map((id) => load(deps, caller.uid, id)));
  if (all.some((a) => a === null)) return { ok: false, block: 'not-found' };
  return all as Loaded[];
}

export async function previewMerge(
  deps: MergeDeps,
  caller: MergeCaller | null,
  raw: Doc
): Promise<MergePreview> {
  const all = await loadAll(deps, caller, raw);
  if (!Array.isArray(all)) return all;
  const blocked = blockFor(all);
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

/** Rewrites a source's session id and media paths to the target's inside copied data. */
export function rewriteIds(value: unknown, from: string, to: string): unknown {
  if (typeof value === 'string') {
    if (value === from) return to;
    const prefix = `${MEDIA_ROOT}/${from}/`;
    return value.startsWith(prefix)
      ? `${MEDIA_ROOT}/${to}/${value.slice(prefix.length)}`
      : value;
  }
  if (Array.isArray(value)) return value.map((v) => rewriteIds(v, from, to));
  if (
    value &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  )
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, rewriteIds(v, from, to)])
    );
  return value;
}

/** A class narrowed to assigned students stays narrowed only where no assignment gave it to the whole class. */
export function mergedTargeting(
  target: Loaded,
  sources: readonly Loaded[],
  keptFromSource: ReadonlySet<string>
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
  const excluded = (
    Array.isArray(target.assignment.excludedTargets)
      ? (target.assignment.excludedTargets as unknown[])
      : []
  ).filter((r) => !targeted.has(refKey(r)));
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
    periodAccess: mapOf('periodAccess', (a) => a.session),
    ...(allStudents ? {} : { studentTargetClassIds: narrowed }),
  };
  const session: Doc = {
    ...shared,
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

/** Copies every doc under `from` (not `from` itself) to the same place under `to`. */
async function copyChildren(
  deps: MergeDeps,
  from: DocRef,
  to: DocRef,
  map: (d: Doc) => Doc
): Promise<void> {
  for (const name of await deps.subcollections(from)) {
    const docs = (await from.collection(name).get()).docs;
    for (const d of docs) {
      const dest = to.collection(name).doc(d.id);
      await copyChildren(deps, d.ref, dest, map);
      await dest.set(map(d.data() ?? {}));
    }
  }
}

/** Deletes every doc under `ref` (not `ref` itself), so a later set never fires a delete trigger on it. */
async function clearChildren(deps: MergeDeps, ref: DocRef): Promise<void> {
  for (const name of await deps.subcollections(ref))
    for (const d of (await ref.collection(name).get()).docs)
      await deps.deleteTree(d.ref);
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
  key: string
): Promise<void> {
  const { db } = deps;
  const map = (d: Doc) => rewriteIds(d, source.id, target.id) as Doc;
  const fromRef = source.sessionRef.collection('responses').doc(key);
  const toRef = target.sessionRef.collection('responses').doc(key);
  const live = source.responses.get(key) ?? {};
  const studentUid = str(live.studentUid);

  await deps.copyPrefix(
    `${MEDIA_ROOT}/${source.id}/${key}/`,
    `${MEDIA_ROOT}/${target.id}/${key}/`
  );
  await clearChildren(deps, toRef);
  await copyChildren(deps, fromRef, toRef, map);

  const scores = await source.sessionRef
    .collection('attemptScores')
    .doc(key)
    .get();
  const scoresTo = target.sessionRef.collection('attemptScores').doc(key);
  if (scores.exists) await scoresTo.set(map(scores.data() ?? {}));
  else await scoresTo.delete();

  const seats = await source.sessionRef
    .collection('seats')
    .where('responseKey', '==', key)
    .get();
  for (const s of seats.docs)
    await target.sessionRef
      .collection('seats')
      .doc(s.id)
      .set(s.data() ?? {});

  const log = await source.assignmentRef
    .collection('live_log')
    .where('responseKey', '==', key)
    .get();
  for (const e of log.docs)
    await target.assignmentRef
      .collection('live_log')
      .doc(e.id)
      .set(map(e.data() ?? {}));

  // The response itself goes last: its write is what the grade triggers act on.
  await toRef.set(keepTurnIn(map(live)));

  if (!studentUid) return;
  const ledger = await db
    .collection(LEDGER)
    .doc(`${source.id}__${studentUid}`)
    .get();
  const ledgerTo = db.collection(LEDGER).doc(`${target.id}__${studentUid}`);
  if (ledger.exists)
    await ledgerTo.set({ ...(ledger.data() ?? {}), lastSessionId: target.id });
  else await ledgerTo.delete();

  const mark = db.collection(MARKS).doc(`${source.id}__${studentUid}`);
  const markTo = db.collection(MARKS).doc(`${target.id}__${studentUid}`);
  const markSnap = await mark.get();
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
  const refs = Array.isArray(source.assignment.targetStudents)
    ? source.assignment.targetStudents
    : [];
  const uids = new Set<string>(
    [...source.responses.values()].map((r) => str(r.studentUid)).filter(Boolean)
  );
  for (const r of refs) {
    const uid = str(rec(r).studentUid);
    if (uid) uids.add(uid);
  }
  for (const uid of uids) {
    const from = await db
      .collection(POINTERS_ROOT)
      .doc(uid)
      .collection('items')
      .doc(source.id)
      .get();
    if (!from.exists || from.data()?.teacherUid !== target.session.teacherUid)
      continue;
    const to = db
      .collection(POINTERS_ROOT)
      .doc(uid)
      .collection('items')
      .doc(target.id);
    if (keepTargetFor.has(uid) && (await to.get()).exists) continue;
    await to.set({
      ...(from.data() ?? {}),
      sessionId: target.id,
      updatedAt: deps.now(),
    });
  }
}

async function removeSource(deps: MergeDeps, source: Loaded): Promise<void> {
  const { db } = deps;
  const code = str(source.session.code);
  if (code)
    await db
      .collection('quiz_join_codes')
      .doc(code)
      .collection('sessions')
      .doc(source.id)
      .delete();
  const plcId = plcOf(source);
  if (plcId)
    await db
      .collection('plcs')
      .doc(plcId)
      .collection('assignment_index')
      .doc(source.id)
      .delete();
  for (const uid of new Set(
    [...source.responses.values()].map((r) => str(r.studentUid)).filter(Boolean)
  ))
    await db.collection(LEDGER).doc(`${source.id}__${uid}`).delete();
  for (const m of (
    await db.collection(MARKS).where('sessionId', '==', source.id).get()
  ).docs)
    await deps.deleteTree(m.ref);
  await db.collection(COLUMNS).doc(source.id).delete();
  await deps.deleteTree(source.sessionRef);
  await deps.deleteTree(source.assignmentRef);
}

export async function applyMerge(
  deps: MergeDeps,
  caller: MergeCaller | null,
  raw: Doc
): Promise<MergeApplied> {
  const all = await loadAll(deps, caller, raw);
  if (!Array.isArray(all))
    throw new HttpsError('failed-precondition', all.block);
  const blocked = blockFor(all);
  if (blocked) throw new HttpsError('failed-precondition', blocked.block);
  const target = pickTarget(all);
  if (str(raw.targetId) !== target.id)
    throw new HttpsError('aborted', 'These assignments changed. Try again.');
  const sources = all.filter((a) => a !== target);
  const keep = rec(raw.keep);
  const byId = new Map(all.map((a) => [a.id, a]));

  // Which assignment each student's result comes from.
  const from = new Map<string, Loaded>();
  for (const [key, list] of workByKey(all)) {
    if (list.length === 1) {
      from.set(key, list[0]);
      continue;
    }
    const pick = byId.get(str(keep[key]));
    if (!pick || !list.includes(pick))
      throw new HttpsError('aborted', 'Select a result for every student.');
    from.set(key, pick);
  }
  // Students with no work anywhere keep a row, from the target when it has one.
  for (const a of [...sources].reverse())
    for (const key of a.responses.keys())
      if (!from.has(key) && !target.responses.has(key)) from.set(key, a);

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
    keptFromSource
  );
  await target.sessionRef.set(session, { merge: true });
  await target.assignmentRef.set(
    {
      ...assignment,
      mergedFrom: [
        ...(Array.isArray(target.assignment.mergedFrom)
          ? (target.assignment.mergedFrom as unknown[])
          : []),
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

  for (const [key, a] of from)
    if (a !== target) await moveResponse(deps, a, target, key);
  for (const s of sources) await movePointers(deps, s, target, keepTargetFor);
  for (const s of sources) await removeSource(deps, s);

  logger.info('mergeQuizAssignments: merged', {
    targetId: target.id,
    sources: sources.map((s) => s.id),
    moved: [...from.values()].filter((a) => a !== target).length,
  });
  return {
    targetId: target.id,
    merged: sources.length,
    schoologySources: sources.filter((s) => s.schoology).map((s) => s.id),
  };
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
    allowed: (c) => isGlobalFeatureGranted(db, MERGE_FEATURE, c.email, c.uid),
    now: () => Date.now(),
  };
}

export const mergeQuizAssignmentsV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 540,
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    const raw = rec(request.data);
    const deps = liveDeps();
    const caller = callerOf(request);
    if (raw.apply !== true) {
      await assertViewAsAllowed(request, { read: true });
      return previewMerge(deps, caller, raw);
    }
    await assertViewAsAllowed(request);
    return applyMerge(deps, caller, raw);
  }
);
