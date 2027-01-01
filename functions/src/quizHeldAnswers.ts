import * as logger from 'firebase-functions/logger';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { stableStringify } from './gradebook/gradeIndexQueue';
import { classClosed } from './heldPasses';
import {
  calcAttemptKey,
  formatCalcAnswer,
  parseCalcSpec,
  withCalcValues,
} from './shared/quizCalculated';
import { servedLevelOf } from './shared/quizModificationLevels';
import { notScoredIds, parseChooseSections } from './quizSectionsChosen';
import { PERIOD_WINDOW_GRACE_MS } from './quizSessionContent';
import { safeErr } from './safeLog';
import {
  asRecord,
  finiteOrNull,
  finiteOrZero,
  isRecord,
  stringsIn,
} from './utils/guards';
import { isShortId } from './utils/ids';
import { withQuizStudentTimes } from './quizStudentTimes';

type Firestore = admin.firestore.Firestore;
type DocRef = admin.firestore.DocumentReference;
type DocSnap = admin.firestore.DocumentSnapshot;
type Doc = Record<string, unknown>;

const SESSIONS = 'quiz_sessions';
const RESPONSES = 'responses';
const ANSWERS_LEVEL = 'score-responses-and-answers';
export const PUBLISHED_KEY_DOC = 'published';
export const HELD_KEY_FIELDS = [
  'revealedAnswers',
  'revealedRubricExamples',
  'revealedExplanations',
] as const;
export const RUN_CLOSE_GRACE_MS = PERIOD_WINDOW_GRACE_MS;
const CONCURRENCY = 10;
const MAX_SESSIONS_PER_RUN = 200;
const RETRY_LATER_MS = 60 * 60_000;
const MAX_EVENT_AGE_MS = 24 * 60 * 60_000;

export function hasAttemptsLeft(session: Doc, response: Doc): boolean {
  const limit = finiteOrNull(session.attemptLimit);
  const used =
    Math.max(1, finiteOrZero(response.completedAttempts)) +
    finiteOrZero(response.discardedAttempts);
  return limit === null || used < limit;
}

export function runOverForStudent(
  session: Doc,
  response: Doc,
  now: number
): boolean {
  const closed = now - RUN_CLOSE_GRACE_MS;
  if (session.status === 'ended' && finiteOrZero(session.endedAt) <= closed)
    return true;
  const uid = response.studentUid;
  const pass =
    typeof uid === 'string'
      ? finiteOrNull(asRecord(session.studentAccess)[uid])
      : null;
  if (pass !== null && pass > now) return false;
  const closeAt = finiteOrNull(session.closeAt);
  if (closeAt !== null && closeAt <= closed) return true;
  const rows = asRecord(session.periodAccess);
  const own =
    typeof response.classId === 'string' ? rows[response.classId] : undefined;
  const mine = own === undefined ? Object.values(rows) : [own];
  return (
    mine.length > 0 && mine.every((row) => classClosed(asRecord(row), closed))
  );
}

export function holdsAnswers(
  session: Doc,
  response: Doc,
  now: number
): boolean {
  return (
    hasAttemptsLeft(session, response) &&
    !runOverForStudent(session, response, now)
  );
}

export function nextRunEndAt(session: Doc, now: number): number | null {
  if (session.status === 'ended') {
    const over = finiteOrZero(session.endedAt) + RUN_CLOSE_GRACE_MS;
    return over > now ? over : null;
  }
  const times = [
    session.closeAt,
    ...Object.values(asRecord(session.periodAccess)).map(
      (row) => asRecord(row).closeAt
    ),
  ]
    .map(finiteOrNull)
    .flatMap((t) => (t === null ? [] : [t + RUN_CLOSE_GRACE_MS]))
    .concat(
      Object.values(asRecord(session.studentAccess))
        .map(finiteOrNull)
        .flatMap((t) => (t === null ? [] : [t]))
    )
    .filter((t) => t > now);
  return times.length > 0 ? Math.min(...times) : null;
}

const showsExplanations = (assignment: Doc): boolean =>
  asRecord(assignment.sessionOptions).showExplanations === true;

export function releasedKey(
  source: Doc,
  session: Doc,
  assignment: Doc,
  response: Doc,
  responseKey: string
): Doc {
  const override = asRecord(
    asRecord(assignment.overridesByStudentUid)[
      typeof response.studentUid === 'string' ? response.studentUid : ''
    ]
  );
  const snapshot = stringsIn(response.servedQuestionIds);
  const subset =
    snapshot.length > 0 ? snapshot : stringsIn(override.questionIds);
  const bankDraw =
    typeof assignment.resolvedDriveFileId === 'string' &&
    assignment.resolvedDriveFileId.length > 0;
  const served = subset.length > 0 || bankDraw ? new Set(subset) : null;
  const unscored = notScoredIds(parseChooseSections(session.sections));
  const shown = (id: string) =>
    (!served || served.has(id)) && !unscored.has(id);

  const answers: Doc = { ...asRecord(source.revealedAnswers) };
  const level =
    assignment.sessionMode === 'student'
      ? servedLevelOf(response, override)
      : 0;
  const attemptKey = calcAttemptKey(responseKey, response);
  for (const entry of Array.isArray(source.calc) ? source.calc : []) {
    const { id, levels } = asRecord(entry);
    if (typeof id !== 'string' || !Array.isArray(levels)) continue;
    const version = asRecord(levels[level]);
    const calc = parseCalcSpec(version.spec);
    if (!calc) continue;
    const own = withCalcValues(
      { id, type: 'FIB', calc },
      attemptKey,
      version.fixed === true
    );
    if (own.calc && own.calcValues)
      answers[id] = formatCalcAnswer(own.calc, own.calcValues);
  }

  const explains = showsExplanations(assignment);
  const out: Doc = {};
  for (const field of HELD_KEY_FIELDS) {
    if (field === 'revealedExplanations' && !explains) continue;
    const all = field === 'revealedAnswers' ? answers : asRecord(source[field]);
    const mine = Object.entries(all).filter(([id]) => shown(id));
    if (mine.length > 0) out[field] = Object.fromEntries(mine);
  }
  return out;
}

function activeOverride(response: Doc, now: number): Doc | null {
  const raw = response.resultsOverride;
  if (!isRecord(raw)) return null;
  const expiresAt = finiteOrNull(raw.expiresAt);
  return expiresAt !== null && expiresAt <= now ? null : raw;
}

export function heldAnswersPatch(
  key: { source: Doc; assignment: Doc },
  session: Doc,
  response: Doc,
  responseKey: string,
  now: number,
  fillOnly = false
): Doc | null {
  const stored = asRecord(response.resultsOverride);
  const patch: Doc = {};
  if (response.status !== 'completed' || holdsAnswers(session, response, now)) {
    if (fillOnly) return null;
    for (const field of HELD_KEY_FIELDS) {
      if (response[field] != null)
        patch[field] = admin.firestore.FieldValue.delete();
      if (stored[field] != null)
        patch[`resultsOverride.${field}`] = admin.firestore.FieldValue.delete();
    }
    return Object.keys(patch).length > 0 ? patch : null;
  }
  const override = activeOverride(response, now);
  const forClass =
    session.scoreVisibility === ANSWERS_LEVEL && override?.mode !== 'hidden';
  const forStudent =
    override?.mode === 'shown' && override.visibility === ANSWERS_LEVEL;
  if (!forClass && !forStudent) return null;
  const released = releasedKey(
    key.source,
    session,
    key.assignment,
    response,
    responseKey
  );
  const explains = showsExplanations(key.assignment);
  const settle = (path: string, field: string, current: unknown) => {
    const value = released[field];
    if (value === undefined) {
      const kept = field === 'revealedExplanations' && !explains;
      if (current != null && !fillOnly && !kept)
        patch[path] = admin.firestore.FieldValue.delete();
    } else if (
      current == null ||
      (!fillOnly && stableStringify(current) !== stableStringify(value))
    )
      patch[path] = value;
  };
  for (const field of HELD_KEY_FIELDS) {
    if (forClass) settle(field, field, response[field]);
    if (forStudent) settle(`resultsOverride.${field}`, field, stored[field]);
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

async function loadPublishedKey(
  db: Firestore,
  session: Doc,
  sessionId: string,
  read: (ref: DocRef) => Promise<DocSnap> = (ref) => ref.get()
): Promise<{ source: Doc; assignment: Doc } | null> {
  const teacherUid = session.teacherUid;
  if (!isShortId(teacherUid)) return null;
  const assignmentRef = db
    .collection('users')
    .doc(teacherUid)
    .collection('quiz_assignments')
    .doc(isShortId(session.assignmentId) ? session.assignmentId : sessionId);
  const source = (
    await read(assignmentRef.collection('key').doc(PUBLISHED_KEY_DOC))
  ).data();
  if (!source) return null;
  return { source, assignment: (await read(assignmentRef)).data() ?? {} };
}

async function settleResponse(
  db: Firestore,
  sessionRef: DocRef,
  responseKey: string,
  clock: () => number,
  fillOnly = false
): Promise<boolean> {
  const ref = sessionRef.collection(RESPONSES).doc(responseKey);
  return db.runTransaction(async (tx) => {
    const stored = (await tx.get(sessionRef)).data();
    const response = (await tx.get(ref)).data();
    if (!stored || !response) return false;
    const session = await withQuizStudentTimes(
      sessionRef,
      stored,
      tx,
      response.studentUid
    );
    const key = await loadPublishedKey(db, session, sessionRef.id, (r) =>
      tx.get(r)
    );
    if (!key) return false;
    const patch = heldAnswersPatch(
      key,
      session,
      response,
      responseKey,
      clock(),
      fillOnly
    );
    if (patch) tx.update(ref, patch);
    return patch !== null;
  });
}

async function scheduleNextCheck(
  db: Firestore,
  sessionRef: DocRef,
  clock: () => number
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const stored = (await tx.get(sessionRef)).data();
    if (!stored) return;
    const session = await withQuizStudentTimes(sessionRef, stored, tx);
    const current = finiteOrNull(asRecord(session.answerHold).until);
    const next = nextRunEndAt(session, clock());
    if (current === next) return;
    tx.update(sessionRef, {
      answerHold:
        next === null ? admin.firestore.FieldValue.delete() : { until: next },
    });
  });
}

export async function settleSessionAnswers(
  db: Firestore,
  sessionId: string,
  clock: () => number = Date.now
): Promise<number> {
  const sessionRef = db.collection(SESSIONS).doc(sessionId);
  const stored = (await sessionRef.get()).data();
  if (!stored) return 0;
  const session = await withQuizStudentTimes(sessionRef, stored);
  const key = await loadPublishedKey(db, session, sessionId);
  let changed = 0;
  const failures: unknown[] = [];
  if (key) {
    const completed = await sessionRef
      .collection(RESPONSES)
      .where('status', '==', 'completed')
      .get();
    const due = completed.docs
      .filter(
        (d) => heldAnswersPatch(key, session, d.data(), d.id, clock()) !== null
      )
      .map((d) => d.id);
    for (let i = 0; i < due.length; i += CONCURRENCY) {
      const done = await Promise.allSettled(
        due
          .slice(i, i + CONCURRENCY)
          .map((id) => settleResponse(db, sessionRef, id, clock))
      );
      for (const r of done) {
        if (r.status === 'rejected') failures.push(r.reason);
        else if (r.value) changed++;
      }
    }
  }
  if (key || session.answerHold != null)
    await scheduleNextCheck(db, sessionRef, clock);
  if (failures.length > 0) throw failures[0];
  return changed;
}

const ATTEMPT_FIELDS = [
  'status',
  'completedAttempts',
  'discardedAttempts',
  'classId',
  'studentUid',
  'servedQuestionIds',
  'modificationLevel',
];
const RESPONSE_FIELDS = [
  ...ATTEMPT_FIELDS,
  'resultsOverride',
  ...HELD_KEY_FIELDS,
];
const SESSION_FIELDS = [
  'attemptLimit',
  'endedAt',
  'closeAt',
  'periodAccess',
  'studentAccess',
  'scoreVisibility',
  'scorePublishedAt',
];

const differs = (
  fields: readonly string[],
  before: Doc | undefined,
  after: Doc
): boolean =>
  !before ||
  fields.some(
    (f) =>
      JSON.stringify(before[f] ?? null) !== JSON.stringify(after[f] ?? null)
  );

const hasKeyFields = (response: Doc): boolean => {
  const stored = asRecord(response.resultsOverride);
  return HELD_KEY_FIELDS.some((f) => response[f] != null || stored[f] != null);
};

export async function handleHeldAnswersKey(
  db: Firestore,
  ownerUid: string,
  sessionId: string,
  clock: () => number = Date.now
): Promise<number> {
  const session = (await db.collection(SESSIONS).doc(sessionId).get()).data();
  if (session?.teacherUid !== ownerUid) return 0;
  return settleSessionAnswers(db, sessionId, clock);
}

export async function handleHeldAnswersResponse(
  db: Firestore,
  sessionId: string,
  responseKey: string,
  before: Doc | undefined,
  after: Doc | undefined,
  clock: () => number = Date.now
): Promise<boolean> {
  if (!after) return false;
  const completed = after.status === 'completed';
  if (!completed && (before?.status !== 'completed' || !hasKeyFields(after)))
    return false;
  if (!differs(RESPONSE_FIELDS, before, after)) return false;
  const sessionRef = db.collection(SESSIONS).doc(sessionId);
  const stored = (await sessionRef.get()).data();
  if (!stored) return false;
  const session = await withQuizStudentTimes(sessionRef, stored);
  if (
    completed &&
    session.scoreVisibility !== ANSWERS_LEVEL &&
    asRecord(after.resultsOverride).visibility !== ANSWERS_LEVEL
  )
    return false;
  const key = await loadPublishedKey(db, session, sessionId);
  if (!key) return false;
  const changed = await settleResponse(
    db,
    sessionRef,
    responseKey,
    clock,
    !differs(ATTEMPT_FIELDS, before, after)
  );
  if (
    completed &&
    holdsAnswers(session, after, clock()) &&
    finiteOrNull(asRecord(session.answerHold).until) !==
      nextRunEndAt(session, clock())
  )
    await scheduleNextCheck(db, sessionRef, clock);
  return changed;
}

export async function handleHeldAnswersSession(
  db: Firestore,
  sessionId: string,
  before: Doc | undefined,
  after: Doc | undefined,
  clock: () => number = Date.now
): Promise<number> {
  if (!before || !after) return 0;
  const endedChanged =
    (before.status === 'ended') !== (after.status === 'ended');
  if (!endedChanged && !differs(SESSION_FIELDS, before, after)) return 0;
  return settleSessionAnswers(db, sessionId, clock);
}

export async function runReleaseHeldAnswers(
  db: Firestore,
  clock: () => number = Date.now
): Promise<{ checked: number; changed: number; failed: number }> {
  const due = await db
    .collection(SESSIONS)
    .where('answerHold.until', '<=', clock())
    .limit(MAX_SESSIONS_PER_RUN)
    .get();
  const out = { checked: 0, changed: 0, failed: 0 };
  for (const snap of due.docs) {
    try {
      out.changed += await settleSessionAnswers(db, snap.id, clock);
      out.checked++;
    } catch (err) {
      out.failed++;
      logger.error('[quizHeldAnswers] release failed', {
        sessionId: snap.id,
        err: safeErr(err),
      });
      const next = nextRunEndAt(snap.data(), clock());
      const retry = clock() + RETRY_LATER_MS;
      await snap.ref
        .update({
          answerHold: { until: next === null ? retry : Math.min(next, retry) },
        })
        .catch(() => undefined);
    }
  }
  if (due.size > 0) logger.info('[quizHeldAnswers] run', out);
  return out;
}

interface Side {
  exists: boolean;
  data: () => Doc | undefined;
}

const dataOf = (side: Side | undefined): Doc | undefined =>
  side?.exists ? side.data() : undefined;

const sidesOf = (event: { data?: unknown }) => {
  const change = event.data as { before?: Side; after?: Side } | undefined;
  return [dataOf(change?.before), dataOf(change?.after)] as const;
};

const tooOld = (time: string): boolean =>
  Date.now() - Date.parse(time) > MAX_EVENT_AGE_MS;

export const quizHeldAnswersSession = onDocumentWritten(
  {
    document: 'quiz_sessions/{sessionId}',
    memory: '512MiB',
    timeoutSeconds: 300,
    maxInstances: 10,
    retry: true,
  },
  async (event) => {
    if (tooOld(event.time)) return;
    const [before, after] = sidesOf(event);
    await handleHeldAnswersSession(
      admin.firestore(),
      event.params.sessionId,
      before,
      after
    );
  }
);
