// Keeps a read-only copy of every finished quiz attempt and a teacher-only score list (docs/plans/shipped/QUIZ_ATTEMPT_HISTORY.md).
import * as admin from './firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import './functionsInit';
import {
  GRADE_INDEX,
  isGradeIndexEnabled,
  loadSessionContext,
  markSessionDirty,
  stableStringify,
} from './gradebook/gradeIndex';
import {
  legacyRowId,
  mergeAttempts,
  rowId,
  toMillis,
  trustedTurnInMs,
} from './gradebook/gradeRowMath';
import type { IndexAttempt } from './gradebook/types';
import { PAPER_PRIVATE_SUBCOLLECTION } from './paperWrittenTypes';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

export const QUIZ_ATTEMPTS_SUBCOLLECTION = 'attempts';
export const QUIZ_ATTEMPT_SCORES_COLLECTION = 'attemptScores';
// An archive this close to the delete (either way, for clock skew) is the removal's own; older ones belong to an earlier occupant.
const ARCHIVE_MATCH_MS = 10 * 60_000;

/** Response fields an attempt copy keeps; everything else is live-session state. */
const COPIED_FIELDS = [
  'studentUid',
  'pin',
  'classPeriod',
  'classId',
  'joinedAt',
  'attemptStartedAt',
  'answers',
  'servedQuestionIds',
  'submittedAt',
  'turnIn',
  'autoSubmitted',
  'timeUp',
  'score',
  'grading',
  'tabSwitchWarnings',
  'tabExits',
  'artifactArchive',
  'preSyncVersion',
  'countedChoices',
  'paperBatchId',
  'paperWrittenBatchId',
] as const;

/** Changes to a finished attempt that its copy must follow (grading, publish, finalize). */
const WATCHED_WHILE_DONE = [
  'status',
  'completedAttempts',
  'answers',
  'grading',
  'score',
  'submittedAt',
  'servedQuestionIds',
  'tabExits',
  'countedChoices',
  'turnIn',
  'timeUp',
] as const;

export interface AttemptWrite {
  sessionId: string;
  responseKey: string;
  before: Doc | undefined;
  after: Doc | undefined;
  /** Event time in ms; orders out-of-order deliveries for the same attempt. */
  eventAt: number;
}

export type AttemptAction =
  | { kind: 'none' }
  | { kind: 'copy'; data: Doc; n: number }
  | { kind: 'retake'; data: Doc; n: number }
  | { kind: 'removed' };

const isCompleted = (d: Doc | undefined): boolean => d?.status === 'completed';

/** The attempt number a completed response holds; legacy docs count as attempt 1. */
export function attemptNumberOf(d: Doc): number {
  const n = d.completedAttempts;
  return typeof n === 'number' && Number.isFinite(n) && n >= 1
    ? Math.floor(n)
    : 1;
}

/** What one response write means for the attempt history. */
export function attemptActionFor(w: AttemptWrite): AttemptAction {
  const { before, after } = w;
  if (!after) return before ? { kind: 'removed' } : { kind: 'none' };
  if (isCompleted(after)) {
    const changed =
      !before ||
      WATCHED_WHILE_DONE.some(
        (f) => stableStringify(before[f]) !== stableStringify(after[f])
      );
    return changed
      ? { kind: 'copy', data: after, n: attemptNumberOf(after) }
      : { kind: 'none' };
  }
  // A teacher reopen keeps the answers and sets `unlocked`; only a real retake resets.
  if (before && isCompleted(before) && after.unlocked !== true) {
    return { kind: 'retake', data: before, n: attemptNumberOf(before) };
  }
  return { kind: 'none' };
}

/** The stored copy of one attempt. */
export function attemptCopy(data: Doc, n: number, eventAt: number): Doc {
  const copy: Doc = { n, eventAt };
  for (const f of COPIED_FIELDS) {
    if (data[f] !== undefined) copy[f] = data[f];
  }
  return copy;
}

const responseRef = (db: Firestore, sessionId: string, responseKey: string) =>
  db
    .collection('quiz_sessions')
    .doc(sessionId)
    .collection('responses')
    .doc(responseKey);

const scoresRef = (db: Firestore, sessionId: string, responseKey: string) =>
  db
    .collection('quiz_sessions')
    .doc(sessionId)
    .collection(QUIZ_ATTEMPT_SCORES_COLLECTION)
    .doc(responseKey);

export interface CopyStamp {
  n: number;
  closed: boolean;
  submittedAt: unknown;
}

/** Which copy an attempt belongs to; legacy docs whose count lags reuse a closed number, so they move past it. */
export function pickAttemptNumber(
  copies: CopyStamp[],
  n: number,
  submittedAt: unknown
): number {
  if (submittedAt != null) {
    const same = copies.find(
      (c) => stableStringify(c.submittedAt) === stableStringify(submittedAt)
    );
    if (same) return same.n;
  }
  const at = copies.find((c) => c.n === n);
  if (!at || !at.closed) return n;
  const top = copies.reduce((a, b) => (b.n > a.n ? b : a));
  return top.closed ? top.n + 1 : top.n;
}

export type SaveResult = 'written' | 'newer' | 'skipped';

/** Writes an attempt's copy and score entry unless a later event already did; a retake also closes the copy. */
async function saveAttempt(
  db: Firestore,
  w: AttemptWrite,
  data: Doc,
  n: number,
  close: boolean
): Promise<SaveResult> {
  const ctx = await loadSessionContext(db, 'quiz', w.sessionId);
  // Review games and resource sessions are not graded attempts.
  if (!ctx) return 'skipped';
  const studentUid = typeof data.studentUid === 'string' ? data.studentUid : '';
  const score = ctx.score(studentUid, data, w.responseKey);
  const liveRef = responseRef(db, w.sessionId, w.responseKey);
  const copies = (
    await liveRef.collection(QUIZ_ATTEMPTS_SUBCOLLECTION).get()
  ).docs.map((d): CopyStamp => {
    const c = d.data() ?? {};
    return {
      n: Number(c.n) || Number(d.id) || 0,
      closed: c.closed === true,
      submittedAt: trustedTurnInMs(c, 'submittedAt'),
    };
  });
  // Copies match on the server's turn-in time, so a reused client time can't fold a retake into an earlier copy.
  const target = pickAttemptNumber(
    copies,
    n,
    trustedTurnInMs(data, 'submittedAt')
  );
  const attemptRef = liveRef
    .collection(QUIZ_ATTEMPTS_SUBCOLLECTION)
    .doc(String(target));
  const listRef = scoresRef(db, w.sessionId, w.responseKey);
  return db.runTransaction(async (tx) => {
    const [live, existing, list] = await Promise.all([
      tx.get(liveRef),
      tx.get(attemptRef),
      tx.get(listRef),
    ]);
    // A late event for a response already removed must not leave an orphan copy.
    if (!live.exists) return 'skipped';
    // A late event for a blank attempt the live doc has since replaced (a restore) must not land on a copy.
    if (
      !close &&
      !attemptHasAnswers(data) &&
      toMillis(live.data()?.submittedAt) !== toMillis(data.submittedAt)
    )
      return 'newer';
    const prev: Doc | undefined = existing.data();
    // A closed copy is frozen; only a teacher grade on it changes it afterwards.
    if (prev?.closed === true) return 'newer';
    if (typeof prev?.eventAt === 'number' && prev.eventAt > w.eventAt)
      return 'newer';
    tx.set(attemptRef, {
      ...attemptCopy(data, target, w.eventAt),
      ...(close || prev?.closed === true ? { closed: true } : {}),
    });
    if (score) {
      const entries: unknown = list.data()?.attempts;
      const attempts = mergeAttempts(
        Array.isArray(entries) ? (entries as IndexAttempt[]) : [],
        { ...score, attemptNumber: target }
      );
      tx.set(listRef, {
        sessionId: w.sessionId,
        studentUid,
        attempts,
        updatedAt: w.eventAt,
      });
    }
    return 'written';
  });
}

/** A retake leaves the last attempt's teacher grades behind; they now live only on its copy. */
async function clearCarriedGrades(
  db: Firestore,
  w: AttemptWrite,
  before: Doc
): Promise<void> {
  const ref = responseRef(db, w.sessionId, w.responseKey);
  await db.runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data();
    if (!fresh || isCompleted(fresh) || fresh.unlocked === true) return;
    if (fresh.completedAttempts !== before.completedAttempts) return;
    if (fresh.grading === undefined) return;
    if (stableStringify(fresh.grading) !== stableStringify(before.grading))
      return;
    tx.update(ref, { grading: admin.firestore.FieldValue.delete() });
  });
}

/** A retake starts its paper answers fresh, so attempt 1's teacher edits and held rescans must not block attempt 2's scan. */
async function clearCarriedPaperEdits(
  db: Firestore,
  w: AttemptWrite,
  before: Doc
): Promise<void> {
  const ref = responseRef(db, w.sessionId, w.responseKey);
  await db.runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data();
    if (!fresh || isCompleted(fresh) || fresh.unlocked === true) return;
    if (fresh.completedAttempts !== before.completedAttempts) return;
    const privates = await tx.get(ref.collection(PAPER_PRIVATE_SUBCOLLECTION));
    const del = admin.firestore.FieldValue.delete();
    for (const d of privates.docs) {
      const p = d.data();
      if (!p) continue;
      if (p.editedAt === undefined && p.newerScan === undefined) continue;
      // An edit after this event belongs to the new attempt.
      if (typeof p.updatedAt === 'number' && p.updatedAt > w.eventAt) continue;
      tx.update(d.ref, { editedAt: del, editedBy: del, newerScan: del });
    }
  });
}

/** A removed student's attempts follow their `archived_responses` copy; otherwise they go. */
async function moveRemovedAttempts(
  db: Firestore,
  w: AttemptWrite
): Promise<void> {
  const session = db.collection('quiz_sessions').doc(w.sessionId);
  // A doc re-created at the key since is a new occupancy: only copies saved before this removal move.
  const rejoined = (await responseRef(db, w.sessionId, w.responseKey).get())
    .exists;
  const all = await responseRef(db, w.sessionId, w.responseKey)
    .collection(QUIZ_ATTEMPTS_SUBCOLLECTION)
    .get();
  const attempts = {
    docs: rejoined
      ? all.docs.filter((d) => {
          const at: unknown = d.data()?.eventAt;
          return typeof at !== 'number' || at <= w.eventAt;
        })
      : all.docs,
  };
  const movedNs = new Set(
    attempts.docs.map((d) => Number(d.data()?.n) || Number(d.id))
  );
  const list = await scoresRef(db, w.sessionId, w.responseKey).get();
  if (attempts.docs.length === 0 && !list.exists) return;
  // Sorted here rather than with orderBy, which would need a composite index.
  const archive = (
    await session
      .collection('archived_responses')
      .where('originalResponseKey', '==', w.responseKey)
      .get()
  ).docs
    .map((d) => ({ d, at: Number(d.data()?.archivedAt) || 0 }))
    .filter((a) => Math.abs(a.at - w.eventAt) <= ARCHIVE_MATCH_MS)
    .sort((a, b) => b.at - a.at)[0]?.d;
  // A retry after the copies were deleted finds the removed occupant's attempts on the archive.
  const retry = attempts.docs.length === 0;
  if (retry) {
    if (!rejoined || !archive) return;
    const saved = await archive.ref
      .collection(QUIZ_ATTEMPTS_SUBCOLLECTION)
      .get();
    for (const d of saved.docs)
      movedNs.add(Number(d.data()?.n) || Number(d.id));
  }
  for (const d of attempts.docs) {
    if (archive) {
      await archive.ref
        .collection(QUIZ_ATTEMPTS_SUBCOLLECTION)
        .doc(d.id)
        .set(d.data() ?? {});
    }
    await d.ref.delete();
  }
  if (list.exists) {
    const raw: unknown = list.data()?.attempts;
    const scores = Array.isArray(raw) ? (raw as IndexAttempt[]) : [];
    // On a rejoined key only the moved attempts' entries go; the new occupant's stay.
    const isMoved = (s: IndexAttempt) =>
      movedNs.has(s.n) && (typeof s.at !== 'number' || s.at <= w.eventAt);
    const moved = rejoined ? scores.filter(isMoved) : scores;
    if (archive && (!retry || moved.length > 0)) {
      await archive.ref.set({ attemptScores: moved }, { merge: true });
    }
    if (!rejoined) await list.ref.delete();
    else if (moved.length > 0)
      await list.ref.update({
        attempts: scores.filter((s) => !isMoved(s)),
      });
  }
}

export interface AttemptGradeWrite {
  sessionId: string;
  responseKey: string;
  n: number;
  before: Doc | undefined;
  after: Doc | undefined;
}

/** A teacher grade on an earlier attempt's copy rescores that attempt's entry. */
export async function applyAttemptGradeWrite(
  db: Firestore,
  w: AttemptGradeWrite
): Promise<void> {
  const { before, after } = w;
  if (!before || !after || after.closed !== true) return;
  if (stableStringify(before.grading) === stableStringify(after.grading))
    return;
  try {
    const ctx = await loadSessionContext(db, 'quiz', w.sessionId);
    if (!ctx) return;
    const copyRef = responseRef(db, w.sessionId, w.responseKey)
      .collection(QUIZ_ATTEMPTS_SUBCOLLECTION)
      .doc(String(w.n));
    const listRef = scoresRef(db, w.sessionId, w.responseKey);
    // The index kill switch also covers this row write; the score list doesn't depend on it.
    const indexOn = await isGradeIndexEnabled(db);
    const rowRescored = await db.runTransaction(async (tx) => {
      const [copySnap, list] = await Promise.all([
        tx.get(copyRef),
        tx.get(listRef),
      ]);
      // Score the copy as it is now, so out-of-order events settle on the latest grade.
      const fresh: Doc | undefined = copySnap.data();
      // No list means the response was removed or never scored.
      if (!fresh || !list.exists) return false;
      const studentUid =
        typeof fresh.studentUid === 'string' ? fresh.studentUid : '';
      // The Gradebook row keeps its own attempt list, so it takes the same rescore.
      const indexRef =
        indexOn && studentUid
          ? db
              .collection(GRADE_INDEX)
              .doc(rowId('quiz', w.sessionId, studentUid))
          : null;
      const newSnap = indexRef ? await tx.get(indexRef) : null;
      // A row still at its pre-kind id takes the rescore until the recompute migrates it.
      const legacyRef =
        indexRef && !newSnap?.exists
          ? db.collection(GRADE_INDEX).doc(legacyRowId(w.sessionId, studentUid))
          : null;
      const legacySnap = legacyRef ? await tx.get(legacyRef) : null;
      const indexSnap = newSnap?.exists ? newSnap : legacySnap;
      const targetRef = newSnap?.exists ? indexRef : legacyRef;
      // A stored (published) score would mask the new grade.
      const score = ctx.score(
        studentUid,
        {
          ...fresh,
          score: null,
          status: 'completed',
          // Score the copy as its own attempt so the teacher's pick for it still applies.
          completedAttempts: w.n,
        },
        w.responseKey
      );
      if (!score) return false;
      const rescored = { ...score, attemptNumber: w.n };
      const now = Date.now();
      const entries: unknown = list.data()?.attempts;
      tx.set(listRef, {
        ...list.data(),
        attempts: mergeAttempts(
          Array.isArray(entries) ? (entries as IndexAttempt[]) : [],
          rescored
        ),
        updatedAt: now,
      });
      if (targetRef && indexSnap?.exists) {
        // Another kind's row at this id never takes quiz scores; the requeued recompute rewrites it.
        if ((indexSnap.data()?.kind ?? 'quiz') !== 'quiz') return true;
        const rowAttempts: unknown = indexSnap.data()?.attempts;
        tx.update(targetRef, {
          attempts: mergeAttempts(
            Array.isArray(rowAttempts) ? (rowAttempts as IndexAttempt[]) : [],
            rescored
          ),
          updatedAt: now,
        });
        return true;
      }
      return indexRef !== null;
    });
    // Requeue the session so a recompute this update would skip still runs and the cell catches up.
    if (rowRescored) await markSessionDirty(db, 'quiz', w.sessionId);
  } catch (err) {
    logger.error('quizAttemptHistory: grade rescore failed', {
      sessionId: w.sessionId,
      responseKey: w.responseKey,
      n: w.n,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

/** True when an attempt holds anything the student answered; blank text or an abandoned question doesn't count. */
export function attemptHasAnswers(d: Doc | undefined): boolean {
  const answers: unknown = d?.answers;
  if (!Array.isArray(answers)) return false;
  return answers.some((a: unknown) => {
    if (!a || typeof a !== 'object') return false;
    const entry = a as Doc;
    if (entry.unresponded) return false;
    // A paper box waiting on its scan is still an answer.
    if (entry.paperTranscript !== undefined) return true;
    if (Array.isArray(entry.artifacts) && entry.artifacts.length > 0)
      return true;
    return typeof entry.answer === 'string' && entry.answer.trim() !== '';
  });
}

/** A retake that was submitted with nothing answered; it must not replace the attempt before it. */
export function isEmptyRetakeSubmit(w: AttemptWrite): boolean {
  const { before, after } = w;
  return (
    !!before &&
    !!after &&
    // Only the Submit itself; a later teacher write on a blank attempt leaves it be.
    !isCompleted(before) &&
    isCompleted(after) &&
    !attemptHasAnswers(after) &&
    !attemptHasAnswers(before)
  );
}

// Identity, archive and tab-exit history stay on the live doc; the rest of the attempt comes back from its copy.
const KEPT_ON_RESTORE = new Set<string>([
  'studentUid',
  'pin',
  'classPeriod',
  'classId',
  'joinedAt',
  'artifactArchive',
  'tabSwitchWarnings',
  'tabExits',
]);

/** Server-written count of blank retakes dropped by the restore; the rules' retake cap adds it to completedAttempts. */
export const DISCARDED_ATTEMPTS_FIELD = 'discardedAttempts';

/** The live-doc patch that puts a saved attempt back as the current one. */
export function restorePatch(copy: Doc, n: number): Doc {
  const del = admin.firestore.FieldValue.delete();
  const patch: Doc = {
    status: 'completed',
    unlocked: false,
    completedAttempts: n,
  };
  for (const f of COPIED_FIELDS) {
    if (KEPT_ON_RESTORE.has(f)) continue;
    patch[f] = copy[f] !== undefined ? copy[f] : del;
  }
  // The copy's score predates grades given on it since; scoring reads its grading instead.
  patch.score = null;
  return patch;
}

/** Puts the last answered attempt back when a retake is submitted blank; 'none' leaves the blank attempt to be saved as usual. */
export async function restoreEarlierAttempt(
  db: Firestore,
  w: AttemptWrite
): Promise<'restored' | 'stale' | 'none'> {
  const liveRef = responseRef(db, w.sessionId, w.responseKey);
  const listRef = scoresRef(db, w.sessionId, w.responseKey);
  const indexOn = await isGradeIndexEnabled(db);
  const restored = await db.runTransaction(async (tx) => {
    const liveSnap = await tx.get(liveRef);
    const live: Doc | undefined = liveSnap.data();
    // The live doc moved on (a retry after the restore, or a rejoin whose own event saves this attempt).
    if (
      !live ||
      !isCompleted(live) ||
      attemptHasAnswers(live) ||
      toMillis(live.submittedAt) !== toMillis(w.after?.submittedAt)
    )
      return 'stale' as const;
    const copies = (
      await tx.get(liveRef.collection(QUIZ_ATTEMPTS_SUBCOLLECTION))
    ).docs
      .map((d) => ({ ref: d.ref, data: d.data() ?? {} }))
      .map((c) => ({ ...c, n: Number(c.data.n) || Number(c.ref.id) || 0 }))
      .sort((a, b) => b.n - a.n);
    const keep = copies.find(
      (c) => c.data.closed === true && attemptHasAnswers(c.data)
    );
    if (!keep) return 'none' as const;
    const later = copies.filter((c) => c.n > keep.n);
    // Only blank attempts are ever dropped.
    if (later.some((c) => attemptHasAnswers(c.data))) return 'none' as const;
    const list = await tx.get(listRef);
    const studentUid =
      typeof live.studentUid === 'string' ? live.studentUid : '';
    const indexRef =
      indexOn && studentUid
        ? db.collection(GRADE_INDEX).doc(rowId('quiz', w.sessionId, studentUid))
        : null;
    const newSnap = indexRef ? await tx.get(indexRef) : null;
    const legacyRef =
      indexRef && !newSnap?.exists
        ? db.collection(GRADE_INDEX).doc(legacyRowId(w.sessionId, studentUid))
        : null;
    const legacySnap = legacyRef ? await tx.get(legacyRef) : null;
    const indexSnap = newSnap?.exists ? newSnap : legacySnap;
    const rowRef = newSnap?.exists ? indexRef : legacyRef;

    const count = (v: unknown): number =>
      typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
    // Only a submit that raised completedAttempts used a slot; a sweep's blank finalize doesn't.
    const discarded =
      count(live[DISCARDED_ATTEMPTS_FIELD]) +
      Math.max(0, count(live.completedAttempts) - keep.n);
    tx.update(liveRef, {
      ...restorePatch(keep.data, keep.n),
      // The dropped retake still used a slot.
      [DISCARDED_ATTEMPTS_FIELD]: discarded,
    });
    // The copy is the live attempt's again, so later grades follow it.
    // One past this event, so a retry of it can't write the blank attempt over the copy.
    tx.update(keep.ref, {
      closed: admin.firestore.FieldValue.delete(),
      eventAt: w.eventAt + 1,
    });
    for (const c of later) tx.delete(c.ref);
    const upTo = (raw: unknown): IndexAttempt[] =>
      (Array.isArray(raw) ? (raw as IndexAttempt[]) : []).filter(
        (a) => a.n <= keep.n
      );
    if (list.exists) {
      tx.update(listRef, {
        attempts: upTo(list.data()?.attempts),
        updatedAt: w.eventAt,
      });
    }
    if (
      rowRef &&
      indexSnap?.exists &&
      (indexSnap.data()?.kind ?? 'quiz') === 'quiz'
    ) {
      tx.update(rowRef, {
        attempts: upTo(indexSnap.data()?.attempts),
        updatedAt: Date.now(),
      });
    }
    return { n: keep.n, dropped: later.map((c) => c.n) };
  });
  if (typeof restored === 'string') return restored;
  logger.info('quizAttemptHistory: blank retake dropped', {
    sessionId: w.sessionId,
    responseKey: w.responseKey,
    restored: restored.n,
    dropped: restored.dropped,
  });
  if (indexOn) {
    await markSessionDirty(db, 'quiz', w.sessionId).catch((err: unknown) =>
      logger.warn('quizAttemptHistory: recompute request failed', {
        sessionId: w.sessionId,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
  return 'restored';
}

/** Response trigger body; failures are logged and rethrown so the trigger retries (the copy writes are idempotent). */
export async function applyAttemptWrite(
  db: Firestore,
  w: AttemptWrite
): Promise<void> {
  const action = attemptActionFor(w);
  try {
    switch (action.kind) {
      case 'none':
        return;
      case 'copy':
        if (
          isEmptyRetakeSubmit(w) &&
          (await restoreEarlierAttempt(db, w)) !== 'none'
        )
          return;
        await saveAttempt(db, w, action.data, action.n, false);
        return;
      case 'retake':
        // Grades leave the live doc only once a copy holds them.
        if (
          (await saveAttempt(db, w, action.data, action.n, true)) !== 'skipped'
        ) {
          await clearCarriedGrades(db, w, action.data);
          await clearCarriedPaperEdits(db, w, action.data);
        }
        return;
      case 'removed':
        await moveRemovedAttempts(db, w);
        return;
    }
  } catch (err) {
    logger.error('quizAttemptHistory: write failed', {
      sessionId: w.sessionId,
      responseKey: w.responseKey,
      action: action.kind,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}
