// Run actions for one student (CASELOAD_REDESIGN.md C7 to C11): every write is gated on both flags and a live grant for that student.
import { HttpsError } from 'firebase-functions/v2/https';
import {
  FieldValue,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore';
import {
  SUPPORT_RUN_ACTIONS,
  SUPPORT_RUN_MAX_MINUTES,
  SUPPORT_STAFF_FEATURE_ID,
  SUPPORT_STAFF_LOG_COLLECTION,
  SUPPORT_STAFF_RUN_FEATURE_ID,
  STUDENT_VERSIONS_COLLECTION,
  schoolYearOf,
  type StudentVersionDoc,
  type SupportRunAction,
  type SupportRunKind,
  type SupportRunMark,
  type SupportStaffLogAction,
} from './shared.gen';
import { loadStaffGrants } from './grants';
import {
  RESPONSE_FIELDS,
  SESSION_COLLECTION,
  assignedInClass,
  cleanId,
  groupGrants,
  liveGroups,
  pick,
  plain,
  pointerKey,
  schoolYearStart,
  studentDoc,
  titleOf,
  toMillis,
  workRow,
  type CaseloadWorkRow,
  type ClassLive,
  type WorkDeps,
} from './caseload';
import { liveVersion, servedFor } from './studentVersions';
import { isPeriodFrozen } from '../quizSessionContent';
import {
  PAPER_SETTINGS_PATH,
  isPaperSheetsEnabled,
} from '../paperAnswerSheetsSettings';
import { quizAttemptDeadline } from '../quizTurnIn';
import { buildQuizFinalizeUpdate, sessionQuestionIds } from '../quizFinalize';
import { isForeignPointer } from '../pointerOwnership';
import {
  WRITING_CLOSE_GRACE_MS,
  resolveWritingCloseAt,
} from '../writingResponseState';
import { staffRunWriting } from '../writingResponses';
import {
  isWaitingForStart,
  readStartHold,
  recordStart,
  startHoldRef,
} from './startHold';

type Doc = Record<string, unknown>;

/** How long a Let in pass written with a Reopen lasts. */
export const RUN_PASS_MS = 30 * 60_000;

export interface RunCaller {
  uid: string;
  email: string;
  /** Display name for the C10 marker; falls back to the email's local part. */
  name: string;
}

export interface RunDeps {
  now: number;
  classLive: ClassLive;
  studentUid: (sourcedId: string) => string;
  /** A `global_permissions` gate for this caller, re-read on every call (C24). */
  featureOn: (featureId: string) => Promise<boolean>;
  /** The student's extended-time multiplier from their pointer. */
  timeMultiplier: (session: Doc, studentUid: string) => Promise<unknown>;
}

export interface RunInput {
  teacherUid: string;
  rosterId: string;
  kind: SupportRunKind;
  sessionId: string;
  studentSourcedId: string;
}

const RUN_KINDS: readonly SupportRunKind[] = ['quiz', 'writing'];

export function parseRunInput(raw: unknown): RunInput {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Doc;
  const teacherUid = cleanId(r.teacherUid);
  const rosterId = cleanId(r.rosterId);
  const sessionId = cleanId(r.sessionId);
  const studentSourcedId = cleanId(r.studentSourcedId);
  const kind = RUN_KINDS.find((k) => k === r.kind);
  if (!teacherUid || !rosterId || !sessionId || !studentSourcedId || !kind)
    throw new HttpsError('invalid-argument', 'Invalid request.');
  return { teacherUid, rosterId, kind, sessionId, studentSourcedId };
}

export function parseRunMinutes(raw: unknown): number {
  const n = (raw as Doc | null)?.minutes;
  if (
    typeof n !== 'number' ||
    !Number.isInteger(n) ||
    n < 1 ||
    n > SUPPORT_RUN_MAX_MINUTES
  )
    throw new HttpsError('invalid-argument', 'Invalid minutes.');
  return n;
}

const denied = () =>
  new HttpsError('permission-denied', 'Not attached to this student.');
const refuse = (reason: string) =>
  new HttpsError('failed-precondition', 'Cannot do that now.', { reason });

export interface RunTarget {
  input: RunInput;
  sessionRef: DocumentReference;
  session: Doc;
  /** The student's pseudonymous uid. */
  uid: string;
  classlinkClassId: string;
  pointer: Doc | undefined;
}

/** Both flags, then a live grant for exactly this student in this teacher's Class, then that the work was given to them. */
export async function resolveRunTarget(
  db: Firestore,
  caller: RunCaller,
  input: RunInput,
  deps: RunDeps
): Promise<RunTarget> {
  for (const id of [SUPPORT_STAFF_FEATURE_ID, SUPPORT_STAFF_RUN_FEATURE_ID]) {
    if (!(await deps.featureOn(id)))
      throw new HttpsError('permission-denied', 'Run controls are not on.');
  }
  const grants = (await loadStaffGrants(db, caller.email, deps.now)).filter(
    (g) =>
      g.teacherUid === input.teacherUid &&
      g.rosterId === input.rosterId &&
      g.studentSourcedId === input.studentSourcedId
  );
  const groups = await liveGroups(groupGrants(grants), deps.classLive);
  if (groups.length === 0) throw denied();

  const sessionRef = db
    .collection(SESSION_COLLECTION[input.kind])
    .doc(input.sessionId);
  const session = (await sessionRef.get()).data();
  if (!session || session.teacherUid !== input.teacherUid) throw denied();
  const createdAt = toMillis(session.createdAt) ?? toMillis(session.startedAt);
  if (createdAt !== null && createdAt < schoolYearStart(deps.now))
    throw denied();

  const uid = deps.studentUid(input.studentSourcedId);
  const pointer = (
    await db
      .collection('student_assignments')
      .doc(uid)
      .collection('items')
      .doc(pointerKey(input.kind, input.sessionId, session))
      .get()
  ).data();
  const group = groups.find((g) =>
    assignedInClass(input.kind, input.sessionId, session, pointer, g)
  );
  if (!group) throw denied();
  return {
    input,
    sessionRef,
    session,
    uid,
    classlinkClassId: group.classlinkClassId,
    pointer:
      pointer &&
      !isForeignPointer(pointer, {
        sessionId: input.sessionId,
        teacherUid: input.teacherUid,
      })
        ? pointer
        : undefined,
  };
}

const markOf = (
  action: SupportRunAction,
  caller: RunCaller,
  now: number
): SupportRunMark => ({ action, at: now, byName: caller.name });

/** C21: one record entry per run action; ids and numbers only. */
async function writeLog(
  db: Firestore,
  caller: RunCaller,
  target: RunTarget,
  action: SupportStaffLogAction,
  now: number,
  extra: Record<string, number> = {}
): Promise<void> {
  await db
    .collection(SUPPORT_STAFF_LOG_COLLECTION)
    .doc()
    .set({
      action,
      actorEmail: caller.email,
      at: now,
      staffEmail: caller.email,
      teacherUid: target.input.teacherUid,
      classlinkClassId: target.classlinkClassId,
      studentSourcedId: target.input.studentSourcedId,
      detail: {
        kind: target.input.kind,
        sessionId: target.input.sessionId,
        ...extra,
      },
      schoolYear: schoolYearOf(now),
    });
}

/** A Let in pass for this one student when their Class is not open; the Class's own state is never changed (C8). */
async function letInIfHeld(
  target: RunTarget,
  classId: unknown,
  now: number
): Promise<void> {
  if (!isPeriodFrozen(target.session, { studentUid: target.uid, classId }, now))
    return;
  const until = now + RUN_PASS_MS;
  await target.sessionRef.set(
    {
      studentAccess: { [target.uid]: until },
      studentAccessFrom: { [target.uid]: FieldValue.delete() },
      // When the pass began, so a quiz's time limit runs through it (utils/quizTimeLimit.ts studentPassWindow).
      ...(target.input.kind === 'quiz'
        ? { studentLetIn: { [target.uid]: { at: now, until } } }
        : {}),
    },
    { merge: true }
  );
}

const quizResponseRef = (target: RunTarget, key: string) =>
  target.sessionRef.collection('responses').doc(key);

const isLocked = (session: Doc, r: Doc): boolean => {
  const limit = session.attemptLimit;
  return (
    r.unlocked !== true &&
    r.status === 'completed' &&
    typeof limit === 'number' &&
    limit > 0 &&
    (typeof r.completedAttempts === 'number' ? r.completedAttempts : 0) +
      (typeof r.discardedAttempts === 'number' ? r.discardedAttempts : 0) >=
      limit
  );
};

/** What the owner's Reopen and Unlock attempt write (hooks/useQuizSession.ts unlockOrReopen), for one student. */
async function reopenQuiz(
  db: Firestore,
  target: RunTarget,
  mark: SupportRunMark,
  deps: RunDeps,
  reopen: boolean
): Promise<void> {
  if (target.session.status === 'ended') throw refuse('ended');
  const found = await studentDoc(
    db,
    'quiz',
    target.input.sessionId,
    target.uid
  );
  if (!found || found.data.status !== 'completed')
    throw refuse('not-submitted');
  const ref = quizResponseRef(target, found.id);
  const ledgerRef = db
    .collection('quiz_attempt_ledger')
    .doc(`${target.input.sessionId}__${target.uid}`);
  const multiplier = await deps.timeMultiplier(target.session, target.uid);
  await db.runTransaction(async (tx) => {
    const r = (await tx.get(ref)).data();
    if (!r || r.status !== 'completed') throw refuse('not-submitted');
    const ledger = await tx.get(ledgerRef);
    const deadline = quizAttemptDeadline(
      target.session,
      r,
      multiplier,
      deps.now
    );
    const clockRanOut =
      r.timeUp === true || (deadline !== null && deps.now >= deadline);
    const attempts =
      typeof r.completedAttempts === 'number' ? r.completedAttempts : 0;
    const counted = (r.countedChoices ?? null) as Doc | null;
    const revived = new Set(
      counted && counted.attempt === attempts && Array.isArray(counted.revived)
        ? (counted.revived as unknown[])
        : []
    );
    // A reopened attempt never carries the published verdicts, and revived picks go back to passed.
    const answers = (Array.isArray(r.answers) ? (r.answers as Doc[]) : []).map(
      (a) => {
        const rest = { ...a };
        delete rest.isCorrect;
        delete rest.earnedPoints;
        delete rest.possiblePoints;
        delete rest.rightPicks;
        return revived.has(a.questionId)
          ? { ...rest, unresponded: 'passed' }
          : rest;
      }
    );
    tx.update(ref, {
      status: 'in-progress',
      submittedAt: null,
      score: null,
      completedAttempts: Math.max(0, attempts - 1),
      scoredOnSubmitAttempt: FieldValue.delete(),
      countedChoices: FieldValue.delete(),
      answers,
      revealedAnswers: FieldValue.delete(),
      revealedRubricExamples: FieldValue.delete(),
      revealedExplanations: FieldValue.delete(),
      revealedRubrics: FieldValue.delete(),
      'resultsOverride.revealedAnswers': FieldValue.delete(),
      'resultsOverride.revealedRubricExamples': FieldValue.delete(),
      'resultsOverride.revealedExplanations': FieldValue.delete(),
      'resultsOverride.revealedRubrics': FieldValue.delete(),
      unlocked: true,
      unlockedAt: deps.now,
      unlockKind: reopen ? 'reopen' : FieldValue.delete(),
      ...(clockRanOut
        ? {
            timeUp: FieldValue.delete(),
            attemptStartedAt: FieldValue.serverTimestamp(),
            supportRun: FieldValue.delete(),
          }
        : {}),
      lastWriteAt: FieldValue.serverTimestamp(),
      supportAction: mark,
    });
    if (ledger.exists) {
      const n: unknown = ledger.get('completedAttempts');
      tx.update(ledgerRef, {
        completedAttempts: Math.max(0, (typeof n === 'number' ? n : 0) - 1),
      });
    }
  });
  await letInIfHeld(target, found.data.classId, deps.now);
}

async function openQuizResponse(
  db: Firestore,
  target: RunTarget
): Promise<{ ref: DocumentReference; classId: unknown }> {
  const found = await studentDoc(
    db,
    'quiz',
    target.input.sessionId,
    target.uid
  );
  if (!found) throw refuse('not-started');
  if (found.data.status === 'completed') throw refuse('submitted');
  return {
    ref: quizResponseRef(target, found.id),
    classId: found.data.classId,
  };
}

async function runQuiz(
  db: Firestore,
  target: RunTarget,
  action: SupportRunAction,
  mark: SupportRunMark,
  minutes: number,
  deps: RunDeps
): Promise<void> {
  const now = deps.now;
  if (action === 'reopen' || action === 'unlock')
    return reopenQuiz(db, target, mark, deps, action === 'reopen');
  if (action === 'start') {
    // C25: the student has no response yet, so there is no row to stamp.
    await recordStart(
      db,
      target.uid,
      target.input.sessionId,
      target.session,
      target.classlinkClassId,
      now
    );
    return;
  }
  const { ref } = await openQuizResponse(db, target);
  await db.runTransaction(async (tx) => {
    const r = (await tx.get(ref)).data();
    if (!r || r.status === 'completed') throw refuse('submitted');
    const run = (r.supportRun ?? {}) as Doc;
    const heldAt = typeof run.pausedAt === 'number' ? run.pausedAt : null;
    const extraMs = typeof run.extraMs === 'number' ? run.extraMs : 0;
    if (action === 'pause') {
      if (heldAt !== null) throw refuse('no-change');
      tx.update(ref, {
        supportRun: { extraMs, pausedAt: now },
        supportAction: mark,
      });
      return;
    }
    if (action === 'resume') {
      if (heldAt === null) throw refuse('no-change');
      tx.update(ref, {
        // The held time goes back on the clock.
        supportRun: { extraMs: extraMs + Math.max(0, now - heldAt) },
        supportAction: mark,
        lastWriteAt: FieldValue.serverTimestamp(),
      });
      return;
    }
    if (action === 'add-time') {
      if (
        typeof target.session.timeLimitMinutes !== 'number' ||
        target.session.timeLimitMinutes <= 0
      )
        throw refuse('not-timed');
      tx.update(ref, {
        supportRun: {
          ...(heldAt !== null ? { pausedAt: heldAt } : {}),
          extraMs: extraMs + minutes * 60_000,
        },
        supportAction: mark,
      });
      return;
    }
    // End: what the owner's Submit for student writes (functions/src/quizFinalize.ts).
    const update = buildQuizFinalizeUpdate(
      r,
      {
        questionIds: sessionQuestionIds(target.session.publicQuestions),
        completenessModel:
          typeof target.session.completenessModel === 'number'
            ? target.session.completenessModel
            : 0,
      },
      now
    );
    if (!update) throw refuse('submitted');
    tx.update(ref, {
      ...update,
      supportRun: FieldValue.delete(),
      supportAction: mark,
    });
  });
}

async function runWriting(
  db: Firestore,
  target: RunTarget,
  action: SupportRunAction,
  mark: SupportRunMark,
  minutes: number,
  deps: RunDeps
): Promise<void> {
  const now = deps.now;
  if (
    action === 'unlock' ||
    action === 'pause' ||
    action === 'resume' ||
    action === 'start'
  )
    throw new HttpsError('invalid-argument', 'Not offered for Writing.');
  if (action === 'reopen') {
    if (target.session.status === 'ended') throw refuse('ended');
    const closeAt = resolveWritingCloseAt(
      target.session,
      target.pointer?.closeAt
    );
    if (closeAt !== null && now > closeAt + WRITING_CLOSE_GRACE_MS)
      throw refuse('closed');
  }
  await staffRunWriting(
    db,
    target.input.sessionId,
    target.uid,
    action === 'add-time'
      ? { type: 'add-time', ms: minutes * 60_000 }
      : { type: action },
    { ...mark },
    now
  );
  if (action === 'reopen') {
    const r = (
      await target.sessionRef.collection('responses').doc(target.uid).get()
    ).data();
    await letInIfHeld(target, r?.classId, now);
  }
}

/** One run action for one student, then its record entry. */
export async function handleRunAction(
  db: Firestore,
  caller: RunCaller,
  raw: unknown,
  action: SupportRunAction,
  deps: RunDeps
): Promise<{ ok: true }> {
  if (!SUPPORT_RUN_ACTIONS.includes(action))
    throw new HttpsError('invalid-argument', 'Invalid action.');
  const input = parseRunInput(raw);
  const minutes = action === 'add-time' ? parseRunMinutes(raw) : 0;
  const target = await resolveRunTarget(db, caller, input, deps);
  const mark = markOf(action, caller, deps.now);
  if (input.kind === 'quiz')
    await runQuiz(db, target, action, mark, minutes, deps);
  else await runWriting(db, target, action, mark, minutes, deps);
  await writeLog(
    db,
    caller,
    target,
    `run-${action}`,
    deps.now,
    action === 'add-time' ? { minutes } : {}
  );
  return { ok: true };
}

/** What the live view shows for one student; device signals and the join PIN stay on the server. */
const LIVE_FIELDS = [
  ...RESPONSE_FIELDS,
  'tabSwitchWarnings',
  'handRaisedAt',
  'unlocked',
  'timeUp',
  'supportRun',
  'supportAction',
] as const;

const WRITING_LIVE_FIELDS = [
  'status',
  'html',
  'summary',
  'startedAt',
  'deadlineAt',
  'turnedInAt',
  'turnedInBy',
  'returnedAt',
  'draftCount',
  'supportAction',
] as const;

export interface RunLiveResult {
  kind: SupportRunKind;
  title: string;
  row: CaseloadWorkRow;
  /** The teacher ended the assignment; Reopen is theirs. */
  ended: boolean;
  /** Quiz: the attempt is locked by its attempt limit. */
  locked: boolean;
  /** Quiz: Support staff are holding this attempt. */
  paused: boolean;
  /** Quiz (C25): the student can't begin until an adult presses Start. */
  waitingForStart: boolean;
  /** The work has a time limit, so Add time applies. */
  timed: boolean;
  /** Epoch ms the clock runs out; null with no limit or while held. */
  deadline: number | null;
  handRaised: boolean;
  tabWarnings: number;
  /** Quiz: the response for the shared answer view. Writing: the piece as saved. */
  response: Doc | null;
  /** Quiz: the questions frozen at assign time, sent once when asked for. */
  questions: unknown[] | null;
}

export type RunLiveDeps = RunDeps & Pick<WorkDeps, 'quizQuestions' | 'scorer'>;

/** C11: one student's row, polled while the work is open (the fallback in "Live view"). */
export async function handleRunLive(
  db: Firestore,
  caller: RunCaller,
  raw: unknown,
  deps: RunLiveDeps
): Promise<RunLiveResult> {
  const input = parseRunInput(raw);
  const target = await resolveRunTarget(db, caller, input, deps);
  const { session, uid } = target;
  const found = await studentDoc(db, input.kind, input.sessionId, uid);
  const row = workRow(
    input.studentSourcedId,
    uid,
    found,
    found ? await deps.scorer(input.kind, input.sessionId) : null
  );
  const r = found?.data ?? {};
  const state = await runLiveState(
    db,
    input.kind,
    input.sessionId,
    session,
    uid,
    found,
    deps
  );
  const base = {
    kind: input.kind,
    title: titleOf(input.kind, session),
    row,
    ended: session.status === 'ended',
    ...state,
  };
  if (input.kind === 'writing')
    return {
      ...base,
      tabWarnings: 0,
      response: found ? (plain(pick(r, WRITING_LIVE_FIELDS)) as Doc) : null,
      questions: null,
    };
  const wantsQuestions = (raw as Doc | null)?.withQuestions === true;
  return {
    ...base,
    tabWarnings:
      typeof r.tabSwitchWarnings === 'number' ? r.tabSwitchWarnings : 0,
    response: found ? (plain(pick(r, LIVE_FIELDS)) as Doc) : null,
    questions: wantsQuestions
      ? keyFor(
          await deps.quizQuestions(input.teacherUid, input.sessionId, session),
          row.status === 'done',
          r
        )
      : null,
  };
}

export type RunLiveState = Pick<
  RunLiveResult,
  'locked' | 'paused' | 'waitingForStart' | 'timed' | 'deadline' | 'handRaised'
>;

/** The clock, hold and hand of one student's attempt; the live view and the Caseload overview share it. */
export async function runLiveState(
  db: Firestore,
  kind: SupportRunKind,
  sessionId: string,
  session: Doc,
  uid: string,
  found: { data: Doc } | null,
  deps: Pick<RunDeps, 'now' | 'timeMultiplier'>,
  /** The student's start hold doc, when the caller already read it. */
  holdData?: unknown
): Promise<RunLiveState> {
  const r = found?.data ?? {};
  if (kind === 'writing')
    return {
      locked: false,
      paused: false,
      waitingForStart: false,
      timed: typeof r.deadlineAt === 'number',
      deadline: typeof r.deadlineAt === 'number' ? r.deadlineAt : null,
      handRaised: false,
    };
  const timed =
    typeof session.timeLimitMinutes === 'number' &&
    session.timeLimitMinutes > 0;
  return {
    locked: isLocked(session, r),
    paused: typeof (r.supportRun as Doc | undefined)?.pausedAt === 'number',
    waitingForStart:
      !found &&
      isWaitingForStart(
        readStartHold(
          holdData !== undefined
            ? holdData
            : (await startHoldRef(db, uid).get()).data(),
          deps.now
        ),
        session,
        sessionId
      ),
    timed,
    deadline:
      found && timed && r.status !== 'completed'
        ? quizAttemptDeadline(
            session,
            r,
            await deps.timeMultiplier(session, uid)
          )
        : null,
    handRaised: r.handRaisedAt != null,
  };
}

/** Before Submit, the key covers only the questions this student has answered. */
function keyFor(
  questions: unknown[] | null,
  done: boolean,
  r: Doc
): unknown[] | null {
  if (done || !Array.isArray(questions)) return questions;
  const answered = new Set(
    (Array.isArray(r.answers) ? (r.answers as Doc[]) : []).map(
      (a) => a?.questionId
    )
  );
  return questions.filter((q) => answered.has((q as Doc | null)?.id));
}

/** The student's row in the teacher's class list, which a printed seat names. */
export interface PaperCopySeat {
  rosterId: string;
  studentId: string;
  firstName: string;
  lastName: string;
}

/** Reads the student's row from the teacher's Drive class list; null when it can't be read. */
export type RosterRowLookup = (
  teacherUid: string,
  rosterId: string,
  studentSourcedId: string
) => Promise<PaperCopySeat | null>;

export interface PaperCopyResult {
  title: string;
  /** The quiz the printed stack is for, which the save checks. */
  quizId: string;
  /** The teacher's class name, as their own print names the class. */
  className: string;
  /** The student-safe questions (no key), cut to this student's subset. */
  questions: unknown[];
  stimuli: unknown[];
  /** The student's own settings: hidden choices, modified wording, supports and subset. */
  override: Doc;
  /** S16: this student's Student versions, with no author. */
  studentVersions: Doc;
  /** The roster row the printed sheet seats, so the teacher's scan import reads it. */
  seat: PaperCopySeat;
}

type PaperCopyDeps = RunDeps & {
  /** The session with its student-facing questions loaded. */
  sessionContent: (ref: DocumentReference, session: Doc) => Promise<Doc>;
  rosterRow: RosterRowLookup;
};

/** The paper rollout switch, then the student's row in the teacher's class list. */
async function seatFor(
  db: Firestore,
  target: RunTarget,
  deps: Pick<PaperCopyDeps, 'rosterRow'>
): Promise<PaperCopySeat> {
  if (!isPaperSheetsEnabled(await db.doc(PAPER_SETTINGS_PATH).get()))
    throw refuse('paper-off');
  const { teacherUid, rosterId, studentSourcedId } = target.input;
  const seat = await deps.rosterRow(teacherUid, rosterId, studentSourcedId);
  if (!seat || seat.rosterId !== rosterId) throw refuse('no-roster-row');
  return seat;
}

/** C7: the print context for one student's paper copy, from the copy students are served (never the key). */
export async function handlePaperCopy(
  db: Firestore,
  caller: RunCaller,
  raw: unknown,
  deps: PaperCopyDeps
): Promise<PaperCopyResult> {
  const input = parseRunInput(raw);
  if (input.kind !== 'quiz')
    throw new HttpsError('invalid-argument', 'Paper copies are for quizzes.');
  const target = await resolveRunTarget(db, caller, input, deps);
  const seat = await seatFor(db, target, deps);
  const full = await deps.sessionContent(target.sessionRef, target.session);
  const all = Array.isArray(full.publicQuestions)
    ? (full.publicQuestions as Doc[])
    : [];
  const override = (target.pointer?.override ?? {}) as Doc;
  const subset = Array.isArray(override.questionIds)
    ? new Set(override.questionIds as unknown[])
    : null;
  const quizId =
    typeof target.session.quizId === 'string' ? target.session.quizId : '';
  const versions = quizId
    ? (
        await db
          .collection(STUDENT_VERSIONS_COLLECTION)
          .where('teacherUid', '==', input.teacherUid)
          .where('quizId', '==', quizId)
          .get()
      ).docs
        .map((d) => liveVersion(d.data(), deps.now))
        .filter((v): v is StudentVersionDoc => v !== null)
    : [];
  const roster = (
    await db.doc(`users/${input.teacherUid}/rosters/${input.rosterId}`).get()
  ).data();
  return {
    title: titleOf('quiz', target.session),
    quizId,
    className: typeof roster?.name === 'string' ? roster.name : '',
    questions: subset ? all.filter((q) => subset.has(q.id)) : all,
    stimuli: Array.isArray(full.stimuli) ? (full.stimuli as unknown[]) : [],
    override: pick(override, [
      'hiddenOptionIdsByQuestion',
      'modifiedQuestions',
      'supports',
      'questionIds',
    ]),
    studentVersions: servedFor(versions, input.studentSourcedId),
    seat,
  };
}

const PAPER_BATCH_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_PAPER_BATCH_BYTES = 400_000;
const MAX_STAFF_SPARES = 20;
/** Fields only the teacher's own tools or a PLC teammate's print set; a staff copy never carries them. */
const STAFF_BATCH_FORBIDDEN = [
  'keySheetSeat',
  'keySheetSeats',
  'pendingQuizCopy',
  'pendingReview',
  'printedByUid',
  'printedByName',
  'printedAt',
];

const isDoc = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Only this student's seat, on this quiz, as one named student copy. */
function checkStaffBatch(
  batch: Doc,
  quizId: string,
  seat: PaperCopySeat
): string {
  const bad = () =>
    new HttpsError('invalid-argument', 'This copy could not be saved.');
  const id = batch.id;
  if (typeof id !== 'string' || !PAPER_BATCH_ID.test(id)) throw bad();
  if (!quizId || batch.quizId !== quizId) throw bad();
  if (
    !Array.isArray(batch.rosterIds) ||
    batch.rosterIds.length !== 1 ||
    batch.rosterIds[0] !== seat.rosterId
  )
    throw bad();
  const seats = isDoc(batch.seats) ? Object.values(batch.seats) : [];
  if (
    seats.length !== 1 ||
    !isDoc(seats[0]) ||
    Object.keys(seats[0]).length !== 2 ||
    seats[0].rosterId !== seat.rosterId ||
    seats[0].studentId !== seat.studentId
  )
    throw bad();
  // Blank spare sheets stay allowed, as on the teacher's own student copy.
  if (
    !Array.isArray(batch.spareSeats) ||
    batch.spareSeats.length > MAX_STAFF_SPARES ||
    !batch.spareSeats.every((n) => Number.isInteger(n))
  )
    throw bad();
  if (STAFF_BATCH_FORBIDDEN.some((k) => k in batch)) throw bad();
  if (!isDoc(batch.printedGroup) || batch.printedGroup.single !== true)
    throw bad();
  if (JSON.stringify(batch).length > MAX_PAPER_BATCH_BYTES) throw bad();
  return id;
}

/** Saves a printed student copy to the teacher's stacks and links it to the assignment, as the teacher's own print does. */
export async function handleSavePaperCopyBatch(
  db: Firestore,
  caller: RunCaller,
  raw: unknown,
  deps: RunDeps & { rosterRow: RosterRowLookup }
): Promise<{ ok: true }> {
  const input = parseRunInput(raw);
  if (input.kind !== 'quiz')
    throw new HttpsError('invalid-argument', 'Paper copies are for quizzes.');
  const batch = (raw as Doc | null)?.batch;
  if (!isDoc(batch))
    throw new HttpsError('invalid-argument', 'Invalid request.');
  const target = await resolveRunTarget(db, caller, input, deps);
  const seat = await seatFor(db, target, deps);
  const quizId =
    typeof target.session.quizId === 'string' ? target.session.quizId : '';
  const batchId = checkStaffBatch(batch, quizId, seat);
  const assignmentId =
    typeof target.session.assignmentId === 'string' &&
    target.session.assignmentId
      ? target.session.assignmentId
      : input.sessionId;
  const assignmentRef = db.doc(
    `users/${input.teacherUid}/quiz_assignments/${assignmentId}`
  );
  const batchRef = db.doc(`users/${input.teacherUid}/paper_batches/${batchId}`);
  await db.runTransaction(async (tx) => {
    const assignment = await tx.get(assignmentRef);
    if (!assignment.exists) throw refuse('no-assignment');
    const linked: unknown = assignment.get('paperCopyBatchIds');
    const ids = Array.isArray(linked)
      ? linked.filter((x): x is string => typeof x === 'string')
      : [];
    tx.create(batchRef, { ...batch, createdAt: deps.now });
    tx.update(assignmentRef, {
      paperCopyBatchIds: [...ids.filter((x) => x !== batchId), batchId],
      updatedAt: deps.now,
    });
  });
  await writeLog(db, caller, target, 'run-paper-copy', deps.now);
  return { ok: true };
}
