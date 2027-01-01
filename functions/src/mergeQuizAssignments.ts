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
import { STUDENT_VERSIONS_COLLECTION } from './shared/supportStaff';
import { movedQuizGrade, quizGradeRef } from './quizGradeDocs';
import { quizGradeApplies } from './shared/readQuizGrade';
import { setStudentTimeDocs, withQuizStudentTimes } from './quizStudentTimes';
import { studentPassWindows } from './shared/passWindows';
import {
  readsStudentTimeDocs,
  type StudentTimePatch,
} from './shared/studentTimeDocs';
import { stringsIn } from './utils/guards';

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
export const MERGE_LOCK_MS = MERGE_TIMEOUT_S * 1000;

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
  pct: number | null;
  submittedAt: number | null;
  attempts: number;
}

export interface MergeConflict {
  responseKey: string;
  studentUid: string;
  results: Record<string, MergeCell>;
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

export interface MergeDeps {
  db: Firestore;
  subcollections: (ref: DocRef) => Promise<string[]>;
  deleteTree: (ref: DocRef) => Promise<void>;
  copyPrefix: (from: string, to: string) => Promise<void>;
  deletePrefix: (prefix: string) => Promise<void>;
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
const rec = (v: unknown): Doc =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Doc) : {};
const millis = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const t = v as { toMillis?: () => number } | null;
  return t && typeof t.toMillis === 'function' ? t.toMillis() : null;
};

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
      ...(q.partGroup || q.orderingByPosition
        ? [q.partGroup ?? null, !!q.needsPartA, !!q.orderingByPosition]
        : []),
      ...(q.teacherScored ? ['teacherScored'] : []),
    ]);
  const slots = (Array.isArray(session.bankSlots) ? session.bankSlots : [])
    .map((s) => rec(s))
    .map((s) => [
      str(s.id),
      num(s.count),
      num(s.points),
      sort(stringsIn(s.poolQuestionIds)),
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

const answersOf = (a: Loaded): string =>
  questionFingerprint(a.questions, a.session) +
  stable([
    a.assignment.localizedFibAnswers ?? null,
    [...stringsIn(a.assignment.lenientFibLocales)].sort(),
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

const hasPass = (a: Loaded, now: number): boolean =>
  !!a.session.passHold ||
  stringsIn(a.session.reopenedFor).length > 0 ||
  Object.values(rec(a.session.studentAccess)).some((until) => num(until) > now);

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
  const stored = sSnap.data();
  if (!assignment || !stored || stored.teacherUid !== uid) return null;
  if (str(assignment.mergedInto)) return null;
  const session = await withQuizStudentTimes(sessionRef, stored);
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

interface Student {
  rows: Row[];
  withWork: Loaded[];
}

const PIN_KEY_RE = /^pin-[a-z0-9_]+-([a-z0-9_]+)$/;

interface Rename {
  key: string;
  period: string;
}

const pinParts = (key: string) => /^pin-([a-z0-9_]+)-([a-z0-9_]+)$/.exec(key);

function periodFor(
  key: string,
  target: Loaded,
  names: readonly string[]
): string {
  const seg = pinParts(key)?.[1] ?? '';
  const own = str(target.responses.get(key)?.classPeriod);
  if (seg && own && encodeResponseKeySegment(own) === seg) return own;
  return names.find((n) => encodeResponseKeySegment(n) === seg) ?? '';
}

function keptClassName(target: Loaded, classId: string): string {
  const named = str(rec(target.session.classPeriodByClassId)[classId]);
  if (named) return named;
  const seen = new Set<string>();
  for (const [key, r] of target.responses) {
    const seg = pinParts(key)?.[1];
    const period = str(r.classPeriod);
    if (
      str(r.classId) === classId &&
      seg &&
      period &&
      encodeResponseKeySegment(period) === seg
    )
      seen.add(period);
  }
  return seen.size === 1 ? [...seen][0] : '';
}

interface ClassNames {
  byClassId: Record<string, string>;
  retiredSegments: ReadonlySet<string>;
}

const classIdsOf = (a: Loaded) => {
  const ids = stringsIn(a.session.classIds);
  const one = str(a.session.classId);
  return ids.length > 0 ? ids : one ? [one] : [];
};

function renameToKeptClass(
  target: Loaded,
  from: ReadonlyMap<string, Loaded>,
  drop: readonly string[],
  destOf: Map<string, Rename>
): void {
  const finalKeys = new Set(
    [...target.responses.keys()].filter((k) => !drop.includes(k))
  );
  for (const [key, a] of from)
    if (a !== target) finalKeys.add(destOf.get(key)?.key ?? key);
  for (const [key, a] of from) {
    const parts = pinParts(key);
    if (a === target || destOf.has(key) || !parts) continue;
    const row = a.responses.get(key);
    const classId = str(row?.classId);
    const ownName =
      str(rec(a.session.classPeriodByClassId)[classId]) ||
      str(row?.classPeriod);
    if (!classId || encodeResponseKeySegment(ownName) !== parts[1]) continue;
    const name = keptClassName(target, classId);
    const seg = encodeResponseKeySegment(name);
    if (!name || seg === parts[1]) continue;
    const destKey = `pin-${seg}-${parts[2]}`;
    if (finalKeys.has(destKey)) continue;
    finalKeys.delete(key);
    finalKeys.add(destKey);
    destOf.set(key, { key: destKey, period: name });
  }
}

function mergedClassNames(
  target: Loaded,
  sources: readonly Loaded[],
  from: ReadonlyMap<string, Loaded>,
  drop: readonly string[],
  destOf: ReadonlyMap<string, Rename>
): ClassNames {
  const all = [target, ...sources];
  const byClassId: Record<string, string> = {};
  for (const classId of new Set(all.flatMap(classIdsOf))) {
    const name = keptClassName(target, classId);
    if (name) byClassId[classId] = name;
  }
  const allNames = [
    ...new Set(
      all.flatMap((a) => [
        ...stringsIn(a.session.periodNames),
        ...stringsIn(a.assignment.periodNames),
      ])
    ),
  ];
  const candidates = new Set<string>();
  for (const s of sources)
    for (const classId of classIdsOf(s)) {
      const own = str(rec(s.session.classPeriodByClassId)[classId]);
      const kept = byClassId[classId];
      if (
        own &&
        kept &&
        encodeResponseKeySegment(own) !== encodeResponseKeySegment(kept)
      )
        candidates.add(own);
    }
  for (const [key, dest] of destOf) {
    const oldSeg = pinParts(key)?.[1] ?? '';
    const oldPeriod = str(from.get(key)?.responses.get(key)?.classPeriod);
    if (oldPeriod) candidates.add(oldPeriod);
    for (const n of allNames)
      if (encodeResponseKeySegment(n) === oldSeg) candidates.add(n);
    candidates.delete(dest.period);
  }
  const used = new Set<string>();
  const use = (name: string) => {
    if (name) used.add(encodeResponseKeySegment(name));
  };
  const merged: Doc = Object.assign(
    {},
    ...[...sources, target].map((a) => rec(a.session.classPeriodByClassId)),
    byClassId
  ) as Doc;
  for (const v of Object.values(merged)) use(str(v));
  for (const [key, r] of target.responses)
    if (!drop.includes(key)) {
      use(str(r.classPeriod));
      const seg = pinParts(key)?.[1];
      if (seg) used.add(seg);
    }
  for (const [key, a] of from) {
    if (a === target) continue;
    const dest = destOf.get(key);
    use(dest?.period ?? str(a.responses.get(key)?.classPeriod));
    const seg = pinParts(dest?.key ?? key)?.[1];
    if (seg) used.add(seg);
  }
  return {
    byClassId,
    retiredSegments: new Set(
      [...candidates]
        .map((n) => encodeResponseKeySegment(n))
        .filter((seg) => !used.has(seg))
    ),
  };
}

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
      classIds: stringsIn(a.session.classIds),
      schoology: a.schoology,
    })),
    conflicts: await buildConflicts(deps, all),
  };
}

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

export function mergedTargeting(
  target: Loaded,
  sources: readonly Loaded[],
  keptFromSource: ReadonlySet<string>,
  now: number,
  names: ClassNames = { byClassId: {}, retiredSegments: new Set() }
): { session: Doc; assignment: Doc } {
  const all = [target, ...sources];
  const union = (field: string, of: (a: Loaded) => Doc) => [
    ...new Set(all.flatMap((a) => stringsIn(of(a)[field]))),
  ];
  const periodNamesOf = (of: (a: Loaded) => Doc) =>
    union('periodNames', of).filter(
      (n) => !names.retiredSegments.has(encodeResponseKeySegment(n))
    );
  const classIds = [...new Set(all.flatMap(classIdsOf))];
  const students = (a: Loaded) => a.assignment.targetMode === 'students';
  const whole = new Set(
    all
      .filter((a) => !students(a))
      .flatMap((a) => {
        const narrowed = new Set(stringsIn(a.session.studentTargetClassIds));
        return classIdsOf(a).filter((id) => !narrowed.has(id));
      })
  );
  const allStudents = all.every(students);
  const narrowed = allStudents ? [] : classIds.filter((id) => !whole.has(id));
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
  const periodAccess: Doc = {};
  for (const s of sources)
    for (const [cls, row] of Object.entries(rec(s.session.periodAccess)))
      periodAccess[cls] = {
        ...rec(row),
        state: 'closed',
        closedAt: num(rec(row).closedAt) || now,
      };
  Object.assign(periodAccess, rec(target.session.periodAccess));
  for (const [cls, label] of Object.entries(names.byClassId))
    if (periodAccess[cls])
      periodAccess[cls] = { ...rec(periodAccess[cls]), label };
  const dueAtByClassId: Doc = {};
  for (const a of [...sources, target]) {
    const own = rec(a.session.dueAtByClassId);
    const base = millis(a.session.dueAt);
    for (const cls of classIdsOf(a)) {
      const due = typeof own[cls] === 'number' ? own[cls] : base;
      if (due !== null) dueAtByClassId[cls] = due;
    }
  }
  const byUid = (
    field: string,
    of: (a: Loaded) => Doc = (a) => a.assignment
  ) => {
    const out = mapOf(field, of);
    for (const s of sources)
      for (const [uid, v] of Object.entries(rec(of(s)[field])))
        if (keptFromSource.has(uid)) out[uid] = v;
    return out;
  };
  const shared: Doc = {
    classIds,
    rosterIds: union('rosterIds', (a) => a.session),
    periodNames: periodNamesOf((a) => a.session),
    classPeriodByClassId: {
      ...mapOf('classPeriodByClassId', (a) => a.session),
      ...names.byClassId,
    },
    periodAccess,
    ...(allStudents ? {} : { studentTargetClassIds: narrowed }),
  };
  const studentOwnTimes = byUid('studentOwnTimes', (a) => a.session);
  const ownTimesTaken = byUid('ownTimesTaken', (a) => a.session);
  const ownTimesByStudentUid = byUid('ownTimesByStudentUid');
  const session: Doc = {
    ...shared,
    ...(Object.keys(studentOwnTimes).length > 0 ? { studentOwnTimes } : {}),
    ...(Object.keys(ownTimesTaken).length > 0 ? { ownTimesTaken } : {}),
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
    periodNames: periodNamesOf((a) => a.assignment),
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
    ...(Object.keys(ownTimesByStudentUid).length > 0
      ? { ownTimesByStudentUid }
      : {}),
  };
  return { session, assignment };
}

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

async function clearChildren(deps: MergeDeps, ref: DocRef): Promise<void> {
  for (const name of await deps.subcollections(ref))
    await inPool((await ref.collection(name).get()).docs, POOL, (d) =>
      deps.deleteTree(d.ref)
    );
}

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

  const grade = await quizGradeRef(source.sessionRef, key).get();
  const gradeTo = quizGradeRef(target.sessionRef, destKey);
  if (grade.exists && quizGradeApplies(live, grade.data()))
    await gradeTo.set(
      movedQuizGrade(
        map(grade.data() ?? {}),
        map(live),
        target.session.scoreVisibility,
        deps.now()
      )
    );
  else await gradeTo.delete();

  const seats = await source.sessionRef
    .collection('seats')
    .where('responseKey', '==', key)
    .get();
  for (const s of seats.docs) {
    const seatTo = target.sessionRef.collection('seats').doc(s.id);
    const holder = str((await seatTo.get()).data()?.responseKey);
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
  await toRef.set(dest ? { ...moved, classPeriod: dest.period } : moved);

  if (!studentUid) return;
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
  await source.assignmentRef.update({ mergedInto: targetId });
  await removeLinks(
    deps,
    str(source.session.teacherUid),
    source.id,
    source.session,
    source.assignment,
    [...source.responses.values()].map((r) => str(r.studentUid))
  );
  await deps.deleteTree(source.sessionRef);
  await deps.deleteTree(source.assignmentRef);
}

const assignmentsOf = (deps: MergeDeps, uid: string) =>
  deps.db.collection('users').doc(uid).collection('quiz_assignments');

const lockUntil = (v: unknown): number =>
  typeof v === 'number' ? v : num(rec(v).until);

interface Lock {
  release: () => Promise<void>;
  held: (ids: readonly string[]) => Promise<void>;
}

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

async function dropResponse(
  deps: MergeDeps,
  target: Loaded,
  key: string,
  keptUids: ReadonlySet<string>
): Promise<void> {
  const { db } = deps;
  await deps.deleteTree(target.sessionRef.collection('responses').doc(key));
  await target.sessionRef.collection('attemptScores').doc(key).delete();
  await quizGradeRef(target.sessionRef, key).delete();
  for (const [ref, name] of [
    [target.sessionRef, 'seats'],
    [target.assignmentRef, 'live_log'],
  ] as const)
    for (const d of (
      await ref.collection(name).where('responseKey', '==', key).get()
    ).docs)
      await d.ref.delete();
  await deps.deletePrefix(`${MEDIA_ROOT}/${target.id}/${key}/`);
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

export function keptTimes(
  target: Loaded,
  from: ReadonlyMap<string, Loaded>,
  keepTargetFor: ReadonlySet<string>
): Record<string, StudentTimePatch> {
  const remove = () => admin.firestore.FieldValue.delete();
  const out: Record<string, StudentTimePatch> = {};
  for (const [key, a] of from) {
    const uid = str(a.responses.get(key)?.studentUid);
    if (a === target || !uid || keepTargetFor.has(uid)) continue;
    const worked = studentPassWindows(a.session, uid);
    const letIn = rec(a.session.studentLetIn)[uid];
    const patch: StudentTimePatch = {};
    if (worked.length > 0) patch.studentWorked = worked;
    else if (uid in rec(target.session.studentWorked))
      patch.studentWorked = remove();
    if (letIn !== undefined) patch.studentLetIn = letIn;
    else if (uid in rec(target.session.studentLetIn))
      patch.studentLetIn = remove();
    if (Object.keys(patch).length > 0) out[uid] = patch;
  }
  return out;
}

async function writeMergedSession(
  deps: MergeDeps,
  target: Loaded,
  from: ReadonlyMap<string, Loaded>,
  keepTargetFor: ReadonlySet<string>,
  merged: Doc
): Promise<void> {
  const kept = keptTimes(target, from, keepTargetFor);
  const worked: Doc = {};
  const letIns: Doc = {};
  const fields: admin.firestore.FieldPath[] = [];
  const docs: Record<string, StudentTimePatch> = {};
  for (const [uid, patch] of Object.entries(kept)) {
    docs[uid] = { ...patch };
    for (const [field, values] of [
      ['studentWorked', worked],
      ['studentLetIn', letIns],
    ] as const) {
      if (!(field in patch)) continue;
      values[uid] = patch[field];
      fields.push(new admin.firestore.FieldPath(field, uid));
    }
  }
  for (const field of ['studentOwnTimes', 'ownTimesTaken'] as const)
    for (const [uid, value] of Object.entries(rec(merged[field])))
      (docs[uid] ??= {})[field] = value;
  const batch = deps.db.batch();
  const hidden = readsStudentTimeDocs(target.session);
  const shared = { ...merged };
  if (hidden) {
    delete shared.studentOwnTimes;
    delete shared.ownTimesTaken;
  }
  batch.set(target.sessionRef, shared, { merge: true });
  if (!hidden && fields.length > 0)
    batch.set(
      target.sessionRef,
      {
        ...(Object.keys(worked).length > 0 ? { studentWorked: worked } : {}),
        ...(Object.keys(letIns).length > 0 ? { studentLetIn: letIns } : {}),
      },
      { mergeFields: fields }
    );
  setStudentTimeDocs(batch, target.sessionRef, docs);
  await batch.commit();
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
  await sweepOrphans(
    deps,
    uid,
    stringsIn(
      (Array.isArray(target.assignment.mergedFrom)
        ? (target.assignment.mergedFrom as unknown[])
        : []
      ).map((m) => rec(m).id)
    ).filter((id) => ID_RE.test(id) && !byId.has(id))
  );

  const from = new Map<string, Loaded>();
  const destOf = new Map<string, Rename>();
  const periodNames = [
    ...new Set(all.flatMap((a) => stringsIn(a.session.periodNames))),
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
    if (own.length === 1 && keys.length === 1) {
      const period = periodFor(own[0].key, target, periodNames);
      if (period) destOf.set(keys[0], { key: own[0].key, period });
    }
  }

  renameToKeptClass(target, from, drop, destOf);
  const names = mergedClassNames(target, sources, from, drop, destOf);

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
    now,
    names
  );
  const earlier = (
    Array.isArray(target.assignment.mergedFrom)
      ? (target.assignment.mergedFrom as unknown[])
      : []
  ).filter((m) => !sources.some((s) => s.id === str(rec(m).id)));
  await writeMergedSession(deps, target, from, keepTargetFor, session);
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
      return previewMerge(deps, caller, raw, {
        sweep: readViewAsClaim(request) === null,
      });
    }
    await assertViewAsAllowed(request);
    return applyMerge(deps, caller, raw);
  }
);
