import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { toMillis } from './gradebook/gradeRowMath';
import { isForeignPointer } from './shared/pointerOwnership';
import { pendingArtifactsWithoutArchive } from './pendingTakes';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;
export type TurnInKind = 'quiz' | 'video-activity' | 'guided-learning';

export const TIME_LIMIT_GRACE_MS = 120_000;

const COLLECTION: Record<TurnInKind, string> = {
  quiz: 'quiz_sessions',
  'video-activity': 'video_activity_sessions',
  'guided-learning': 'guided_learning_sessions',
};
const CLAIMED: Record<TurnInKind, 'submittedAt' | 'completedAt'> = {
  quiz: 'submittedAt',
  'video-activity': 'completedAt',
  'guided-learning': 'completedAt',
};

export function isTurnInWrite(
  kind: TurnInKind,
  before: Doc | undefined,
  after: Doc | undefined
): boolean {
  if (!after) return false;
  if (kind === 'quiz')
    return after.status === 'completed' && before?.status !== 'completed';
  return after.completedAt != null && before?.completedAt == null;
}

export function withTurnInStamp(
  kind: TurnInKind,
  after: Doc,
  eventAt: number
): Doc {
  const claimed = toMillis(after[CLAIMED[kind]]);
  return { ...after, turnIn: { at: eventAt, claimed } };
}

export function withServerTurnIn(
  update: Record<string, unknown>,
  submittedAt: number
): Record<string, unknown> {
  return {
    ...update,
    submittedAt,
    turnIn: { at: submittedAt, claimed: submittedAt },
  };
}

function alreadyStamped(
  kind: TurnInKind,
  before: Doc | undefined,
  after: Doc
): boolean {
  const stamp = after.turnIn as Doc | undefined;
  const prior = before?.turnIn as Doc | undefined;
  const claimed = toMillis(after[CLAIMED[kind]]);
  return (
    !!stamp &&
    typeof stamp.at === 'number' &&
    claimed !== null &&
    toMillis(stamp.claimed) === claimed &&
    !(prior && prior.at === stamp.at && prior.claimed === stamp.claimed)
  );
}

function limitMinutes(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(240, Math.max(1, Math.round(n)));
}

function pausedMsSince(startedAt: number, spans: unknown): number {
  let total = 0;
  for (const s of Array.isArray(spans) ? spans : []) {
    const from = Number((s as Doc)?.from);
    const to = Number((s as Doc)?.to);
    if (!(to > from)) continue;
    total += Math.max(0, to - Math.max(from, startedAt));
  }
  return total;
}

function openPauseMs(session: Doc, startedAt: number, at: number): number {
  const spans = Array.isArray(session.pauseSpans) ? session.pauseSpans : [];
  const lastTo = spans.length
    ? Number((spans[spans.length - 1] as Doc)?.to)
    : 0;
  const pausedAt = session.pausedAt;
  if (typeof pausedAt !== 'number' || !(pausedAt > lastTo)) return 0;
  return Math.max(0, at - Math.max(pausedAt, startedAt));
}

type Span = { from: number; to: number };

export function studentPassWindows(session: Doc, uid: unknown): Span[] {
  if (typeof uid !== 'string') return [];
  const letIn = (session.studentLetIn as Record<string, Doc> | undefined)?.[
    uid
  ];
  const pass = studentPassWindow(session, uid);
  const at = Number(letIn?.at);
  const done = Number(letIn?.done);
  return mergeSpans([
    ...(pass ? [pass] : []),
    ...(done > at ? [{ from: at, to: done }] : []),
  ]);
}

function mergeSpans(spans: readonly Span[]): Span[] {
  const merged: Span[] = [];
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const last = merged[merged.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else merged.push({ ...s });
  }
  return merged;
}

const outside = (spans: readonly Span[], w: Span): Span[] =>
  spans
    .flatMap((s) => [
      { from: s.from, to: Math.min(s.to, w.from) },
      { from: Math.max(s.from, w.to), to: s.to },
    ])
    .filter((x) => x.to > x.from);

export function studentPassWindow(session: Doc, uid: unknown): Span | null {
  if (typeof uid !== 'string') return null;
  const until = (session.studentAccess as Doc | undefined)?.[uid];
  if (typeof until !== 'number') return null;
  const from = (session.studentAccessFrom as Doc | undefined)?.[uid];
  const letIn = (session.studentLetIn as Record<string, Doc> | undefined)?.[
    uid
  ];
  const start =
    typeof from === 'number'
      ? from
      : letIn && letIn.until === until && typeof letIn.at === 'number'
        ? letIn.at
        : null;
  return start !== null && until > start ? { from: start, to: until } : null;
}

export function withClassPauses(
  session: Doc,
  classId: unknown,
  pass?: { uid: unknown; now: number }
): Doc {
  const pa = session.periodAccess as Record<string, Doc> | undefined;
  const row =
    typeof classId === 'string' && pa && typeof pa === 'object'
      ? pa[classId]
      : undefined;
  if (!row || typeof row !== 'object') return session;
  const spanList = (v: unknown): Span[] =>
    (Array.isArray(v) ? v : [])
      .map((s) => ({
        from: Number((s as Doc)?.from),
        to: Number((s as Doc)?.to),
      }))
      .filter((s) => s.to > s.from);
  const openStart = (spans: unknown, at: unknown): number | null => {
    const list = spanList(spans);
    const lastTo = list.length ? list[list.length - 1].to : 0;
    return typeof at === 'number' && at > lastTo ? at : null;
  };
  const windows = pass ? studentPassWindows(session, pass.uid) : [];
  let rowOpen =
    row.state !== 'open' ? openStart(row.pauseSpans, row.pausedAt) : null;
  const rowSpans = windows.reduce(outside, spanList(row.pauseSpans));
  for (const w of windows) {
    if (!pass || rowOpen === null || w.from > pass.now) break;
    if (w.to <= rowOpen) continue;
    if (w.from > rowOpen) rowSpans.push({ from: rowOpen, to: w.from });
    rowOpen = w.to <= pass.now ? w.to : null;
  }
  const merged = mergeSpans([...spanList(session.pauseSpans), ...rowSpans]);
  const opens = [
    openStart(session.pauseSpans, session.pausedAt),
    rowOpen,
  ].filter((t): t is number => t !== null);
  const lastTo = merged.length ? merged[merged.length - 1].to : 0;
  return {
    ...session,
    pauseSpans: merged,
    pausedAt: opens.length ? Math.max(Math.min(...opens), lastTo + 1) : null,
  };
}

export function quizAttemptDeadline(
  session: Doc,
  response: Doc,
  multiplier: unknown,
  at?: number
): number | null {
  if (session.sessionMode !== 'student') return null;
  const minutes = limitMinutes(session.timeLimitMinutes);
  const startedAt = toMillis(response.attemptStartedAt);
  if (minutes === null || startedAt === null || multiplier === 'unlimited')
    return null;
  const scale = multiplier === 1.5 || multiplier === 2 ? multiplier : 1;
  const paused = withClassPauses(session, response.classId, {
    uid: response.studentUid,
    now: at ?? Date.now(),
  });
  const run = (response.supportRun ?? {}) as Doc;
  const heldAt = typeof run.pausedAt === 'number' ? run.pausedAt : null;
  if (heldAt !== null && at === undefined) return null;
  const extra =
    typeof run.extraMs === 'number' && run.extraMs > 0 ? run.extraMs : 0;
  return (
    startedAt +
    minutes * 60_000 * scale +
    pausedMsSince(startedAt, paused.pauseSpans) +
    (at === undefined ? 0 : openPauseMs(paused, startedAt, at)) +
    extra +
    (heldAt !== null && at !== undefined ? Math.max(0, at - heldAt) : 0)
  );
}

export async function readTimeMultiplier(
  db: Firestore,
  session: Doc,
  studentUid: unknown
): Promise<unknown> {
  const assignmentId = session.assignmentId;
  if (typeof assignmentId !== 'string' || !assignmentId) return undefined;
  if (typeof studentUid !== 'string' || !studentUid) return undefined;
  const snap = await db
    .collection('student_assignments')
    .doc(studentUid)
    .collection('items')
    .doc(assignmentId)
    .get();
  const teacherUid =
    typeof session.teacherUid === 'string' ? session.teacherUid : null;
  if (
    isForeignPointer(snap.data(), {
      sessionId: assignmentId,
      teacherUid,
      kind: 'quiz',
    })
  )
    return undefined;
  const override = snap.data()?.override as Doc | undefined;
  return override?.timeMultiplier;
}

export async function isOverTime(
  db: Firestore,
  session: Doc,
  response: Doc,
  at: number
): Promise<boolean> {
  return (await overTimeDeadline(db, session, response, at)) !== null;
}

export async function overTimeDeadline(
  db: Firestore,
  session: Doc,
  response: Doc,
  at: number
): Promise<number | null> {
  const base = quizAttemptDeadline(session, response, 1, at);
  if (base === null || at <= base + TIME_LIMIT_GRACE_MS) return null;
  const multiplier = await readTimeMultiplier(db, session, response.studentUid);
  const deadline = quizAttemptDeadline(session, response, multiplier, at);
  return deadline !== null && at > deadline + TIME_LIMIT_GRACE_MS
    ? deadline
    : null;
}

async function flagPendingTakes(
  db: Firestore,
  sessionId: string,
  docId: string,
  after: Doc
): Promise<void> {
  if (after.hasStuckArchive === true) return;
  if (pendingArtifactsWithoutArchive(after).length === 0) return;
  try {
    const ref = db
      .collection(COLLECTION.quiz)
      .doc(sessionId)
      .collection('responses')
      .doc(docId);
    await db.runTransaction(async (tx) => {
      const fresh = (await tx.get(ref)).data();
      if (!fresh || fresh.hasStuckArchive === true) return;
      if (pendingArtifactsWithoutArchive(fresh).length === 0) return;
      tx.update(ref, { hasStuckArchive: true });
    });
  } catch (err) {
    logger.error('quizTurnIn: pending take flag failed', {
      sessionId,
      docId,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

export async function stampTurnIn(
  db: Firestore,
  kind: TurnInKind,
  sessionId: string,
  docId: string,
  before: Doc | undefined,
  after: Doc | undefined,
  eventAt: number
): Promise<Doc | undefined> {
  if (!after || !isTurnInWrite(kind, before, after)) return after;
  if (kind === 'quiz') await flagPendingTakes(db, sessionId, docId, after);
  if (alreadyStamped(kind, before, after)) return after;
  const fresh = withTurnInStamp(kind, after, eventAt);
  const prior = before?.turnIn as Doc | undefined;
  const reused =
    !!prior && toMillis(prior.claimed) === toMillis(after[CLAIMED[kind]]);
  const stamped = reused
    ? { ...fresh, turnIn: { at: eventAt, claimed: null } }
    : fresh;
  try {
    const sessionRef = db.collection(COLLECTION[kind]).doc(sessionId);
    const ref = sessionRef.collection('responses').doc(docId);
    let overTime = false;
    if (kind === 'quiz' && after.timeUp !== true) {
      const session = (await sessionRef.get()).data();
      overTime = !!session && (await isOverTime(db, session, after, eventAt));
    }
    const claimed = stableKey(after[CLAIMED[kind]]);
    await db.runTransaction(async (tx) => {
      const fresh = (await tx.get(ref)).data();
      if (!fresh || stableKey(fresh[CLAIMED[kind]]) !== claimed) return;
      if (kind === 'quiz' && fresh.status !== 'completed') return;
      tx.update(ref, {
        turnIn: stamped.turnIn,
        ...(overTime && fresh.timeUp !== true ? { timeUp: true } : {}),
      });
    });
    return overTime ? { ...stamped, timeUp: true } : stamped;
  } catch (err) {
    logger.error('quizTurnIn: stamp failed', {
      kind,
      sessionId,
      docId,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

function stableKey(v: unknown): string {
  const ms = toMillis(v);
  return ms === null ? JSON.stringify(v ?? null) : String(ms);
}
