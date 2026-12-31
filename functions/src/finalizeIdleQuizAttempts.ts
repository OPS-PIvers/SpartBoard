import { logger } from 'firebase-functions';
import * as admin from './firebaseAdmin';
import {
  isPeriodFrozen,
  setTimeStart,
  PERIOD_WINDOW_GRACE_MS,
  withQuizSessionContent,
} from './quizSessionContent';
import { settleBeforeTurnIn } from './quizOwnTimesSettle';
import { withQuizStudentTimes } from './quizStudentTimes';
import { buildQuizFinalizeUpdate, sessionQuestionIds } from './quizFinalize';
import { withServerTurnIn } from './quizTurnIn';
import { safeErr } from './safeLog';
import { staysOpenAtClose } from './staysOpenAtClose';
import { handedBack, passRunning } from './shared/studentAccess';

export { resolveUnrespondedQuestionIds } from './quizFinalize';

const IDLE_THRESHOLD_MINUTES = 90;
const IDLE_THRESHOLD_MS = IDLE_THRESHOLD_MINUTES * 60 * 1000;

const MAX_FINALIZE_PER_RUN = 400;

export const MAX_READ_PER_RUN = 20000;

export const RESPONSE_PAGE_SIZE = 500;

const WAITING_ABANDONED_AGE_MS = 24 * 60 * 60 * 1000;

export const ENDED_SWEEP_SINCE_MS = Date.UTC(2026, 10, 7);

export const CLOSE_SWEEP_SINCE_MS = Date.UTC(2026, 10, 15);

interface QuizResponseDoc {
  supportRun?: unknown;
  status?: string;
  lastWriteAt?: admin.firestore.Timestamp;
  completedAttempts?: number;
  answers?: unknown;
  servedQuestionIds?: unknown;
  partHeld?: unknown;
  unlocked?: unknown;
  unlockKind?: unknown;
}

function hasOwnTimesMark(gate: Record<string, unknown>, uid: string): boolean {
  const marks = gate.studentOwnTimes as Record<string, unknown> | undefined;
  return !!uid && marks?.[uid] != null;
}

function letInBeforeOwnTimes(
  gate: Record<string, unknown>,
  uid: string,
  now: number
): boolean {
  const from = gate.studentAccessFrom as Record<string, unknown> | undefined;
  return (
    hasOwnTimesMark(gate, uid) &&
    from?.[uid] == null &&
    passRunning(gate, uid, now)
  );
}

function waitsForStudent(
  d: QuizResponseDoc,
  gate: Record<string, unknown>,
  now: number
): boolean {
  return d.partHeld === true || handedBackHere(d, gate, now);
}

function handedBackHere(
  d: QuizResponseDoc,
  gate: Record<string, unknown>,
  now: number
): boolean {
  const closeAt = typeof gate.closeAt === 'number' ? gate.closeAt : null;
  return handedBack(
    gate,
    d as Record<string, unknown>,
    uidOf(d) || null,
    now,
    closeAt
  );
}

interface QuizSessionDoc {
  status?: string;
  createdAt?: admin.firestore.Timestamp | number;
  publicQuestions?: { id?: unknown }[];
  completenessModel?: number;
  endedAt?: admin.firestore.Timestamp | number | null;
  closeAt?: admin.firestore.Timestamp | number | null;
  dueAt?: number | null;
  dueLocks?: boolean;
  manualDue?: boolean;
  periodAccess?: unknown;
  studentAccess?: unknown;
  studentAccessFrom?: unknown;
  studentOwnTimes?: unknown;
  reopenedFor?: unknown;
}

type Firestore = admin.firestore.Firestore;

function toMillis(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (v && typeof (v as { toMillis?: unknown }).toMillis === 'function')
    return (v as admin.firestore.Timestamp).toMillis();
  return null;
}
type QueryDocSnap = admin.firestore.QueryDocumentSnapshot;

function sessionRunOver(data: QuizSessionDoc, now: number): boolean {
  const endedAtMs = toMillis(data.endedAt);
  return (
    data.status === 'ended' &&
    endedAtMs !== null &&
    endedAtMs >= ENDED_SWEEP_SINCE_MS &&
    now >= endedAtMs + PERIOD_WINDOW_GRACE_MS
  );
}

function manualDueWithoutPeriods(data: QuizSessionDoc): boolean {
  const dueAtMs = toMillis(data.dueAt);
  return (
    data.manualDue === true &&
    data.periodAccess == null &&
    dueAtMs !== null &&
    toMillis(data.closeAt) === dueAtMs
  );
}

function sessionPastClose(data: QuizSessionDoc, now: number): boolean {
  if (data.dueLocks !== true && !manualDueWithoutPeriods(data)) return false;
  const closeAtMs = toMillis(data.closeAt) ?? toMillis(data.dueAt);
  return (
    closeAtMs !== null &&
    closeAtMs >= CLOSE_SWEEP_SINCE_MS &&
    now >= closeAtMs + PERIOD_WINDOW_GRACE_MS
  );
}

interface OverFlags {
  runOver: boolean;
  pastClose: boolean;
  dueLocks: boolean;
  periodGate: Record<string, unknown>;
}

function overFlags(data: QuizSessionDoc, now: number): OverFlags {
  return {
    runOver: sessionRunOver(data, now),
    pastClose: sessionPastClose(data, now),
    dueLocks: data.dueLocks === true,
    periodGate: {
      periodAccess: data.periodAccess,
      studentAccess: data.studentAccess,
      studentAccessFrom: data.studentAccessFrom,
      studentOwnTimes: data.studentOwnTimes,
      reopenedFor: data.reopenedFor,
      closeAt: toMillis(data.closeAt),
    },
  };
}

function attemptOver(
  session: OverFlags,
  d: QuizResponseDoc,
  now: number
): boolean {
  if (session.runOver) return true;
  if (
    setTimeStart(session.periodGate, uidOf(d), now, IDLE_THRESHOLD_MS) != null
  )
    return false;
  if (classClosedOver(session.periodGate, d, now)) return true;
  if (!session.pastClose || handedBackHere(d, session.periodGate, now))
    return false;
  if (!session.dueLocks) return !passRunning(session.periodGate, uidOf(d), now);
  return (
    isPeriodFrozen(session.periodGate, d as Record<string, unknown>, now) &&
    !pausedBeforeLateClose(session.periodGate, d, now)
  );
}

const uidOf = (d: unknown): string => {
  const uid = (d as Record<string, unknown>).studentUid;
  return typeof uid === 'string' ? uid : '';
};

function classClosedOver(
  gate: Record<string, unknown>,
  d: QuizResponseDoc,
  now: number
): boolean {
  const r = d as Record<string, unknown>;
  const rows = gate.periodAccess as
    Record<string, { state?: unknown; closedAt?: unknown }> | undefined;
  const row =
    rows && typeof r.classId === 'string' ? rows[r.classId] : undefined;
  if (row?.state !== 'closed' || typeof row.closedAt !== 'number') return false;
  if (staysOpenAtClose(gate, r, now, { blank: false, closeAt: row.closedAt }))
    return false;
  return now >= row.closedAt + PERIOD_WINDOW_GRACE_MS;
}

function pausedBeforeLateClose(
  gate: Record<string, unknown>,
  d: QuizResponseDoc,
  now: number
): boolean {
  const rows = gate.periodAccess as
    Record<string, { state?: unknown; closeAt?: unknown }> | undefined;
  const classId = (d as Record<string, unknown>).classId;
  const row = rows && typeof classId === 'string' ? rows[classId] : undefined;
  return (
    row?.state === 'paused' &&
    typeof row.closeAt === 'number' &&
    now < row.closeAt + PERIOD_WINDOW_GRACE_MS
  );
}

function parseQuizResponsePath(path: string): string | null {
  const segments = path.split('/');
  if (segments.length < 4) return null;
  if (segments[0] !== 'quiz_sessions') return null;
  if (segments[2] !== 'responses') return null;
  const sid = segments[1];
  if (!sid) return null;
  return sid;
}

async function fetchStaleResponsesPaginated(
  db: Firestore,
  cutoff: admin.firestore.Timestamp
): Promise<QueryDocSnap[]> {
  const results: QueryDocSnap[] = [];
  let lastDoc: QueryDocSnap | undefined;
  while (results.length < MAX_READ_PER_RUN) {
    const pageLimit = Math.min(
      RESPONSE_PAGE_SIZE,
      MAX_READ_PER_RUN - results.length
    );
    let query = db
      .collectionGroup('responses')
      .where('status', 'in', ['joined', 'in-progress'])
      .where('lastWriteAt', '<', cutoff)
      .orderBy('lastWriteAt', 'asc')
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(pageLimit);
    if (lastDoc) query = query.startAfter(lastDoc);
    const page = await query.get();
    if (page.empty) break;
    results.push(...page.docs);
    lastDoc = page.docs[page.docs.length - 1];
    if (page.size < pageLimit) break;
  }
  if (results.length >= MAX_READ_PER_RUN) {
    console.warn(
      `[finalizeIdleQuizAttempts] hit MAX_READ_PER_RUN ceiling (${MAX_READ_PER_RUN}) — raise it or shard the sweep`
    );
  }
  return results;
}

async function readSessionDocsWithRetry(
  db: Firestore,
  refs: admin.firestore.DocumentReference[]
): Promise<admin.firestore.DocumentSnapshot[]> {
  try {
    return await db.getAll(...refs);
  } catch (err) {
    logger.warn(
      '[finalizeIdleQuizAttempts] parent session batch read failed; retrying once',
      { err: String(err) }
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
    try {
      return await db.getAll(...refs);
    } catch (err2) {
      logger.error(
        '[finalizeIdleQuizAttempts] parent session batch read failed twice; aborting run so Cloud Scheduler retries on the next tick',
        { err: String(err2) }
      );
      throw err2;
    }
  }
}

export interface FinalizeIdleQuizAttemptsResult {
  staleFound: number;
  finalized: number;
  skippedRaced: number;
  skippedPaused: number;
  skippedWaiting: number;
  skippedOrphan: number;
  failed: number;
  writeBudgetExhausted: boolean;
}

export async function runFinalizeIdleQuizAttempts(
  db: Firestore,
  now: number = Date.now()
): Promise<FinalizeIdleQuizAttemptsResult> {
  const cutoff = admin.firestore.Timestamp.fromMillis(now - IDLE_THRESHOLD_MS);

  const staleDocs = await fetchStaleResponsesPaginated(db, cutoff);

  if (staleDocs.length === 0) {
    console.log('[finalizeIdleQuizAttempts] no stale responses');
    return {
      staleFound: 0,
      finalized: 0,
      skippedRaced: 0,
      skippedPaused: 0,
      skippedWaiting: 0,
      skippedOrphan: 0,
      failed: 0,
      writeBudgetExhausted: false,
    };
  }

  const parentSessionIds = new Set<string>();
  for (const docSnap of staleDocs) {
    const sid = parseQuizResponsePath(docSnap.ref.path);
    if (sid) parentSessionIds.add(sid);
  }
  const sessionRefs = Array.from(parentSessionIds).map((sid) =>
    db.doc(`quiz_sessions/${sid}`)
  );
  interface CachedSession {
    status: string | undefined;
    createdAtMs: number | null;
    questionIds: string[];
    completenessModel: number;
    periodGate: Record<string, unknown>;
    runOver: boolean;
    pastClose: boolean;
    dueLocks: boolean;
  }
  const sessionMetaBySid = new Map<string, CachedSession>();
  const loadMeta = async (
    sessionDoc: admin.firestore.DocumentSnapshot
  ): Promise<void> => {
    sessionMetaBySid.delete(sessionDoc.id);
    if (!sessionDoc.exists) return;
    const data = (await withQuizSessionContent(
      sessionDoc.ref,
      sessionDoc.data() ?? {}
    )) as QuizSessionDoc;
    const status = typeof data.status === 'string' ? data.status : undefined;
    let createdAtMs: number | null = null;
    if (
      data.createdAt &&
      typeof (data.createdAt as { toMillis?: () => number }).toMillis ===
        'function'
    ) {
      createdAtMs = (data.createdAt as admin.firestore.Timestamp).toMillis();
    } else if (typeof data.createdAt === 'number') {
      createdAtMs = data.createdAt;
    }
    sessionMetaBySid.set(sessionDoc.id, {
      status,
      createdAtMs,
      questionIds: sessionQuestionIds(data.publicQuestions),
      completenessModel:
        typeof data.completenessModel === 'number' ? data.completenessModel : 0,
      ...overFlags(data, now),
    });
  };
  const settledBySid = new Map<string, boolean>();
  const ownTimesSettled = async (sid: string): Promise<boolean> => {
    const known = settledBySid.get(sid);
    if (known !== undefined) return known;
    let settled = true;
    try {
      await settleBeforeTurnIn(db, sid, now);
      await loadMeta(await db.doc(`quiz_sessions/${sid}`).get());
    } catch (err) {
      settled = false;
      logger.warn('[finalizeIdleQuizAttempts] own times not settled', {
        sessionId: sid,
        err: safeErr(err),
      });
    }
    settledBySid.set(sid, settled);
    return settled;
  };
  if (sessionRefs.length > 0) {
    const sessionDocs = await readSessionDocsWithRetry(db, sessionRefs);
    for (const sessionDoc of sessionDocs) await loadMeta(sessionDoc);
  }

  const finalizedAt = now;
  const waitingAbandonedCutoffMs = finalizedAt - WAITING_ABANDONED_AGE_MS;
  let finalized = 0;
  let skippedRaced = 0;
  let skippedPaused = 0;
  let skippedWaiting = 0;
  let skippedOrphan = 0;
  let failed = 0;
  let writeBudgetExhausted = false;

  for (const docSnap of staleDocs) {
    if (finalized + failed >= MAX_FINALIZE_PER_RUN) {
      writeBudgetExhausted = true;
      break;
    }
    const sid = parseQuizResponsePath(docSnap.ref.path);
    if (!sid) continue;

    const snapData = docSnap.data() ?? {};
    const gateBefore = sessionMetaBySid.get(sid)?.periodGate;
    if (
      gateBefore &&
      hasOwnTimesMark(gateBefore, uidOf(snapData)) &&
      !(await ownTimesSettled(sid))
    ) {
      skippedPaused++;
      continue;
    }
    const meta = sessionMetaBySid.get(sid);
    if (!meta) {
      skippedOrphan++;
      continue;
    }
    const heldOrFrozen =
      waitsForStudent(snapData, meta.periodGate, finalizedAt) ||
      typeof (snapData.supportRun as { pausedAt?: unknown } | undefined)
        ?.pausedAt === 'number' ||
      isPeriodFrozen(meta.periodGate, snapData, finalizedAt) ||
      letInBeforeOwnTimes(meta.periodGate, uidOf(snapData), finalizedAt) ||
      setTimeStart(
        meta.periodGate,
        uidOf(snapData),
        finalizedAt,
        IDLE_THRESHOLD_MS
      ) != null;
    const sessionPaused = meta.status === 'paused';
    if (
      (sessionPaused || heldOrFrozen) &&
      !attemptOver(meta, snapData, finalizedAt)
    ) {
      skippedPaused++;
      continue;
    }
    if (meta.status === 'waiting') {
      const sessionAgeMs = meta.createdAtMs ?? finalizedAt;
      if (sessionAgeMs > waitingAbandonedCutoffMs) {
        skippedWaiting++;
        continue;
      }
      // Old waiting session → fall through and finalize normally.
    } else if (typeof meta.status !== 'string') {
      skippedOrphan++;
      continue;
    }

    try {
      const result = await db.runTransaction(async (tx) => {
        const freshSnap = await tx.get(docSnap.ref);
        if (!freshSnap.exists) return 'gone' as const;
        const fresh = (freshSnap.data() ?? {}) as QuizResponseDoc;
        if (fresh.status !== 'joined' && fresh.status !== 'in-progress') {
          return 'raced-status' as const;
        }
        const staffPaused =
          typeof (fresh.supportRun as { pausedAt?: unknown } | undefined)
            ?.pausedAt === 'number';
        if (
          (waitsForStudent(fresh, meta.periodGate, finalizedAt) ||
            staffPaused) &&
          !attemptOver(meta, fresh, finalizedAt)
        )
          return 'raced-status' as const;
        let pastDue = meta.pastClose;
        if (
          heldOrFrozen ||
          sessionPaused ||
          waitsForStudent(fresh, meta.periodGate, finalizedAt)
        ) {
          const parentRef = db.doc(`quiz_sessions/${sid}`);
          const parent = (await tx.get(parentRef)).data();
          const flags = parent
            ? overFlags(
                await withQuizStudentTimes(parentRef, parent, tx, uidOf(fresh)),
                finalizedAt
              )
            : null;
          if (!flags || !attemptOver(flags, fresh, finalizedAt))
            return 'raced-status' as const;
          pastDue = flags.pastClose;
        }
        if (
          fresh.lastWriteAt &&
          fresh.lastWriteAt.toMillis() >= cutoff.toMillis()
        ) {
          return 'raced-write' as const;
        }

        const update = buildQuizFinalizeUpdate(
          fresh,
          {
            questionIds: meta.questionIds,
            completenessModel: meta.completenessModel,
          },
          finalizedAt
        );
        if (!update) return 'raced-status' as const;
        const lastWriteMs = fresh.lastWriteAt?.toMillis();
        const submittedAt =
          pastDue && lastWriteMs != null
            ? Math.min(lastWriteMs, finalizedAt)
            : finalizedAt;
        tx.update(docSnap.ref, {
          ...withServerTurnIn(update, submittedAt),
          autoSubmitted: true,
        });
        return 'finalized' as const;
      });
      if (result === 'finalized') {
        finalized++;
      } else if (result === 'raced-status' || result === 'raced-write') {
        skippedRaced++;
      }
    } catch (err) {
      failed++;
      console.warn(
        '[finalizeIdleQuizAttempts] tx failed',
        docSnap.ref.path,
        safeErr(err)
      );
    }
  }

  console.log(
    `[finalizeIdleQuizAttempts] finalized ${finalized} stale responses (raced=${skippedRaced}, failed=${failed}, cutoff=${cutoff.toDate().toISOString()}) [paused=${skippedPaused}, waiting=${skippedWaiting}, orphan=${skippedOrphan}, writeBudgetExhausted=${writeBudgetExhausted}]`
  );

  const attempted = finalized + failed;
  const ATTEMPTS_FLOOR = 10;
  const isTotalFailure = failed >= 2 && finalized === 0;
  const isElevatedRate = attempted >= ATTEMPTS_FLOOR && failed * 10 > attempted;
  if (isTotalFailure || isElevatedRate) {
    const msg = `[finalizeIdleQuizAttempts] elevated failure rate: ${failed}/${attempted}`;
    logger.error(msg, {
      finalized,
      failed,
      skippedRaced,
      skippedPaused,
      skippedWaiting,
      skippedOrphan,
      writeBudgetExhausted,
    });
    throw new Error(msg);
  }

  return {
    staleFound: staleDocs.length,
    finalized,
    skippedRaced,
    skippedPaused,
    skippedWaiting,
    skippedOrphan,
    failed,
    writeBudgetExhausted,
  };
}
