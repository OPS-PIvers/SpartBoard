import { logger } from 'firebase-functions';
import * as admin from './firebaseAdmin';
import { safeErr } from './safeLog';

const QUIZ_SESSIONS = 'quiz_sessions';
const MAX_PER_RUN = 200;

interface HeldPass {
  from: number | null;
  until: number;
}

interface PeriodRow {
  state?: unknown;
  closedAt?: unknown;
  openAt?: unknown;
  closeAt?: unknown;
}

/** What the sweep does with a quiz kept live for passes after every class closed. */
export type HeldRunStep =
  | { kind: 'clear' }
  | {
      kind: 'wait';
      hold: { until: number; students: Record<string, HeldPass> };
    }
  | { kind: 'end' };

/** Mirrors the client's `isClassClosed`: closed by hand, or its close time passed. */
function classClosed(row: PeriodRow, now: number): boolean {
  if (row.state === 'closed' && row.closedAt != null) return true;
  if (row.state === 'paused' || row.state === 'closed') return false;
  if (typeof row.openAt === 'number' && now < row.openAt) return false;
  return typeof row.closeAt === 'number' && now >= row.closeAt;
}

/** Decides one held run: forget the hold, keep waiting on passes, or end it. */
export function heldRunStep(
  session: Record<string, unknown>,
  now: number
): HeldRunStep {
  if (session.status === 'ended') return { kind: 'clear' };
  const pa = session.periodAccess as Record<string, PeriodRow> | undefined;
  // A class the teacher opened again runs on Manual timing, so only the teacher ends it.
  if (
    !pa ||
    typeof pa !== 'object' ||
    !Object.values(pa).every((row) => classClosed(row ?? {}, now))
  )
    return { kind: 'clear' };
  const access = (session.studentAccess ?? {}) as Record<string, unknown>;
  const from = (session.studentAccessFrom ?? {}) as Record<string, unknown>;
  const students: Record<string, HeldPass> = {};
  let until = 0;
  for (const [uid, v] of Object.entries(access)) {
    if (typeof v !== 'number' || v <= now) continue;
    const f = from[uid];
    students[uid] = {
      from: typeof f === 'number' && f > now ? f : null,
      until: v,
    };
    until = Math.max(until, v);
  }
  return until > 0
    ? { kind: 'wait', hold: { until, students } }
    : { kind: 'end' };
}

/** A value usable as one Firestore document id: a non-empty single path segment. */
export function isDocId(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    Buffer.byteLength(v, 'utf8') <= 1500 &&
    !v.includes('/') &&
    v !== '.' &&
    v !== '..' &&
    !/^__.*__$/.test(v)
  );
}

/** Sweep failures before a session's hold is dropped, so one that never works can't hold its place. */
export const MAX_SWEEP_FAILURES = 3;
/** Docs read per run at most, so failing sessions are paged past without an unbounded scan. */
const MAX_SCAN_PER_RUN = 1000;
/** Sessions handled per teacher per run, so one teacher can't fill the run. */
export const MAX_PER_TEACHER = 20;
/** No new session starts after this, leaving the shared job time for the idle sweep. */
export const TIME_BUDGET_MS = 120_000;
/** Longest uid kept as a field path segment. */
const MAX_UID_BYTES = 1500;

type Step = HeldRunStep['kind'] | null;

async function processHeld(
  db: admin.firestore.Firestore,
  ref: admin.firestore.DocumentReference
): Promise<Step> {
  return db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    const data = fresh.data();
    if (!data || data.passHold == null) return null;
    const teacherUid = isDocId(data.teacherUid) ? data.teacherUid : null;
    const rawId: unknown = data.assignmentId;
    const assignmentId =
      typeof rawId !== 'string' || rawId === ''
        ? ref.id
        : isDocId(rawId)
          ? rawId
          : null;
    const assignmentRef =
      teacherUid && assignmentId
        ? db
            .collection('users')
            .doc(teacherUid)
            .collection('quiz_assignments')
            .doc(assignmentId)
        : null;
    const assignment = assignmentRef
      ? (await tx.get(assignmentRef)).data()
      : undefined;
    const plcId = (assignment?.plc as { id?: unknown } | undefined)?.id;
    const plcRef = isDocId(plcId) ? db.collection('plcs').doc(plcId) : null;
    const indexRef =
      plcRef && assignmentId
        ? plcRef.collection('assignment_index').doc(assignmentId)
        : null;
    const index = indexRef ? (await tx.get(indexRef)).data() : undefined;
    const plc = index && plcRef ? (await tx.get(plcRef)).data() : undefined;
    // Only the teacher's own row in a PLC they still belong to, as the rules require.
    const indexMine =
      !!index &&
      index.ownerUid === teacherUid &&
      Array.isArray(plc?.memberUids) &&
      plc.memberUids.includes(teacherUid);
    const s = heldRunStep(data, Date.now());
    const del = admin.firestore.FieldValue.delete();
    if (s.kind === 'clear') {
      tx.update(ref, { passHold: del });
      if (assignment && assignmentRef)
        tx.update(assignmentRef, { passHold: del });
    } else if (s.kind === 'wait') {
      tx.update(ref, { passHold: s.hold });
      if (assignment && assignmentRef)
        tx.update(assignmentRef, { passHold: s.hold });
    } else {
      const at = Date.now();
      const reopened = Array.isArray(data.reopenedFor)
        ? new Set(
            (data.reopenedFor as unknown[]).filter(
              (u): u is string =>
                typeof u === 'string' &&
                u.length > 0 &&
                Buffer.byteLength(u, 'utf8') <= MAX_UID_BYTES
            )
          )
        : new Set<string>();
      // Field paths by segment, so a uid with a dot or reserved character can't throw or hit another field.
      const passes: unknown[] = [];
      for (const uid of reopened)
        passes.push(
          new admin.firestore.FieldPath('studentAccess', uid),
          del,
          new admin.firestore.FieldPath('studentAccessFrom', uid),
          del
        );
      // The same writes as the teacher's End (commitQuizLifecycle).
      tx.update(
        ref,
        'status',
        'ended',
        'endedAt',
        at,
        'autoProgressAt',
        null,
        'revealedAnswers',
        del,
        'reopenedFor',
        del,
        'passHold',
        del,
        ...passes
      );
      if (assignment && assignmentRef)
        tx.update(assignmentRef, {
          status: 'inactive',
          updatedAt: at,
          reopenedFor: del,
          passHold: del,
        });
      // The PLC index mirror the client's End writes, so the row moves to Completed.
      if (indexRef && indexMine) tx.update(indexRef, { status: 'inactive' });
    }
    return s.kind;
  });
}

/** Counts a failed sweep on the hold, and drops the hold once it has failed too often. */
async function noteFailure(
  snap: admin.firestore.QueryDocumentSnapshot
): Promise<void> {
  const failures: unknown = snap.get('passHold.sweepFailures');
  const prior = typeof failures === 'number' ? failures : 0;
  const pre = { lastUpdateTime: snap.updateTime };
  const drop = prior + 1 >= MAX_SWEEP_FAILURES;
  if (drop)
    logger.warn('[endHeldQuizRuns] dropping hold after repeated failures', {
      sessionId: snap.id,
      failures: prior + 1,
    });
  await (
    drop
      ? snap.ref.update({ passHold: admin.firestore.FieldValue.delete() }, pre)
      : snap.ref.update({ 'passHold.sweepFailures': prior + 1 }, pre)
  ).catch((err: unknown) =>
    logger.warn('[endHeldQuizRuns] could not record failure', {
      sessionId: snap.id,
      err: safeErr(err),
    })
  );
}

/** Ends quizzes whose classes all closed while students held passes, once the last pass runs out. */
export async function runEndHeldQuizRuns(
  db: admin.firestore.Firestore,
  now = Date.now(),
  budgetMs = TIME_BUDGET_MS
): Promise<{
  ended: number;
  waiting: number;
  cleared: number;
  failed: number;
}> {
  const out = { ended: 0, waiting: 0, cleared: 0, failed: 0 };
  const started = Date.now();
  const perTeacher = new Map<string, number>();
  let outOfTime = false;
  let last: admin.firestore.QueryDocumentSnapshot | undefined;
  // Pages past sessions that fail, so they can't fill the window ahead of others.
  for (
    let scanned = 0;
    out.ended + out.waiting + out.cleared < MAX_PER_RUN &&
    scanned < MAX_SCAN_PER_RUN &&
    !outOfTime;
  ) {
    let q = db
      .collection(QUIZ_SESSIONS)
      .where('passHold.until', '<=', now)
      .orderBy('passHold.until')
      .limit(MAX_PER_RUN);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    scanned += snap.size;
    for (const docSnap of snap.docs) {
      if (out.ended + out.waiting + out.cleared >= MAX_PER_RUN) break;
      if (Date.now() - started > budgetMs) {
        outOfTime = true;
        break;
      }
      const teacher: unknown = docSnap.get('teacherUid');
      const key = typeof teacher === 'string' ? teacher : '';
      const seen = perTeacher.get(key) ?? 0;
      if (seen >= MAX_PER_TEACHER) continue;
      perTeacher.set(key, seen + 1);
      try {
        const step = await processHeld(db, docSnap.ref);
        if (step === 'end') out.ended++;
        else if (step === 'wait') out.waiting++;
        else if (step === 'clear') out.cleared++;
      } catch (err) {
        out.failed++;
        logger.error('[endHeldQuizRuns] failed', {
          sessionId: docSnap.id,
          err: safeErr(err),
        });
        await noteFailure(docSnap);
      }
    }
    if (snap.size < MAX_PER_RUN) break;
    last = snap.docs[snap.docs.length - 1];
  }
  if (out.ended + out.waiting + out.cleared + out.failed > 0)
    logger.info('[endHeldQuizRuns] done', out);
  return out;
}
