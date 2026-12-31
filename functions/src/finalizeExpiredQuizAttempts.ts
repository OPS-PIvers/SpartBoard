import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { runEndHeldRuns } from './endHeldRuns';
import { runReleaseHeldAnswers } from './quizHeldAnswers';
import { runExpireActivityWallShares } from './expireActivityWallShares';
import { runFinalizeIdleQuizAttempts } from './finalizeIdleQuizAttempts';
import { isPeriodFrozen, withQuizSessionContent } from './quizSessionContent';
import { handedBack } from './shared/studentAccess';
import { buildQuizFinalizeUpdate, sessionQuestionIds } from './quizFinalize';
import { toMillis } from './gradebook/gradeRowMath';
import {
  TIME_LIMIT_GRACE_MS,
  overTimeDeadline,
  withServerTurnIn,
} from './quizTurnIn';
import { safeErr } from './safeLog';
import { keepCallablesWarm } from './warmCallables';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

const MIN_LIMIT_MS = 60_000;
const MAX_READ_PER_RUN = 5000;
const MAX_SCAN_PER_RUN = 10_000;
const LOOKBACK_MS = 2 * 240 * 60_000 + 24 * 60 * 60_000;
const MAX_FINALIZE_PER_RUN = 400;
const PAGE = 500;

export interface FinalizeExpiredResult {
  candidates: number;
  finalized: number;
  failed: number;
}

function openPause(session: Doc): boolean {
  const spans = Array.isArray(session.pauseSpans) ? session.pauseSpans : [];
  const lastTo = spans.length
    ? Number((spans[spans.length - 1] as Doc)?.to)
    : 0;
  return typeof session.pausedAt === 'number' && session.pausedAt > lastTo;
}

function waitsForStudent(session: Doc, r: Doc, now: number): boolean {
  const uid = typeof r.studentUid === 'string' ? r.studentUid : null;
  const closeAt = toMillis(session.closeAt);
  return handedBack(session, r, uid, now, closeAt);
}

const STATE_COLLECTION = 'function_state';
const STATE_DOC = 'finalizeExpiredQuizAttempts';

interface ScanResult {
  docs: admin.firestore.QueryDocumentSnapshot[];
  next: ScanCursor | null;
  hadCursor: boolean;
}

interface ScanCursor {
  atMs: number;
  path: string;
}

async function readCursor(
  db: Firestore,
  floorMs: number,
  cutoffMs: number
): Promise<ScanCursor | null> {
  try {
    const snap = await db.collection(STATE_COLLECTION).doc(STATE_DOC).get();
    const d = snap.exists ? snap.data() : undefined;
    if (!d || typeof d.atMs !== 'number' || typeof d.path !== 'string')
      return null;
    return d.atMs > floorMs && d.atMs < cutoffMs
      ? { atMs: d.atMs, path: d.path }
      : null;
  } catch (err) {
    logger.warn('[finalizeExpiredQuizAttempts] cursor read failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

async function writeCursor(
  db: Firestore,
  next: ScanCursor | null,
  hadCursor: boolean
): Promise<void> {
  if (!next && !hadCursor) return;
  const ref = db.collection(STATE_COLLECTION).doc(STATE_DOC);
  try {
    if (next) await ref.set(next);
    else await ref.delete();
  } catch (err) {
    logger.warn('[finalizeExpiredQuizAttempts] cursor write failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export function scanQuery(
  db: Firestore,
  floorMs: number,
  cutoffMs: number,
  after?: ScanCursor
): admin.firestore.Query {
  const q = db
    .collectionGroup('responses')
    .where('status', 'in', ['joined', 'in-progress'])
    .where(
      'attemptStartedAt',
      '<',
      admin.firestore.Timestamp.fromMillis(cutoffMs)
    )
    .where(
      'attemptStartedAt',
      '>',
      admin.firestore.Timestamp.fromMillis(floorMs)
    )
    .orderBy('attemptStartedAt', 'asc')
    .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
    .limit(PAGE);
  return after
    ? q.startAfter(
        admin.firestore.Timestamp.fromMillis(after.atMs),
        db.doc(after.path)
      )
    : q;
}

async function candidates(db: Firestore, now: number): Promise<ScanResult> {
  const cutoffMs = now - MIN_LIMIT_MS - TIME_LIMIT_GRACE_MS;
  const floorMs = now - LOOKBACK_MS;
  const out: admin.firestore.QueryDocumentSnapshot[] = [];
  let cursor = await readCursor(db, floorMs, cutoffMs);
  const hadCursor = cursor !== null;
  let last: admin.firestore.QueryDocumentSnapshot | undefined;
  let reachedEnd = false;
  for (
    let scanned = 0;
    out.length < MAX_READ_PER_RUN && scanned < MAX_SCAN_PER_RUN;
  ) {
    let page: Awaited<ReturnType<admin.firestore.Query['get']>>;
    try {
      const q = scanQuery(
        db,
        floorMs,
        cutoffMs,
        last ? undefined : (cursor ?? undefined)
      );
      page = await (last ? q.startAfter(last) : q).get();
    } catch (err) {
      if (!cursor || last) throw err;
      logger.warn('[finalizeExpiredQuizAttempts] cursor unusable', {
        error: err instanceof Error ? err.message : String(err),
      });
      cursor = null;
      continue;
    }
    scanned += page.size;
    out.push(
      ...page.docs.filter((d) => d.ref.path.startsWith('quiz_sessions/'))
    );
    if (page.size < PAGE) {
      reachedEnd = true;
      break;
    }
    last = page.docs[page.docs.length - 1];
  }
  const next = reachedEnd || !last ? null : cursorOf(last);
  return { docs: out, next, hadCursor };
}

function cursorOf(
  snap: admin.firestore.QueryDocumentSnapshot
): ScanCursor | null {
  const ms = (
    snap.data().attemptStartedAt as admin.firestore.Timestamp | undefined
  )?.toMillis?.();
  return typeof ms === 'number' ? { atMs: ms, path: snap.ref.path } : null;
}

export async function runFinalizeExpiredQuizAttempts(
  db: Firestore,
  now: number = Date.now()
): Promise<FinalizeExpiredResult> {
  const scan = await candidates(db, now);
  const docs = scan.docs;
  let next = scan.next;
  const sessions = new Map<string, Doc | null>();
  let finalized = 0;
  let failed = 0;
  for (const [i, snap] of docs.entries()) {
    if (finalized + failed >= MAX_FINALIZE_PER_RUN) {
      next = i > 0 ? cursorOf(docs[i - 1]) : null;
      break;
    }
    const sessionRef = snap.ref.parent.parent;
    if (!sessionRef) continue;
    if (!sessions.has(sessionRef.id)) {
      const s = await sessionRef.get();
      sessions.set(
        sessionRef.id,
        s.exists
          ? await withQuizSessionContent(sessionRef, s.data() ?? {})
          : null
      );
    }
    const session = sessions.get(sessionRef.id);
    if (!session || session.status === 'paused' || openPause(session)) continue;
    if (session.status === 'waiting') continue;
    const response = snap.data();
    if (
      waitsForStudent(session, response, now) ||
      isPeriodFrozen(session, response, now)
    )
      continue;
    const deadline = await overTimeDeadline(db, session, response, now);
    if (deadline === null) continue;
    try {
      const done = await db.runTransaction(async (tx) => {
        const fresh = (await tx.get(snap.ref)).data();
        if (!fresh || waitsForStudent(session, fresh, now)) return false;
        const startedAt = (
          fresh.attemptStartedAt as admin.firestore.Timestamp | undefined
        )?.toMillis?.();
        const queried = (
          response.attemptStartedAt as admin.firestore.Timestamp | undefined
        )?.toMillis?.();
        if (startedAt !== queried) return false;
        const update = buildQuizFinalizeUpdate(
          fresh,
          {
            questionIds: sessionQuestionIds(session.publicQuestions),
            completenessModel:
              typeof session.completenessModel === 'number'
                ? session.completenessModel
                : 0,
          },
          now
        );
        if (!update) return false;
        const lastWriteMs = toMillis(fresh.lastWriteAt);
        const submittedAt = Math.min(deadline, lastWriteMs ?? deadline, now);
        tx.update(snap.ref, {
          ...withServerTurnIn(update, submittedAt),
          autoSubmitted: true,
          timeUp: true,
        });
        return true;
      });
      if (done) finalized++;
    } catch (err) {
      failed++;
      logger.warn('[finalizeExpiredQuizAttempts] tx failed', {
        path: snap.ref.path,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  await writeCursor(db, next, scan.hadCursor);
  logger.info('[finalizeExpiredQuizAttempts] run', {
    candidates: docs.length,
    finalized,
    failed,
  });
  return { candidates: docs.length, finalized, failed };
}

const TICK_MS = 5 * 60_000;
const TICKS_PER_HOUR = 12;
const HALF_PAST_TICK = 6;

export function isHourlyTick(scheduleTime: string): boolean {
  const tick = Math.round(Date.parse(scheduleTime) / TICK_MS);
  return tick % TICKS_PER_HOUR === HALF_PAST_TICK;
}

async function relockLapsedWallShares(db: Firestore): Promise<void> {
  const { lapsedShares, sessionsRelocked } =
    await runExpireActivityWallShares(db);
  logger.info(
    `[expireActivityWallShares] found ${lapsedShares} lapsed share(s); relocked ${sessionsRelocked} session(s)`
  );
}

export async function runQuizAttemptTick(
  db: Firestore,
  scheduleTime: string
): Promise<void> {
  const steps: [string, () => Promise<unknown>][] = [
    ['expired attempts', () => runFinalizeExpiredQuizAttempts(db)],
    ['held answers', () => runReleaseHeldAnswers(db)],
  ];
  if (isHourlyTick(scheduleTime))
    steps.push(
      ['held runs', () => runEndHeldRuns(db)],
      ['idle attempts', () => runFinalizeIdleQuizAttempts(db)],
      ['lapsed wall shares', () => relockLapsedWallShares(db)]
    );
  const failedSteps: string[] = [];
  for (const [name, run] of steps) {
    try {
      await run();
    } catch (err) {
      failedSteps.push(name);
      logger.error(`[finalizeExpiredQuizAttempts] ${name} failed`, {
        err: safeErr(err),
      });
    }
  }
  if (failedSteps.length > 0)
    throw new Error(
      `[finalizeExpiredQuizAttempts] failed steps: ${failedSteps.join(', ')}`
    );
}

export const finalizeExpiredQuizAttempts = onSchedule(
  {
    schedule: '*/5 * * * *',
    timeoutSeconds: 540,
    memory: '512MiB',
    region: 'us-central1',
  },
  async (event) => {
    const warmed = keepCallablesWarm();
    try {
      await runQuizAttemptTick(admin.firestore(), event.scheduleTime);
    } finally {
      await warmed;
    }
  }
);
