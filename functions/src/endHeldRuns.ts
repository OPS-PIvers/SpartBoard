import { logger } from 'firebase-functions';
import * as admin from './firebaseAdmin';
import { safeErr } from './safeLog';
import { allClassesClosed, pendingPasses, type PassHold } from './heldPasses';
import { ownTimesChanges } from './quizOwnTimes';
import { writePassChanges } from './quizPassWrites';
import { setStudentTimeDocs, withQuizStudentTimes } from './quizStudentTimes';
import { workedAfterPass } from './shared/passWindows';
import {
  readsStudentTimeDocs,
  sessionPassHold,
  type StudentTimePatch,
} from './shared/studentTimeDocs';

const MAX_PER_RUN = 200;

export type HeldRunStep =
  { kind: 'clear' } | { kind: 'wait'; hold: PassHold } | { kind: 'end' };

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

interface EndWrites {
  session: unknown[];
  assignment: Data | null;
  indexStatus: string | null;
  times?: Record<string, StudentTimePatch>;
}

interface KindSpec {
  sessions: string;
  assignments: string;
  over: (session: Data, now: number) => boolean;
  assignmentId: (session: Data, sessionId: string) => string | null;
  findBySessionId?: true;
  end: (session: Data, assignment: Data | undefined, at: number) => EndWrites;
}

const del = () => admin.firestore.FieldValue.delete();
const FP = (...segs: string[]) => new admin.firestore.FieldPath(...segs);
const pairs = (patch: Data): unknown[] =>
  Object.entries(patch).flatMap(([k, v]) => [FP(k), v]);
const ended = (s: Data) => s.status === 'ended';
const ownId = (_s: Data, id: string) => id;

const MAX_UID_BYTES = 1500;

const endedAtOnce: KindSpec['end'] = (_s, _a, at) => ({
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
});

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
      const passes: unknown[] = [];
      const times: Record<string, StudentTimePatch> = {};
      for (const uid of reopened) {
        const worked = workedAfterPass(s, uid, at);
        passes.push(
          FP('studentAccess', uid),
          del(),
          FP('studentAccessFrom', uid),
          del(),
          ...(worked ? [FP('studentWorked', uid), worked] : [])
        );
        times[uid] = {
          studentAccess: del(),
          studentAccessFrom: del(),
          reopenedFor: del(),
          ...(worked ? { studentWorked: worked } : {}),
        };
      }
      return {
        times,
        session: [
          ...pairs({
            status: 'ended',
            endedAt: at,
            autoProgressAt: null,
            revealedAnswers: del(),
            ...(readsStudentTimeDocs(s) ? {} : { reopenedFor: del() }),
            passHold: del(),
          }),
          ...(readsStudentTimeDocs(s) ? [] : passes),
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
  flashcards: {
    sessions: 'flashcard_sessions',
    assignments: 'flashcard_assignments',
    over: ended,
    assignmentId: ownId,
    end: endedAtOnce,
  },
  writing: {
    sessions: 'writing_assignment_sessions',
    assignments: 'writing_assignment_records',
    over: ended,
    assignmentId: ownId,
    end: endedAtOnce,
  },
};

export const HELD_KIND_ORDER = Object.keys(HELD_KINDS) as HeldKind[];

export function heldRunStep(
  session: Data,
  now: number,
  over: (s: Data, now: number) => boolean = ended
): HeldRunStep {
  if (over(session, now)) return { kind: 'clear' };
  if (!allClassesClosed(session.periodAccess, now)) return { kind: 'clear' };
  const hold = pendingPasses(session, now);
  return hold ? { kind: 'wait', hold } : { kind: 'end' };
}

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

export const MAX_SWEEP_FAILURES = 3;
const MAX_SCAN_PER_RUN = 1000;
export const MAX_PER_TEACHER = 20;
export const TIME_BUDGET_MS = 120_000;

type Step = HeldRunStep['kind'] | null;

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
    const stored = (await tx.get(ref)).data();
    if (!stored || stored.passHold == null) return null;
    const data = await withQuizStudentTimes(ref, stored, tx);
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
    const indexMine =
      !!index &&
      index.ownerUid === teacherUid &&
      Array.isArray(plc?.memberUids) &&
      plc.memberUids.includes(teacherUid);
    const now = Date.now();
    const s = heldRunStep(data, now, spec.over);
    if (s.kind === 'end' && spec === HELD_KINDS.quiz && assignmentRef) {
      const own = ownTimesChanges(data, assignment, now);
      if (own && [...own.passes.values()].some((p) => p && p.until > now)) {
        await writePassChanges(tx, ref, assignmentRef, data, own);
        return 'wait';
      }
    }
    if (s.kind === 'clear') {
      tx.update(ref, { passHold: del() });
      if (assignment && assignmentRef)
        tx.update(assignmentRef, { passHold: del() });
    } else if (s.kind === 'wait') {
      tx.update(ref, { passHold: sessionPassHold(data, s.hold) });
      if (assignment && assignmentRef)
        tx.update(assignmentRef, { passHold: s.hold });
    } else {
      const w = spec.end(data, assignment, Date.now());
      const [first, firstValue, ...rest] = w.session;
      tx.update(ref, first as admin.firestore.FieldPath, firstValue, ...rest);
      if (w.times) setStudentTimeDocs(tx, ref, w.times);
      if (assignment && assignmentRef && w.assignment)
        tx.update(assignmentRef, w.assignment);
      if (indexRef && indexMine && w.indexStatus)
        tx.update(indexRef, { status: w.indexStatus });
    }
    return s.kind;
  });
}

export const settleHeldQuiz = (
  db: admin.firestore.Firestore,
  sessionRef: Ref
): Promise<Step> => processHeld(db, HELD_KINDS.quiz, sessionRef);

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

export async function runEndHeldRuns(
  db: admin.firestore.Firestore,
  now = Date.now(),
  budgetMs = TIME_BUDGET_MS,
  kinds: readonly HeldKind[] = HELD_KIND_ORDER
): Promise<HeldRunTotals> {
  const out: HeldRunTotals = { ended: 0, waiting: 0, cleared: 0, failed: 0 };
  const started = Date.now();
  const perTeacher = new Map<string, number>();
  const shift = Math.floor(now / 3_600_000) % Math.max(1, kinds.length);
  for (const kind of [...kinds.slice(shift), ...kinds.slice(0, shift)]) {
    const spec = HELD_KINDS[kind];
    const done = { n: 0 };
    let last: admin.firestore.QueryDocumentSnapshot | undefined;
    let outOfTime = false;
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
