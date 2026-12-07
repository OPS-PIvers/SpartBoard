// Turns in timed quiz attempts whose time limit has run out, so the limit holds even when the student's page doesn't.
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { isPeriodFrozen, withQuizSessionContent } from './quizSessionContent';
import { buildQuizFinalizeUpdate, sessionQuestionIds } from './quizFinalize';
import { toMillis } from './gradebook/gradeRowMath';
import {
  TIME_LIMIT_GRACE_MS,
  overTimeDeadline,
  withServerTurnIn,
} from './quizTurnIn';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

/** The shortest limit is a minute, so younger clocks can't have run out. */
const MIN_LIMIT_MS = 60_000;
const MAX_READ_PER_RUN = 5000;
/** Other kinds' responses share the group, so they get their own scan ceiling and can't use up the quiz budget. */
const MAX_SCAN_PER_RUN = 10_000;
/** Longest limit (240 min x 2) plus a day of pauses; older open attempts are left to the idle sweep so skips can't fill the read window. */
const LOOKBACK_MS = 2 * 240 * 60_000 + 24 * 60 * 60_000;
const MAX_FINALIZE_PER_RUN = 400;
const PAGE = 500;

export interface FinalizeExpiredResult {
  candidates: number;
  finalized: number;
  failed: number;
}

/** A pause the teacher hasn't resumed yet stops the clock. */
function openPause(session: Doc): boolean {
  const spans = Array.isArray(session.pauseSpans) ? session.pauseSpans : [];
  const lastTo = spans.length
    ? Number((spans[spans.length - 1] as Doc)?.to)
    : 0;
  return typeof session.pausedAt === 'number' && session.pausedAt > lastTo;
}

/** Only a teacher reopen waits: partHeld is student-writable, so it cannot exempt an expired attempt. */
function waitsForStudent(r: Doc): boolean {
  return r.unlocked === true && r.unlockKind === 'reopen';
}

const STATE_COLLECTION = 'function_state';
const STATE_DOC = 'finalizeExpiredQuizAttempts';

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
    // A cursor outside the scan window has wrapped, so the scan starts over.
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

async function candidates(
  db: Firestore,
  now: number
): Promise<admin.firestore.QueryDocumentSnapshot[]> {
  const cutoffMs = now - MIN_LIMIT_MS - TIME_LIMIT_GRACE_MS;
  const floorMs = now - LOOKBACK_MS;
  const cutoff = admin.firestore.Timestamp.fromMillis(cutoffMs);
  const out: admin.firestore.QueryDocumentSnapshot[] = [];
  const cursor = await readCursor(db, floorMs, cutoffMs);
  let last: admin.firestore.QueryDocumentSnapshot | undefined;
  let reachedEnd = false;
  // The quiz budget counts quiz docs only; the scan ceiling bounds everything read.
  for (
    let scanned = 0;
    out.length < MAX_READ_PER_RUN && scanned < MAX_SCAN_PER_RUN;
  ) {
    let q = db
      .collectionGroup('responses')
      .where('status', 'in', ['joined', 'in-progress'])
      .where('attemptStartedAt', '<', cutoff)
      .where(
        'attemptStartedAt',
        '>',
        admin.firestore.Timestamp.fromMillis(floorMs)
      )
      .orderBy('attemptStartedAt', 'asc')
      .limit(PAGE);
    if (last) q = q.startAfter(last);
    else if (cursor)
      q = q.startAfter(
        admin.firestore.Timestamp.fromMillis(cursor.atMs),
        db.doc(cursor.path)
      );
    const page = await q.get();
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
  // Out of budget before the end: resume after the last doc scanned next run.
  const lastMs = (
    last?.data().attemptStartedAt as admin.firestore.Timestamp | undefined
  )?.toMillis?.();
  const next: ScanCursor | null =
    !reachedEnd && last && typeof lastMs === 'number'
      ? { atMs: lastMs, path: last.ref.path }
      : null;
  await writeCursor(db, next, cursor !== null);
  return out;
}

export async function runFinalizeExpiredQuizAttempts(
  db: Firestore,
  now: number = Date.now()
): Promise<FinalizeExpiredResult> {
  const docs = await candidates(db, now);
  const sessions = new Map<string, Doc | null>();
  let finalized = 0;
  let failed = 0;
  for (const snap of docs) {
    if (finalized + failed >= MAX_FINALIZE_PER_RUN) break;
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
    if (waitsForStudent(response) || isPeriodFrozen(session, response, now))
      continue;
    const deadline = await overTimeDeadline(db, session, response, now);
    if (deadline === null) continue;
    try {
      const done = await db.runTransaction(async (tx) => {
        const fresh = (await tx.get(snap.ref)).data();
        if (!fresh || waitsForStudent(fresh)) return false;
        // A retake or reopen since the query restarted the clock.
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
        // Turned in when the time ran out (or at the last write before it), so an attempt that expired before the due isn't Late.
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
  logger.info('[finalizeExpiredQuizAttempts] run', {
    candidates: docs.length,
    finalized,
    failed,
  });
  return { candidates: docs.length, finalized, failed };
}

export const finalizeExpiredQuizAttempts = onSchedule(
  {
    schedule: 'every 5 minutes',
    timeoutSeconds: 300,
    memory: '512MiB',
    region: 'us-central1',
  },
  async () => {
    await runFinalizeExpiredQuizAttempts(admin.firestore());
  }
);
