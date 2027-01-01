import * as logger from 'firebase-functions/logger';
import type * as admin from '../firebaseAdmin';
import {
  GRADEBOOK_COLLECTIONS,
  missingAfter,
  sessionStudentUids,
  unopenedRow,
  type SessionAssignees,
  type SessionClass,
  type SessionStudent,
  type GradeIndexRow,
  type UnopenedRow,
} from '../shared/gradebookCore';
import { isForeignPointer } from '../shared/pointerOwnership';
import { isLmsClassId } from '../verifiedClassList';
import {
  ASSIGNMENT_COLLECTION_BY_KIND,
  pointerRefsFromAssignment,
  uidForRef,
  type AssignmentKind,
} from '../studentAssignmentTargets';
import { STUDENT_PSEUDONYM_HMAC_SECRET } from '../secrets';
import {
  assembleRow,
  classCloseFor,
  effectiveDueAt,
  extendedToFor,
  rowId,
  toMillis,
} from './gradeRowMath';
import { ownWindowInForce } from '../shared/studentWindow';
import type { SessionContext } from './gradeIndex';
import type { ClassStudents } from './projectMemberAuthority';
import { RosterUnavailableError } from './rosterUnavailable';
import type { IndexRow, RowScore, SessionMeta } from './types';
import { asRecord, nonEmptyStringsIn } from '../utils/guards';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

export type ClassEnrollmentLookup = (
  ownerUid: string,
  classId: string
) => Promise<ClassStudents>;

export interface SessionRowDeps {
  enrollment: ClassEnrollmentLookup;
  hmacSecret: () => string;
}

const POINTER_CHUNK = 25;
const RETRY_LOOKUP_MS = 60 * 60_000;
const ENROLLMENT_CACHE_MS = 90_000;
const JUST_ASSIGNED_MS = 24 * 60 * 60_000;
const FIRST_WORK_CACHE_MS = 10 * 60_000;
const FIRST_WORK_ROW_LIMIT = 20_000;
type FirstWork = ReadonlyMap<string, number>;
const firstWorkCache = new Map<
  string,
  { at: number; firstWork: Promise<FirstWork> }
>();
const enrollmentCache = new Map<
  string,
  { at: number; students: Promise<ClassStudents> }
>();
let depsOverride: SessionRowDeps | null = null;

export function __setSessionRowDeps(deps: SessionRowDeps | null): void {
  depsOverride = deps;
  enrollmentCache.clear();
  firstWorkCache.clear();
}

export function sessionRowDeps(db: Firestore): SessionRowDeps {
  if (depsOverride) return depsOverride;
  return {
    hmacSecret: () => STUDENT_PSEUDONYM_HMAC_SECRET.value(),
    enrollment: (ownerUid, classId) => {
      const key = `${ownerUid}\n${classId}`;
      const now = Date.now();
      const hit = enrollmentCache.get(key);
      if (hit && now - hit.at <= ENROLLMENT_CACHE_MS) return hit.students;
      const students = import('./projectMemberAuthority').then((m) =>
        m.loadTaughtClassStudentUids(db, ownerUid, classId)
      );
      const stored = { at: now, students };
      enrollmentCache.set(key, stored);
      const evict = () => {
        if (enrollmentCache.get(key) === stored) enrollmentCache.delete(key);
      };
      students.then((r) => {
        if (r.degraded || r.uids.size === 0) evict();
      }, evict);
      return students;
    },
  };
}

const hasRoster = (classId: string): boolean =>
  !classId.startsWith('local:') && !isLmsClassId(classId);

export function takesSessionRow(ctx: SessionContext): boolean {
  const { kind, session, meta } = ctx;
  if (kind === 'projects' || meta.viewOnly) return false;
  if (kind === 'flashcards') return session.kind === 'check';
  if (kind === 'mini-app') return session.submissionsEnabled === true;
  return true;
}

function emptyScore(ctx: SessionContext, studentUid: string): RowScore {
  const scored = ctx.score(studentUid, { studentUid }, studentUid);
  return {
    rawPct: null,
    points: null,
    max: scored?.max ?? null,
    state: 'not-attempted',
    submittedAt: null,
    targetEvidence: [],
    published:
      ctx.kind === 'mini-app'
        ? ctx.session.showCorrectAnswers !== false ||
          (ctx.session.scoreVisibility !== 'none' &&
            toMillis(ctx.session.scorePublishedAt) !== null)
        : (scored?.published ?? true),
    classId: null,
    attemptNumber: null,
  };
}

async function assignmentDoc(db: Firestore, ctx: SessionContext): Promise<Doc> {
  const collection =
    ctx.kind in ASSIGNMENT_COLLECTION_BY_KIND
      ? ASSIGNMENT_COLLECTION_BY_KIND[ctx.kind as AssignmentKind]
      : null;
  if (!collection) return {};
  const snap = await db
    .collection('users')
    .doc(ctx.meta.ownerUid)
    .collection(collection)
    .doc(ctx.meta.assignmentId)
    .get();
  return snap.data() ?? {};
}

async function namedStudents(
  db: Firestore,
  ctx: SessionContext,
  assignment: Doc,
  classMax: number | null,
  secret: string
): Promise<Record<string, SessionStudent>> {
  const { meta } = ctx;
  const students: Record<string, SessionStudent> = {};
  const uids = pointerRefsFromAssignment(assignment).map((ref) =>
    uidForRef(ref, secret)
  );
  for (let i = 0; i < uids.length; i += POINTER_CHUNK) {
    await Promise.all(
      uids.slice(i, i + POINTER_CHUNK).map(async (uid) => {
        const snap = await db
          .collection('student_assignments')
          .doc(uid)
          .collection('items')
          .doc(meta.assignmentId)
          .get();
        const data = snap.data();
        if (
          !data ||
          isForeignPointer(data, {
            sessionId: meta.sessionId,
            teacherUid: meta.ownerUid,
          })
        )
          return;
        const override = asRecord(data.override);
        const dueAt = toMillis(data.dueAt);
        const ownWindow = ownWindowInForce(meta.ownTimes, uid, data);
        const extendedTo = extendedToFor(
          meta,
          uid,
          toMillis(asRecord(ownWindow?.override).closeAt)
        );
        const max =
          nonEmptyStringsIn(override.questionIds).length > 0
            ? emptyScore(ctx, uid).max
            : classMax;
        students[uid] = {
          ...(typeof data.classId === 'string' &&
          meta.classIds.includes(data.classId)
            ? { classId: data.classId }
            : {}),
          ...(data.excluded === true ? { excluded: true as const } : {}),
          ...(override.onPaper === true ? { onPaper: true as const } : {}),
          ...(dueAt !== null ? { dueAt } : {}),
          ...(extendedTo !== undefined ? { extendedTo } : {}),
          ...(max !== null && max !== classMax ? { max } : {}),
        };
      })
    );
  }
  return students;
}

async function loadFirstWork(
  db: Firestore,
  classId: string
): Promise<FirstWork> {
  const snap = await db
    .collection(GRADEBOOK_COLLECTIONS.index)
    .where('classIds', 'array-contains', classId)
    .select(
      'kind',
      'studentUid',
      'classId',
      'submittedAt',
      'createdAt',
      'attempts'
    )
    .limit(FIRST_WORK_ROW_LIMIT)
    .get();
  const firstWork = new Map<string, number>();
  for (const doc of snap.docs) {
    const row = doc.data() as Partial<GradeIndexRow>;
    if (!row.studentUid || row.classId !== classId || row.kind === 'projects')
      continue;
    const times = [row.submittedAt, ...(row.attempts ?? []).map((a) => a.at)]
      .map((at) => at ?? 0)
      .filter((at) => at > 0);
    if (times.length === 0) continue;
    const at = Math.max(Math.min(...times), row.createdAt ?? 0);
    firstWork.set(
      row.studentUid,
      Math.min(at, firstWork.get(row.studentUid) ?? at)
    );
  }
  return firstWork;
}

function firstWorkInClass(db: Firestore, classId: string): Promise<FirstWork> {
  const now = Date.now();
  const hit = firstWorkCache.get(classId);
  if (hit && now - hit.at <= FIRST_WORK_CACHE_MS) return hit.firstWork;
  const stored = { at: now, firstWork: loadFirstWork(db, classId) };
  firstWorkCache.set(classId, stored);
  stored.firstWork.catch(() => {
    if (firstWorkCache.get(classId) === stored) firstWorkCache.delete(classId);
  });
  return stored.firstWork;
}

function assignedAt(ctx: SessionContext, assignment: Doc): number | null {
  const merged = Array.isArray(assignment.mergedFrom)
    ? assignment.mergedFrom.map((m) => toMillis(asRecord(m).createdAt))
    : [];
  const times = [
    ctx.madeAt,
    ctx.meta.createdAt,
    toMillis(assignment.createdAt),
    ...merged,
  ].filter((at): at is number => at !== null && at > 0);
  return times.length > 0 ? Math.min(...times) : null;
}

async function studentsWhenAssigned(
  db: Firestore,
  classId: string,
  current: string[],
  given: number | null,
  now: number
): Promise<string[]> {
  if (given === null) return [];
  if (now - given <= JUST_ASSIGNED_MS) return current;
  const firstWork = await firstWorkInClass(db, classId);
  return current.filter((uid) => (firstWork.get(uid) ?? Infinity) <= given);
}

async function sessionClasses(
  db: Firestore,
  ctx: SessionContext,
  given: number | null,
  previous: SessionAssignees | undefined,
  now: number,
  deps: SessionRowDeps
): Promise<{
  classes: Record<string, SessionClass>;
  complete: boolean;
  unavailable: boolean;
}> {
  const { meta } = ctx;
  const classes: Record<string, SessionClass> = {};
  let complete = true;
  let unavailable = false;
  for (const classId of meta.classIds) {
    const stored = previous?.classes[classId];
    let students = stored?.students ?? [];
    let unconfirmed = stored?.unconfirmed ?? [];
    if (
      (students.length === 0 || unconfirmed.length > 0) &&
      !meta.individualTargeting &&
      hasRoster(classId)
    ) {
      try {
        const found = await deps.enrollment(meta.ownerUid, classId);
        if (found.degraded) unavailable = true;
        else {
          const current = [...found.uids];
          const confirmed = await studentsWhenAssigned(
            db,
            classId,
            current,
            given,
            now
          );
          students = [...new Set([...students, ...confirmed])].sort();
          unconfirmed = current.filter((uid) => !students.includes(uid)).sort();
        }
      } catch (err) {
        if (err instanceof RosterUnavailableError) unavailable = true;
        else
          logger.warn('gradeIndex: class list not read', {
            sessionId: meta.sessionId,
            classId,
            error: err instanceof Error ? err.message : String(err),
          });
      }
    }
    if (
      !meta.individualTargeting &&
      (students.length === 0 || unconfirmed.length > 0)
    )
      complete = false;
    classes[classId] = {
      rosterId:
        meta.rosterIdByClassId[classId] ??
        (meta.rosterIds.length === 1 ? meta.rosterIds[0] : null),
      dueAt: effectiveDueAt(meta, classId, null),
      closeAt: classCloseFor(meta, classId),
      students,
      ...(unconfirmed.length > 0 ? { unconfirmed } : {}),
    };
  }
  return { classes, complete, unavailable };
}

function passes(
  assignees: SessionAssignees,
  meta: SessionMeta
): SessionAssignees {
  const students = { ...assignees.students };
  for (const uid of Object.keys(meta.passUntilByUid ?? {})) {
    if (students[uid]?.excluded) continue;
    const extendedTo = extendedToFor(
      meta,
      uid,
      students[uid]?.extendedTo ?? null
    );
    if (extendedTo === undefined) continue;
    const classId = Object.keys(assignees.classes).find((id) =>
      assignees.classes[id].students.includes(uid)
    );
    if (!students[uid] && !classId) continue;
    students[uid] = {
      ...(classId ? { classId } : {}),
      ...students[uid],
      extendedTo,
    };
  }
  return { ...assignees, students };
}

export interface SessionRowBuild {
  row: IndexRow | null;
  nextAt: number | null;
}

export async function buildSessionRow(
  db: Firestore,
  ctx: SessionContext,
  previous: IndexRow | undefined,
  now: number,
  deps: SessionRowDeps = sessionRowDeps(db)
): Promise<SessionRowBuild> {
  if (!takesSessionRow(ctx) || ctx.meta.classIds.length === 0)
    return { row: null, nextAt: null };
  const { meta, session } = ctx;
  const secret = deps.hmacSecret();
  if (!secret) {
    logger.error('gradeIndex: no student id secret, session row left alone', {
      kind: meta.kind,
      sessionId: meta.sessionId,
    });
    return { row: previous ?? null, nextAt: null };
  }
  const assignment = await assignmentDoc(db, ctx);
  const score = emptyScore(ctx, '');
  const [named, enrolled] = await Promise.all([
    namedStudents(db, ctx, assignment, score.max, secret),
    sessionClasses(
      db,
      ctx,
      assignedAt(ctx, assignment),
      previous?.assignees,
      now,
      deps
    ),
  ]);
  const assignees = passes(
    {
      individual: meta.individualTargeting,
      limitedClassIds: nonEmptyStringsIn(session.studentTargetClassIds),
      complete: enrolled.complete,
      paper: nonEmptyStringsIn(assignment.paperCopyBatchIds).length > 0,
      classes: enrolled.classes,
      students: named,
    },
    meta
  );
  const base: IndexRow = {
    ...assembleRow({
      meta,
      studentUid: '',
      score,
      previousAttempts: [],
      assigned: false,
      pointerDueAt: null,
      now,
      previousCreatedAt: previous?.createdAt ?? null,
    }),
    assignees,
  };
  const deadlines = sessionStudentUids(base)
    .map((uid) => unopenedRow(base, uid))
    .filter((r): r is UnopenedRow => r !== null && r.assigned)
    .map(missingAfter)
    .filter((at): at is number => at !== null);
  const archivedAt =
    assignment.status === 'archived' ? toMillis(assignment.archivedAt) : null;
  if (archivedAt !== null && deadlines.every((at) => at > archivedAt))
    return { row: null, nextAt: null };
  const passed = deadlines.filter((at) => at < now);
  const ahead = deadlines.filter((at) => at >= now);
  const next = [
    ...(ahead.length > 0 ? [Math.min(...ahead) + 1] : []),
    ...(enrolled.unavailable ? [now + RETRY_LOOKUP_MS] : []),
  ];
  return {
    row: {
      ...base,
      ...(passed.length > 0 ? { missedAt: Math.max(...passed) } : {}),
    },
    nextAt: next.length > 0 ? Math.min(...next) : null,
  };
}

export const sessionRowId = (kind: string, sessionId: string): string =>
  rowId(kind, sessionId, '');

export function classIdFromSessionRow(
  row: IndexRow | undefined,
  studentUid: string
): string | null {
  const a = row?.assignees;
  if (!a) return null;
  return (
    a.students[studentUid]?.classId ??
    Object.keys(a.classes).find(
      (id) =>
        a.classes[id].students.includes(studentUid) ||
        a.classes[id].unconfirmed?.includes(studentUid)
    ) ??
    null
  );
}
