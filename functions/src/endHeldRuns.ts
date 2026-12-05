import { logger } from 'firebase-functions';
import * as admin from './firebaseAdmin';
import { safeErr } from './safeLog';
import { allClassesClosed, pendingPasses, type PassHold } from './heldPasses';
import { PERIOD_WINDOW_GRACE_MS } from './quizSessionContent';

const MAX_PER_RUN = 200;

/** Session field set when a quiz run ends here: when to turn in what is still open. */
export const TURN_IN_OPEN_AT = 'turnInOpenAt';
export const turnInOpenAtFor = (at: number): number =>
  at + PERIOD_WINDOW_GRACE_MS;

/** What the sweep does with a run kept live for passes after every class closed. */
export type HeldRunStep =
  { kind: 'clear' } | { kind: 'wait'; hold: PassHold } | { kind: 'end' };

/** Every kind whose run a Close can keep live for Let in or Schedule passes. */
export type HeldKind =
  | 'quiz'
  | 'videoActivity'
  | 'miniApp'
  | 'guidedLearning'
  | 'flashcards'
  | 'writing';

type Data = Record<string, unknown>;
type Ref = admin.firestore.DocumentReference;
type Tx = admin.firestore.Transaction;

/** What one kind's End writes, built inside the sweep's transaction. */
interface EndWrites {
  /** Field-path pairs for the session update. */
  session: unknown[];
  /** The assignment doc patch, or null when the kind's End leaves it alone. */
  assignment: Data | null;
  /** The PLC index status the kind's End mirrors, or null for none. */
  indexStatus: string | null;
}

interface KindSpec {
  sessions: string;
  /** Under `users/{teacherUid}`. */
  assignments: string;
  /** The run is already over, so its hold is stale. */
  over: (session: Data, now: number) => boolean;
  /** The assignment doc id for this session, or null when it has none. */
  assignmentId: (session: Data, sessionId: string) => string | null;
  /** Finds the row by its `sessionId` when the session names no valid assignment id. */
  findBySessionId?: true;
  end: (session: Data, assignment: Data | undefined, at: number) => EndWrites;
}

const del = () => admin.firestore.FieldValue.delete();
const FP = (...segs: string[]) => new admin.firestore.FieldPath(...segs);
const pairs = (patch: Data): unknown[] =>
  Object.entries(patch).flatMap(([k, v]) => [FP(k), v]);
const ended = (s: Data) => s.status === 'ended';
const ownId = (_s: Data, id: string) => id;

/** Longest uid kept as a field path segment. */
const MAX_UID_BYTES = 1500;

/** Each kind's End, mirrored field for field from its client lifecycle so a swept run looks teacher-ended. */
export const HELD_KINDS: Record<HeldKind, KindSpec> = {
  quiz: {
    sessions: 'quiz_sessions',
    assignments: 'quiz_assignments',
    over: ended,
    assignmentId: (s, id) => {
      const raw = s.assignmentId;
      if (typeof raw !== 'string' || raw === '') return id;
      return isDocId(raw) ? raw : null;
    },
    // commitQuizLifecycle's End, plus the reopened students' passes and a mark to turn in open work.
    end: (s, _a, at) => {
      const reopened = Array.isArray(s.reopenedFor)
        ? new Set(
            (s.reopenedFor as unknown[]).filter(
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
          FP('studentAccess', uid),
          del(),
          FP('studentAccessFrom', uid),
          del()
        );
      return {
        session: [
          ...pairs({
            status: 'ended',
            endedAt: at,
            autoProgressAt: null,
            revealedAnswers: del(),
            reopenedFor: del(),
            passHold: del(),
            [TURN_IN_OPEN_AT]: turnInOpenAtFor(at),
          }),
          ...passes,
        ],
        assignment: {
          status: 'inactive',
          updatedAt: at,
          reopenedFor: del(),
          passHold: del(),
        },
        indexStatus: 'inactive',
      };
    },
  },
  // useVideoActivityAssignments deactivateAssignment, with its PLC index mirror.
  videoActivity: {
    sessions: 'video_activity_sessions',
    assignments: 'video_activity_assignments',
    over: ended,
    assignmentId: ownId,
    end: (_s, _a, at) => ({
      session: pairs({ status: 'ended', endedAt: at, passHold: del() }),
      assignment: { status: 'inactive', updatedAt: at, passHold: del() },
      indexStatus: 'inactive',
    }),
  },
  // useMiniAppAssignments endAssignment; the session id differs from the row id.
  miniApp: {
    sessions: 'mini_app_sessions',
    assignments: 'miniapp_assignments',
    over: ended,
    assignmentId: (s) => (isDocId(s.assignmentId) ? s.assignmentId : null),
    findBySessionId: true,
    end: (_s, _a, at) => ({
      session: pairs({ status: 'ended', endedAt: at, passHold: del() }),
      assignment: { status: 'inactive', updatedAt: at, passHold: del() },
      indexStatus: null,
    }),
  },
  // guidedLearningLifecycle end: archive, stamp closeAt, keep a later close for Reopen, mark the row closed.
  guidedLearning: {
    sessions: 'guided_learning_sessions',
    assignments: 'guided_learning_assignments',
    over: (s, now) => typeof s.closeAt === 'number' && s.closeAt <= now,
    assignmentId: ownId,
    end: (s, a, at) => {
      const before = s.closeAt;
      const later = typeof before === 'number' && before > at;
      return {
        session: pairs({ closeAt: at, passHold: del() }),
        assignment: {
          status: 'archived',
          updatedAt: at,
          archivedAt: at,
          closeAt: at,
          passHold: del(),
          ...(typeof a?.closedAt === 'number' ? {} : { closedAt: at }),
          ...(later ? { closeAtBeforeEnd: before } : {}),
        },
        indexStatus: null,
      };
    },
  },
  // useFlashcardAssignments endAssignment.
  flashcards: {
    sessions: 'flashcard_sessions',
    assignments: 'flashcard_assignments',
    over: ended,
    assignmentId: ownId,
    end: (_s, _a, at) => ({
      session: pairs({
        status: 'ended',
        endedAt: at,
        updatedAt: at,
        passHold: del(),
      }),
      assignment: {
        status: 'ended',
        endedAt: at,
        updatedAt: at,
        passHold: del(),
      },
      indexStatus: null,
    }),
  },
  // writingSessions handleUpdateWritingSession end: the same fields on the session and its record.
  writing: {
    sessions: 'writing_assignment_sessions',
    assignments: 'writing_assignment_records',
    over: ended,
    assignmentId: ownId,
    end: (_s, _a, at) => ({
      session: pairs({
        status: 'ended',
        endedAt: at,
        updatedAt: at,
        passHold: del(),
      }),
      assignment: {
        status: 'ended',
        endedAt: at,
        updatedAt: at,
        passHold: del(),
      },
      indexStatus: null,
    }),
  },
};

export const HELD_KIND_ORDER = Object.keys(HELD_KINDS) as HeldKind[];

/** Decides one held run: forget the hold, keep waiting on passes, or end it. */
export function heldRunStep(
  session: Data,
  now: number,
  over: (s: Data, now: number) => boolean = ended
): HeldRunStep {
  if (over(session, now)) return { kind: 'clear' };
  // A class the teacher opened again runs on Manual timing, so only the teacher ends it.
  if (!allClassesClosed(session.periodAccess, now)) return { kind: 'clear' };
  const hold = pendingPasses(session, now);
  return hold ? { kind: 'wait', hold } : { kind: 'end' };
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
/** Docs read per kind per run at most, so failing sessions are paged past without an unbounded scan. */
const MAX_SCAN_PER_RUN = 1000;
/** Sessions handled per teacher per run, across every kind, so one teacher can't fill the run. */
export const MAX_PER_TEACHER = 20;
/** No new session starts after this, leaving the shared job time for the idle sweep. */
export const TIME_BUDGET_MS = 120_000;

type Step = HeldRunStep['kind'] | null;

/** The teacher's assignment doc for this session, looked up by `sessionId` when the session names none. */
async function assignmentRefFor(
  db: admin.firestore.Firestore,
  tx: Tx,
  spec: KindSpec,
  teacherUid: string | null,
  session: Data,
  sessionId: string
): Promise<Ref | null> {
  if (!teacherUid) return null;
  const rows = db
    .collection('users')
    .doc(teacherUid)
    .collection(spec.assignments);
  const id = spec.assignmentId(session, sessionId);
  if (id) return rows.doc(id);
  if (!spec.findBySessionId) return null;
  const found = await tx.get(rows.where('sessionId', '==', sessionId).limit(1));
  return found.docs[0]?.ref ?? null;
}

async function processHeld(
  db: admin.firestore.Firestore,
  spec: KindSpec,
  ref: Ref
): Promise<Step> {
  return db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    const data = fresh.data();
    if (!data || data.passHold == null) return null;
    const teacherUid = isDocId(data.teacherUid) ? data.teacherUid : null;
    const assignmentRef = await assignmentRefFor(
      db,
      tx,
      spec,
      teacherUid,
      data,
      ref.id
    );
    const assignment = assignmentRef
      ? (await tx.get(assignmentRef)).data()
      : undefined;
    const plcId = (assignment?.plc as { id?: unknown } | undefined)?.id;
    const plcRef = isDocId(plcId) ? db.collection('plcs').doc(plcId) : null;
    const indexRef =
      plcRef && assignmentRef
        ? plcRef.collection('assignment_index').doc(assignmentRef.id)
        : null;
    const index = indexRef ? (await tx.get(indexRef)).data() : undefined;
    const plc = index && plcRef ? (await tx.get(plcRef)).data() : undefined;
    // Only the teacher's own row in a PLC they still belong to, as the rules require.
    const indexMine =
      !!index &&
      index.ownerUid === teacherUid &&
      Array.isArray(plc?.memberUids) &&
      plc.memberUids.includes(teacherUid);
    const s = heldRunStep(data, Date.now(), spec.over);
    if (s.kind === 'clear') {
      tx.update(ref, { passHold: del() });
      if (assignment && assignmentRef)
        tx.update(assignmentRef, { passHold: del() });
    } else if (s.kind === 'wait') {
      tx.update(ref, { passHold: s.hold });
      if (assignment && assignmentRef)
        tx.update(assignmentRef, { passHold: s.hold });
    } else {
      const w = spec.end(data, assignment, Date.now());
      const [first, firstValue, ...rest] = w.session;
      tx.update(ref, first as admin.firestore.FieldPath, firstValue, ...rest);
      if (assignment && assignmentRef && w.assignment)
        tx.update(assignmentRef, w.assignment);
      // The PLC index mirror the client's End writes, so the row moves to Completed.
      if (indexRef && indexMine && w.indexStatus)
        tx.update(indexRef, { status: w.indexStatus });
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
    logger.warn('[endHeldRuns] dropping hold after repeated failures', {
      path: snap.ref.path,
      failures: prior + 1,
    });
  await (
    drop
      ? snap.ref.update({ passHold: del() }, pre)
      : snap.ref.update({ 'passHold.sweepFailures': prior + 1 }, pre)
  ).catch((err: unknown) =>
    logger.warn('[endHeldRuns] could not record failure', {
      path: snap.ref.path,
      err: safeErr(err),
    })
  );
}

export interface HeldRunTotals {
  ended: number;
  waiting: number;
  cleared: number;
  failed: number;
}

/** Ends runs of every kind whose classes all closed while students held passes, once the last pass runs out. */
export async function runEndHeldRuns(
  db: admin.firestore.Firestore,
  now = Date.now(),
  budgetMs = TIME_BUDGET_MS,
  kinds: readonly HeldKind[] = HELD_KIND_ORDER
): Promise<HeldRunTotals> {
  const out: HeldRunTotals = { ended: 0, waiting: 0, cleared: 0, failed: 0 };
  const started = Date.now();
  const perTeacher = new Map<string, number>();
  // Starts at a different kind each hour, so a backlog in one can't starve the rest.
  const shift = Math.floor(now / 3_600_000) % Math.max(1, kinds.length);
  for (const kind of [...kinds.slice(shift), ...kinds.slice(0, shift)]) {
    const spec = HELD_KINDS[kind];
    const done = { n: 0 };
    let last: admin.firestore.QueryDocumentSnapshot | undefined;
    let outOfTime = false;
    // Pages past sessions that fail, so they can't fill the window ahead of others.
    for (
      let scanned = 0;
      done.n < MAX_PER_RUN && scanned < MAX_SCAN_PER_RUN && !outOfTime;
    ) {
      let q = db
        .collection(spec.sessions)
        .where('passHold.until', '<=', now)
        .orderBy('passHold.until')
        .limit(MAX_PER_RUN);
      if (last) q = q.startAfter(last);
      const snap = await q.get();
      scanned += snap.size;
      for (const docSnap of snap.docs) {
        if (done.n >= MAX_PER_RUN) break;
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
          const step = await processHeld(db, spec, docSnap.ref);
          if (step === 'end') out.ended++;
          else if (step === 'wait') out.waiting++;
          else if (step === 'clear') out.cleared++;
          if (step) done.n++;
        } catch (err) {
          out.failed++;
          logger.error('[endHeldRuns] failed', {
            path: docSnap.ref.path,
            err: safeErr(err),
          });
          await noteFailure(docSnap);
        }
      }
      if (snap.size < MAX_PER_RUN) break;
      last = snap.docs[snap.docs.length - 1];
    }
    if (outOfTime) break;
  }
  if (out.ended + out.waiting + out.cleared + out.failed > 0)
    logger.info('[endHeldRuns] done', out);
  return out;
}
