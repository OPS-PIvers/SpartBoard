import * as admin from './firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import './functionsInit';
import {
  GRADE_INDEX,
  isGradeIndexEnabled,
  loadSessionContext,
  markSessionDirty,
  stableStringify,
  type SessionContext,
} from './gradebook/gradeIndex';
import {
  legacyRowId,
  mergeAttempts,
  quizQuestionScore,
  rowId,
  toMillis,
  trustedTurnInMs,
} from './gradebook/gradeRowMath';
import type { IndexAttempt, RowScore } from './gradebook/types';
import {
  lacksAnswerKeys,
  type AnswerKeyReader,
  withDriveKey,
  type KeyedContext,
} from './quizDriveKey';
import { asRecord } from './utils/guards';
import { savedLevel, withAttemptLevel } from './quizAttemptLevel';
import type { ServedModificationLevel } from './shared/quizModificationLevels';
import { PAPER_PRIVATE_SUBCOLLECTION } from './paperWrittenTypes';
import { quizGradeDoc, quizGradeRef } from './quizGradeDocs';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

export const QUIZ_ATTEMPTS_SUBCOLLECTION = 'attempts';
export const QUIZ_ATTEMPT_SCORES_COLLECTION = 'attemptScores';
const ARCHIVE_MATCH_MS = 10 * 60_000;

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
  'modificationLevel',
] as const;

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
  eventAt: number;
}

export type AttemptAction =
  | { kind: 'none' }
  | { kind: 'copy'; data: Doc; n: number }
  | { kind: 'retake'; data: Doc; n: number }
  | { kind: 'removed' };

const isCompleted = (d: Doc | undefined): boolean => d?.status === 'completed';

export function attemptNumberOf(d: Doc): number {
  const n = d.completedAttempts;
  return typeof n === 'number' && Number.isFinite(n) && n >= 1
    ? Math.floor(n)
    : 1;
}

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
  if (before && isCompleted(before) && after.unlocked !== true) {
    return { kind: 'retake', data: before, n: attemptNumberOf(before) };
  }
  return { kind: 'none' };
}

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

const gradeRef = (db: Firestore, sessionId: string, responseKey: string) =>
  quizGradeRef(db.collection('quiz_sessions').doc(sessionId), responseKey);

const gradeIsFromAttempt = (grade: Doc | undefined, before: Doc): boolean => {
  if (!grade) return false;
  const done =
    typeof before.completedAttempts === 'number' ? before.completedAttempts : 0;
  return typeof grade.attempt !== 'number' || grade.attempt <= done;
};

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

export const EARLIER_SUBMISSIONS_FIELD = 'earlierSubmissions';
export const COPY_BYTE_BUDGET = 800_000;

const listedScore = (
  entries: unknown,
  n: number
): { points: unknown; max: unknown; state: unknown } | null => {
  if (!Array.isArray(entries)) return null;
  const hit = (entries as IndexAttempt[]).find((a) => a?.n === n);
  return hit ? { points: hit.points, max: hit.max, state: hit.state } : null;
};

export function earlierSubmissionsFor(
  prev: Doc | undefined,
  next: Doc,
  n: number,
  replacedAt: number,
  scores: unknown,
  resubmittedAfterUnlock: boolean
): Doc[] {
  const raw: unknown = prev?.[EARLIER_SUBMISSIONS_FIELD];
  const kept = Array.isArray(raw)
    ? raw.filter((e): e is Doc => !!e && typeof e === 'object')
    : [];
  if (!prev || !attemptHasAnswers(prev)) return kept;
  const prevAt = trustedTurnInMs(prev, 'submittedAt');
  const nextAt = trustedTurnInMs(next, 'submittedAt');
  if (prevAt === null || nextAt === null || prevAt === nextAt) return kept;
  if (!resubmittedAfterUnlock && !unlockedSince(next, prevAt)) return kept;
  if (stableStringify(prev.answers) === stableStringify(next.answers))
    return kept;
  if (kept.some((e) => trustedTurnInMs(e, 'submittedAt') === prevAt))
    return kept;
  const eventAt = typeof prev.eventAt === 'number' ? prev.eventAt : replacedAt;
  const score = listedScore(scores, n);
  return [
    ...kept,
    {
      ...attemptCopy(prev, n, eventAt),
      replacedAt,
      ...(score ? { attemptScore: score } : {}),
    },
  ];
}

function unlockedSince(next: Doc, prevAt: number): boolean {
  const unlockedAt = toMillis(next.unlockedAt);
  return unlockedAt !== null && unlockedAt > prevAt;
}

const utf8Bytes = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value), 'utf8');

export function withinCopyBudget(copy: Doc, earlier: Doc[]): Doc[] {
  const base = utf8Bytes(copy);
  const fitted = [...earlier];
  while (fitted.length > 0 && base + utf8Bytes(fitted) > COPY_BYTE_BUDGET)
    fitted.shift();
  return fitted;
}

function droppedFromLive(live: Doc, data: Doc, n: number): boolean {
  if (live.unlocked === true) return false;
  const done = Number(live.completedAttempts) || (isCompleted(live) ? 1 : 0);
  if (done >= n) return false;
  const at = trustedTurnInMs(data, 'submittedAt');
  return isCompleted(live) || at === null || !unlockedSince(live, at);
}

export type SaveResult = 'written' | 'newer' | 'skipped';

async function saveAttempt(
  db: Firestore,
  w: AttemptWrite,
  data: Doc,
  n: number,
  close: boolean
): Promise<SaveResult> {
  const ctx = await loadSessionContext(db, 'quiz', w.sessionId);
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
    if (!live.exists) return 'skipped';
    if (
      !close &&
      !attemptHasAnswers(data) &&
      toMillis(live.data()?.submittedAt) !== toMillis(data.submittedAt)
    )
      return 'newer';
    if (!close && droppedFromLive(live.data() ?? {}, data, n)) return 'newer';
    const prev: Doc | undefined = existing.data();
    if (prev?.closed === true) return 'newer';
    if (typeof prev?.eventAt === 'number' && prev.eventAt > w.eventAt)
      return 'newer';
    const copy: Doc = {
      ...attemptCopy(data, target, w.eventAt),
      ...(close ? { closed: true } : {}),
    };
    const earlier = earlierSubmissionsFor(
      prev,
      data,
      target,
      w.eventAt,
      list.data()?.attempts,
      w.before?.unlocked === true && !isCompleted(w.before)
    );
    const fitted = withinCopyBudget(copy, earlier);
    if (fitted.length < earlier.length) {
      logger.warn('quizAttemptHistory: earlier submissions trimmed', {
        sessionId: w.sessionId,
        responseKey: w.responseKey,
        n: target,
        dropped: earlier.length - fitted.length,
      });
    }
    tx.set(attemptRef, {
      ...copy,
      ...(fitted.length > 0 ? { [EARLIER_SUBMISSIONS_FIELD]: fitted } : {}),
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

async function clearCarriedGrades(
  db: Firestore,
  w: AttemptWrite,
  before: Doc
): Promise<void> {
  const ref = responseRef(db, w.sessionId, w.responseKey);
  const grades = gradeRef(db, w.sessionId, w.responseKey);
  await db.runTransaction(async (tx) => {
    const [freshSnap, gradeSnap] = await Promise.all([
      tx.get(ref),
      tx.get(grades),
    ]);
    const fresh = freshSnap.data();
    if (!fresh || isCompleted(fresh) || fresh.unlocked === true) return;
    if (fresh.completedAttempts !== before.completedAttempts) return;
    if (gradeIsFromAttempt(gradeSnap.data(), before)) tx.delete(grades);
    if (fresh.grading === undefined) return;
    if (stableStringify(fresh.grading) !== stableStringify(before.grading))
      return;
    tx.update(ref, { grading: admin.firestore.FieldValue.delete() });
  });
}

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
      if (typeof p.updatedAt === 'number' && p.updatedAt > w.eventAt) continue;
      tx.update(d.ref, { editedAt: del, editedBy: del, newerScan: del });
    }
  });
}

async function clearRemovedGrade(
  db: Firestore,
  w: AttemptWrite
): Promise<void> {
  const live = responseRef(db, w.sessionId, w.responseKey);
  const grades = gradeRef(db, w.sessionId, w.responseKey);
  await db.runTransaction(async (tx) => {
    const [liveSnap, gradeSnap] = await Promise.all([
      tx.get(live),
      tx.get(grades),
    ]);
    const grade: Doc | undefined = gradeSnap.data();
    if (!grade) return;
    const writtenAt =
      gradeSnap.updateTime?.toMillis() ??
      (typeof grade.updatedAt === 'number' ? grade.updatedAt : null);
    const newer = writtenAt !== null && writtenAt > w.eventAt;
    if (liveSnap.exists && newer) return;
    tx.delete(grades);
  });
}

async function moveRemovedAttempts(
  db: Firestore,
  w: AttemptWrite
): Promise<void> {
  const session = db.collection('quiz_sessions').doc(w.sessionId);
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
  const archive = (
    await session
      .collection('archived_responses')
      .where('originalResponseKey', '==', w.responseKey)
      .get()
  ).docs
    .map((d) => ({ d, at: Number(d.data()?.archivedAt) || 0 }))
    .filter((a) => Math.abs(a.at - w.eventAt) <= ARCHIVE_MATCH_MS)
    .sort((a, b) => b.at - a.at)[0]?.d;
  const retry = attempts.docs.length === 0 && rejoined;
  if (retry) {
    if (!archive) return;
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

const scoredRatio = (a: {
  points: number | null;
  max: number | null;
  state: string;
}): number | null =>
  a.state === 'scored' && a.points !== null && a.max ? a.points / a.max : null;

function raiseAttempt(
  previous: readonly IndexAttempt[],
  score: RowScore
): IndexAttempt[] {
  const next = scoredRatio(score);
  const at = score.submittedAt ?? 0;
  const better = previous.some((a) => {
    const held = scoredRatio(a);
    return (
      held !== null &&
      (a.n === score.attemptNumber || (at > 0 && a.at === at)) &&
      (next === null || held > next)
    );
  });
  return better ? [...previous] : mergeAttempts(previous, score);
}

const keepScoredAttempt = (
  previous: readonly IndexAttempt[],
  score: RowScore
): IndexAttempt[] => {
  const at = score.submittedAt ?? 0;
  return previous.some(
    (a) =>
      a.state === 'scored' &&
      (a.n === score.attemptNumber || (at > 0 && a.at === at))
  )
    ? [...previous]
    : mergeAttempts(previous, score);
};

function keepsGraderStamps(before: Doc, after: Doc): boolean {
  const old = asRecord(before.grading);
  const next = asRecord(after.grading);
  return [...new Set([...Object.keys(old), ...Object.keys(next)])]
    .filter((key) => stableStringify(old[key]) !== stableStringify(next[key]))
    .every((key) => {
      const { gradedAt, gradedBy } = asRecord(next[key]);
      const was = asRecord(old[key]);
      return (
        gradedAt != null &&
        gradedAt === was.gradedAt &&
        gradedBy === was.gradedBy
      );
    });
}

const LEVELS: readonly ServedModificationLevel[] = [0, 1, 2];

function levelUnknown(
  { quiz, session }: SessionContext,
  attempt: Doc,
  responseKey: string
): boolean {
  if (
    !quiz ||
    session.sessionMode !== 'student' ||
    savedLevel(attempt) !== null
  )
    return false;
  const scores = LEVELS.map((level) =>
    stableStringify(
      quizQuestionScore(
        session,
        attempt,
        { ...quiz, modificationLevel: () => level },
        responseKey
      )
    )
  );
  return new Set(scores).size > 1;
}

export async function rescoreAttemptCopy(
  db: Firestore,
  ctx: SessionContext,
  indexOn: boolean,
  target: {
    sessionId: string;
    responseKey: string;
    n: number;
    automatic: boolean;
  },
  patchCopy?: (fresh: Doc, score: RowScore) => Doc | null,
  fallback?: KeyedContext
): Promise<{
  row: boolean;
  patched: boolean;
  unkeyed?: boolean;
  stale?: boolean;
  levelUnknown?: boolean;
}> {
  const { sessionId, responseKey, n } = target;
  const copyRef = responseRef(db, sessionId, responseKey)
    .collection(QUIZ_ATTEMPTS_SUBCOLLECTION)
    .doc(String(n));
  const listRef = scoresRef(db, sessionId, responseKey);
  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  return db.runTransaction(async (tx) => {
    const none = { row: false, patched: false };
    const [copySnap, liveSnap, list, sessionSnap] = await Promise.all([
      tx.get(copyRef),
      tx.get(responseRef(db, sessionId, responseKey)),
      tx.get(listRef),
      patchCopy ? null : tx.get(sessionRef),
    ]);
    const stored: Doc | undefined = copySnap.data();
    if (!stored) return none;
    const fresh = withAttemptLevel(ctx, stored, liveSnap.data() ?? {});
    if (
      sessionSnap &&
      sessionSnap.data()?.rubricRefreshedAt !== ctx.session.rubricRefreshedAt
    )
      return { ...none, stale: true };
    const studentUid =
      typeof fresh.studentUid === 'string' ? fresh.studentUid : '';
    const indexRef =
      indexOn && studentUid && list.exists
        ? db.collection(GRADE_INDEX).doc(rowId('quiz', sessionId, studentUid))
        : null;
    const newSnap = indexRef ? await tx.get(indexRef) : null;
    const legacyRef =
      indexRef && !newSnap?.exists
        ? db.collection(GRADE_INDEX).doc(legacyRowId(sessionId, studentUid))
        : null;
    const legacySnap = legacyRef ? await tx.get(legacyRef) : null;
    const indexSnap = newSnap?.exists ? newSnap : legacySnap;
    const targetRef = newSnap?.exists ? indexRef : legacyRef;
    const attempt = {
      ...fresh,
      score: null,
      status: 'completed',
      completedAttempts: n,
    };
    const lacksKey = (c: SessionContext): boolean =>
      !!c.quiz &&
      quizQuestionScore(c.session, attempt, c.quiz, responseKey).noKey;
    let scoring = ctx;
    let unkeyed = !patchCopy && lacksKey(ctx);
    const keyed = unkeyed && fallback ? fallback.forCopy(fresh) : null;
    if (keyed && !lacksKey(keyed)) {
      scoring = keyed;
      unkeyed = false;
    }
    if (levelUnknown(scoring, attempt, responseKey))
      return { ...none, levelUnknown: true };
    const score = scoring.score(studentUid, attempt, responseKey);
    if (!score) return none;
    const entries: unknown = list.data()?.attempts;
    const held = Array.isArray(entries) ? (entries as IndexAttempt[]) : [];
    if (unkeyed && held.some((a) => a.n === n && a.state === 'scored'))
      return { ...none, unkeyed };
    const percent = score.rawPct === null ? null : Math.round(score.rawPct);
    const patch = patchCopy
      ? patchCopy(fresh, score)
      : !unkeyed &&
          fresh.closed === true &&
          typeof fresh.score === 'number' &&
          score.state === 'scored' &&
          percent !== null &&
          percent !== fresh.score
        ? { score: percent }
        : null;
    if (patch) tx.update(copyRef, patch);
    const patched = patch !== null;
    if (!list.exists) return { row: false, patched, unkeyed };
    const rescored = { ...score, attemptNumber: n };
    const holdPublished =
      target.automatic &&
      typeof fresh.score === 'number' &&
      !!scoring.quiz &&
      quizQuestionScore(scoring.session, attempt, scoring.quiz, responseKey)
        .awaitingRecordingsOnly;
    const merge = patchCopy
      ? raiseAttempt
      : holdPublished
        ? keepScoredAttempt
        : mergeAttempts;
    const now = Date.now();
    tx.set(listRef, {
      ...list.data(),
      attempts: merge(held, rescored),
      updatedAt: now,
    });
    if (targetRef && indexSnap?.exists) {
      if ((indexSnap.data()?.kind ?? 'quiz') !== 'quiz')
        return { row: true, patched, unkeyed };
      const rowAttempts: unknown = indexSnap.data()?.attempts;
      tx.update(targetRef, {
        attempts: merge(
          Array.isArray(rowAttempts) ? (rowAttempts as IndexAttempt[]) : [],
          rescored
        ),
        updatedAt: now,
      });
      return { row: true, patched, unkeyed };
    }
    return { row: indexRef !== null, patched, unkeyed };
  });
}

const STALE_RELOADS = 3;

export async function applyAttemptGradeWrite(
  db: Firestore,
  w: AttemptGradeWrite,
  drive?: AnswerKeyReader
): Promise<void> {
  const { before, after } = w;
  if (!before || !after || after.closed !== true) return;
  if (stableStringify(before.grading) === stableStringify(after.grading))
    return;
  try {
    const indexOn = await isGradeIndexEnabled(db);
    for (let load = 0; load < STALE_RELOADS; load++) {
      const loaded = await loadSessionContext(db, 'quiz', w.sessionId);
      if (!loaded) return;
      const automatic = keepsGraderStamps(before, after);
      if (automatic && loaded.questionsChanged) return;
      const fallback =
        drive && lacksAnswerKeys(loaded)
          ? await withDriveKey(drive, loaded)
          : undefined;
      const {
        row,
        unkeyed,
        stale,
        levelUnknown: noLevel,
      } = await rescoreAttemptCopy(
        db,
        loaded,
        indexOn,
        {
          sessionId: w.sessionId,
          responseKey: w.responseKey,
          n: w.n,
          automatic,
        },
        undefined,
        fallback
      );
      if (stale) continue;
      if (unkeyed || noLevel)
        logger.warn('quizAttemptHistory: kept an earlier score', {
          reason: noLevel ? 'no saved modification level' : 'no answer key',
          sessionId: w.sessionId,
          responseKey: w.responseKey,
          n: w.n,
        });
      if (row) await markSessionDirty(db, 'quiz', w.sessionId);
      return;
    }
    throw new Error('The rubric kept changing while scoring');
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

export function attemptHasAnswers(d: Doc | undefined): boolean {
  const answers: unknown = d?.answers;
  if (!Array.isArray(answers)) return false;
  return answers.some((a: unknown) => {
    if (!a || typeof a !== 'object') return false;
    const entry = a as Doc;
    if (entry.unresponded) return false;
    if (entry.paperTranscript !== undefined) return true;
    if (Array.isArray(entry.artifacts) && entry.artifacts.length > 0)
      return true;
    return typeof entry.answer === 'string' && entry.answer.trim() !== '';
  });
}

export function isEmptyRetakeSubmit(w: AttemptWrite): boolean {
  const { before, after } = w;
  return (
    !!before &&
    !!after &&
    !isCompleted(before) &&
    isCompleted(after) &&
    !attemptHasAnswers(after) &&
    !attemptHasAnswers(before)
  );
}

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

const keptOnRestore = (field: string, copy: Doc): boolean =>
  KEPT_ON_RESTORE.has(field) ||
  (field === 'modificationLevel' && savedLevel(copy) === null);

export const DISCARDED_ATTEMPTS_FIELD = 'discardedAttempts';
export const DELETED_ATTEMPTS_FIELD = 'deletedAttempts';

export function restorePatch(copy: Doc, n: number): Doc {
  const del = admin.firestore.FieldValue.delete();
  const patch: Doc = {
    status: 'completed',
    unlocked: false,
    completedAttempts: n,
  };
  for (const f of COPIED_FIELDS) {
    if (keptOnRestore(f, copy)) continue;
    patch[f] = copy[f] !== undefined ? copy[f] : del;
  }
  patch.score = null;
  patch.supportRun = del;
  return patch;
}

export function restoredResponse(live: Doc, copy: Doc, n: number): Doc {
  const out: Doc = {
    ...live,
    status: 'completed',
    unlocked: false,
    completedAttempts: n,
  };
  for (const f of COPIED_FIELDS) {
    if (keptOnRestore(f, copy)) continue;
    if (copy[f] !== undefined) out[f] = copy[f];
    else delete out[f];
  }
  out.score = null;
  delete out.supportRun;
  return out;
}

export async function restoreEarlierAttempt(
  db: Firestore,
  w: AttemptWrite
): Promise<'restored' | 'stale' | 'none'> {
  const liveRef = responseRef(db, w.sessionId, w.responseKey);
  const listRef = scoresRef(db, w.sessionId, w.responseKey);
  const indexOn = await isGradeIndexEnabled(db);
  const grades = gradeRef(db, w.sessionId, w.responseKey);
  const sessionRef = db.collection('quiz_sessions').doc(w.sessionId);
  const restored = await db.runTransaction(async (tx) => {
    const liveSnap = await tx.get(liveRef);
    const live: Doc | undefined = liveSnap.data();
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
    const classVisibility: unknown = (await tx.get(sessionRef)).data()
      ?.scoreVisibility;

    const count = (v: unknown): number =>
      typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
    const discarded =
      count(live[DISCARDED_ATTEMPTS_FIELD]) +
      Math.max(0, count(live.completedAttempts) - keep.n);
    const deletedBefore: unknown = live[DELETED_ATTEMPTS_FIELD];
    tx.update(liveRef, {
      ...restorePatch(keep.data, keep.n),
      [DISCARDED_ATTEMPTS_FIELD]: discarded,
      ...(Array.isArray(deletedBefore)
        ? {
            [DELETED_ATTEMPTS_FIELD]: deletedBefore.filter(
              (n) => typeof n === 'number' && n < keep.n
            ),
          }
        : {}),
    });
    const now = Date.now();
    tx.set(
      grades,
      quizGradeDoc(
        restoredResponse(live, keep.data, keep.n),
        classVisibility,
        now
      )
    );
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
        if (
          (await saveAttempt(db, w, action.data, action.n, true)) !== 'skipped'
        ) {
          await clearCarriedGrades(db, w, action.data);
          await clearCarriedPaperEdits(db, w, action.data);
        }
        return;
      case 'removed':
        await clearRemovedGrade(db, w);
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
