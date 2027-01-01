import { HttpsError } from 'firebase-functions/v2/https';
import {
  FieldPath,
  FieldValue,
  type DocumentReference,
  type Firestore,
  type Transaction,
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
  namedSupportMark,
  type SupportActors,
  type SupportRunMark,
  type SupportStaffLogAction,
} from '../shared/supportStaff';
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
  questionOrderOf,
  schoolYearStart,
  sessionClassIdsIn,
  studentDoc,
  gradedStudentDoc,
  titleOf,
  toMillis,
  workRow,
  type CaseloadQuestionOrder,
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
import { readsStudentTimeDocs } from '../shared/studentTimeDocs';
import { setStudentTimeDocs, withQuizStudentTimes } from '../quizStudentTimes';
import { quizAttemptDeadline } from '../quizTurnIn';
import { buildQuizFinalizeUpdate, sessionQuestionIds } from '../quizFinalize';
import { isForeignPointer } from '../shared/pointerOwnership';
import {
  WRITING_CLOSE_GRACE_MS,
  resolveWritingCloseAt,
} from '../shared/writingResponseState';
import { staffRunWriting } from '../writingResponses';
import {
  isWaitingForStart,
  readStartHold,
  recordStart,
  sessionIssuerOrg,
  startHoldRef,
} from './startHold';
import { checkStaffBatch } from './paperCopyBatch';
import { teacherIssuerOrgs } from '../issuerClassId';
import { quizGradeRef } from '../quizGradeDocs';
import { ASSIGNMENT_COLLECTION_BY_KIND } from '../studentAssignmentTargets';
import { isRecord as isDoc } from '../utils/guards';
import { refuse } from './refuse';

type Doc = Record<string, unknown>;

export const RUN_PASS_MS = 30 * 60_000;

export interface RunCaller {
  uid: string;
  email: string;
  name: string;
}

export interface RunDeps {
  now: number;
  classLive: ClassLive;
  studentUid: (sourcedId: string) => string;
  featureOn: (featureId: string) => Promise<boolean>;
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

export interface RunTarget {
  input: RunInput;
  sessionRef: DocumentReference;
  session: Doc;
  uid: string;
  classlinkClassId: string;
  issuerOrgId: string | null;
  pointer: Doc | undefined;
}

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
  const stored = (await sessionRef.get()).data();
  if (!stored || stored.teacherUid !== input.teacherUid) throw denied();
  const createdAt = toMillis(stored.createdAt) ?? toMillis(stored.startedAt);
  if (createdAt !== null && createdAt < schoolYearStart(deps.now))
    throw denied();

  const uid = deps.studentUid(input.studentSourcedId);
  const session = await withQuizStudentTimes(
    sessionRef,
    stored,
    undefined,
    uid
  );
  const pointer = (
    await db
      .collection('student_assignments')
      .doc(uid)
      .collection('items')
      .doc(pointerKey(input.kind, input.sessionId, session))
      .get()
  ).data();
  const issuerOrgId = await teacherIssuerOrgs(db)(
    input.teacherUid,
    sessionClassIdsIn(session, pointer)
  );
  const group = groups.find((g) =>
    assignedInClass(
      input.kind,
      input.sessionId,
      session,
      pointer,
      g,
      issuerOrgId
    )
  );
  if (!group) throw denied();
  return {
    input,
    sessionRef,
    session,
    uid,
    classlinkClassId: group.classlinkClassId,
    issuerOrgId,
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

const ACTORS_FIELD = 'supportActors';

const teacherRecordRef = (db: Firestore, target: RunTarget) => {
  const own = target.session.assignmentId;
  const { kind, sessionId, teacherUid } = target.input;
  return db
    .collection('users')
    .doc(teacherUid)
    .collection(ASSIGNMENT_COLLECTION_BY_KIND[kind])
    .doc(kind === 'quiz' && typeof own === 'string' && own ? own : sessionId);
};

type RunRecord = (tx: Transaction) => Promise<() => void>;

function runRecord(
  db: Firestore,
  caller: RunCaller,
  target: RunTarget,
  mark: SupportRunMark,
  minutes: number
): RunRecord {
  const teacherRef = teacherRecordRef(db, target);
  const logRef = db.collection(SUPPORT_STAFF_LOG_COLLECTION).doc();
  return async (tx) => {
    const named = (await tx.get(teacherRef)).exists;
    return () => {
      if (named)
        tx.set(
          teacherRef,
          {
            [ACTORS_FIELD]: {
              [target.uid]: { at: mark.at, name: caller.name },
            },
          },
          { mergeFields: [new FieldPath(ACTORS_FIELD, target.uid)] }
        );
      tx.set(
        logRef,
        logEntry(
          caller,
          target,
          `run-${mark.action}`,
          mark.at,
          mark.action === 'add-time' ? { minutes } : {}
        )
      );
    };
  };
}

const readActor = async (db: Firestore, target: RunTarget) =>
  (
    (await teacherRecordRef(db, target).get()).get(ACTORS_FIELD) as
      SupportActors | undefined
  )?.[target.uid];

const logEntry = (
  caller: RunCaller,
  target: RunTarget,
  action: SupportStaffLogAction,
  now: number,
  extra: Record<string, number> = {}
): Doc => ({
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

async function writeLog(
  db: Firestore,
  caller: RunCaller,
  target: RunTarget,
  action: SupportStaffLogAction,
  now: number
): Promise<void> {
  await db
    .collection(SUPPORT_STAFF_LOG_COLLECTION)
    .doc()
    .set(logEntry(caller, target, action, now));
}

async function letInIfHeld(
  db: Firestore,
  target: RunTarget,
  classId: unknown,
  now: number
): Promise<void> {
  if (!isPeriodFrozen(target.session, { studentUid: target.uid, classId }, now))
    return;
  const until = now + RUN_PASS_MS;
  const batch = db.batch();
  if (!readsStudentTimeDocs(target.session))
    batch.set(
      target.sessionRef,
      {
        studentAccess: { [target.uid]: until },
        studentAccessFrom: { [target.uid]: FieldValue.delete() },
        ...(target.input.kind === 'quiz'
          ? { studentLetIn: { [target.uid]: { at: now, until } } }
          : {}),
      },
      { merge: true }
    );
  if (target.input.kind === 'quiz')
    setStudentTimeDocs(batch, target.sessionRef, {
      [target.uid]: {
        studentAccess: until,
        studentAccessFrom: FieldValue.delete(),
        studentLetIn: { at: now, until },
      },
    });
  await batch.commit();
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

async function reopenQuiz(
  db: Firestore,
  target: RunTarget,
  mark: SupportRunMark,
  record: RunRecord,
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
    const saveRecord = await record(tx);
    const deadline = quizAttemptDeadline(
      target.session,
      r,
      multiplier,
      deps.now
    );
    const run = (r.supportRun ?? {}) as Doc;
    const heldTime =
      (typeof run.extraMs === 'number' && run.extraMs > 0) ||
      typeof run.pausedAt === 'number';
    const restartClock =
      heldTime ||
      r.timeUp === true ||
      (deadline !== null && deps.now >= deadline);
    const attempts =
      typeof r.completedAttempts === 'number' ? r.completedAttempts : 0;
    const counted = (r.countedChoices ?? null) as Doc | null;
    const revived = new Set(
      counted && counted.attempt === attempts && Array.isArray(counted.revived)
        ? (counted.revived as unknown[])
        : []
    );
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
      ...(reopen
        ? { resultsOverride: FieldValue.delete() }
        : {
            'resultsOverride.revealedAnswers': FieldValue.delete(),
            'resultsOverride.revealedRubricExamples': FieldValue.delete(),
            'resultsOverride.revealedExplanations': FieldValue.delete(),
            'resultsOverride.revealedRubrics': FieldValue.delete(),
          }),
      unlocked: true,
      unlockedAt: deps.now,
      unlockKind: reopen ? 'reopen' : FieldValue.delete(),
      ...(restartClock
        ? {
            timeUp: FieldValue.delete(),
            attemptStartedAt: FieldValue.serverTimestamp(),
          }
        : {}),
      supportRun: FieldValue.delete(),
      lastWriteAt: FieldValue.serverTimestamp(),
      supportAction: mark,
    });
    tx.delete(quizGradeRef(target.sessionRef, found.id));
    if (ledger.exists) {
      const n: unknown = ledger.get('completedAttempts');
      tx.update(ledgerRef, {
        completedAttempts: Math.max(0, (typeof n === 'number' ? n : 0) - 1),
      });
    }
    saveRecord();
  });
  await letInIfHeld(db, target, found.data.classId, deps.now);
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
  record: RunRecord,
  minutes: number,
  deps: RunDeps
): Promise<void> {
  const now = deps.now;
  if (action === 'reopen' || action === 'unlock')
    return reopenQuiz(db, target, mark, record, deps, action === 'reopen');
  if (action === 'start') {
    await recordStart(
      db,
      target.uid,
      target.input.sessionId,
      target.session,
      target.classlinkClassId,
      now,
      target.issuerOrgId
    );
    return;
  }
  const { ref } = await openQuizResponse(db, target);
  await db.runTransaction(async (tx) => {
    const r = (await tx.get(ref)).data();
    if (!r || r.status === 'completed') throw refuse('submitted');
    const saveRecord = await record(tx);
    const run = (r.supportRun ?? {}) as Doc;
    const heldAt = typeof run.pausedAt === 'number' ? run.pausedAt : null;
    const extraMs = typeof run.extraMs === 'number' ? run.extraMs : 0;
    if (action === 'pause') {
      if (heldAt !== null) throw refuse('no-change');
      tx.update(ref, {
        supportRun: { extraMs, pausedAt: now },
        supportAction: mark,
      });
      saveRecord();
      return;
    }
    if (action === 'resume') {
      if (heldAt === null) throw refuse('no-change');
      tx.update(ref, {
        supportRun: { extraMs: extraMs + Math.max(0, now - heldAt) },
        supportAction: mark,
        lastWriteAt: FieldValue.serverTimestamp(),
      });
      saveRecord();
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
      saveRecord();
      return;
    }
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
    saveRecord();
  });
}

async function runWriting(
  db: Firestore,
  target: RunTarget,
  action: SupportRunAction,
  mark: SupportRunMark,
  record: RunRecord,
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
    now,
    record
  );
  if (action === 'reopen') {
    const r = (
      await target.sessionRef.collection('responses').doc(target.uid).get()
    ).data();
    await letInIfHeld(db, target, r?.classId, now);
  }
}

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
  const mark: SupportRunMark = { action, at: deps.now };
  const record = runRecord(db, caller, target, mark, minutes);
  if (input.kind === 'quiz')
    await runQuiz(db, target, action, mark, record, minutes, deps);
  else await runWriting(db, target, action, mark, record, minutes, deps);
  if (action === 'start')
    await writeLog(db, caller, target, 'run-start', deps.now);
  return { ok: true };
}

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
  ended: boolean;
  locked: boolean;
  paused: boolean;
  waitingForStart: boolean;
  timed: boolean;
  deadline: number | null;
  handRaised: boolean;
  tabWarnings: number;
  response: Doc | null;
  questions: unknown[] | null;
  questionOrder?: CaseloadQuestionOrder | null;
}

export type RunLiveDeps = RunDeps &
  Pick<WorkDeps, 'quizQuestions' | 'scorer' | 'sessionContent'>;

export async function handleRunLive(
  db: Firestore,
  caller: RunCaller,
  raw: unknown,
  deps: RunLiveDeps
): Promise<RunLiveResult> {
  const input = parseRunInput(raw);
  const target = await resolveRunTarget(db, caller, input, deps);
  const { session, uid } = target;
  const found = await gradedStudentDoc(db, input.kind, input.sessionId, uid);
  const row = workRow(
    input.studentSourcedId,
    uid,
    found,
    found ? await deps.scorer(input.kind, input.sessionId) : null
  );
  const r: Doc = { ...(found?.data ?? {}) };
  if (r.supportAction)
    r.supportAction = namedSupportMark(
      r.supportAction as SupportRunMark,
      await readActor(db, target)
    );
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
  const questions = wantsQuestions
    ? keyFor(
        await deps.quizQuestions(input.teacherUid, input.sessionId, session),
        row.status === 'done',
        r
      )
    : null;
  return {
    ...base,
    tabWarnings:
      typeof r.tabSwitchWarnings === 'number' ? r.tabSwitchWarnings : 0,
    response: found ? (plain(pick(r, LIVE_FIELDS)) as Doc) : null,
    questions,
    questionOrder:
      questions && deps.sessionContent
        ? questionOrderOf(await deps.sessionContent(target.sessionRef, session))
        : null,
  };
}

export type RunLiveState = Pick<
  RunLiveResult,
  'locked' | 'paused' | 'waitingForStart' | 'timed' | 'deadline' | 'handRaised'
>;

export async function runLiveState(
  db: Firestore,
  kind: SupportRunKind,
  sessionId: string,
  session: Doc,
  uid: string,
  found: { data: Doc } | null,
  deps: Pick<RunDeps, 'now' | 'timeMultiplier'>,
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
        sessionId,
        await sessionIssuerOrg(db, session)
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

export interface PaperCopySeat {
  rosterId: string;
  studentId: string;
  firstName: string;
  lastName: string;
}

export type RosterRowLookup = (
  teacherUid: string,
  rosterId: string,
  studentSourcedId: string
) => Promise<PaperCopySeat | null>;

export interface PaperCopyResult {
  title: string;
  quizId: string;
  className: string;
  questions: unknown[];
  stimuli: unknown[];
  override: Doc;
  studentVersions: Doc;
  seat: PaperCopySeat;
}

type PaperCopyDeps = RunDeps & {
  sessionContent: (ref: DocumentReference, session: Doc) => Promise<Doc>;
  rosterRow: RosterRowLookup;
};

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

async function servedPaperQuestions(
  target: RunTarget,
  deps: Pick<PaperCopyDeps, 'sessionContent'>
): Promise<{ full: Doc; questions: Doc[] }> {
  const full = await deps.sessionContent(target.sessionRef, target.session);
  const all = Array.isArray(full.publicQuestions)
    ? (full.publicQuestions as Doc[])
    : [];
  const override = (target.pointer?.override ?? {}) as Doc;
  const subset = Array.isArray(override.questionIds)
    ? new Set(override.questionIds as unknown[])
    : null;
  return {
    full,
    questions: subset ? all.filter((q) => subset.has(q.id)) : all,
  };
}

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
  const { full, questions } = await servedPaperQuestions(target, deps);
  const override = (target.pointer?.override ?? {}) as Doc;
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
    questions,
    stimuli: Array.isArray(full.stimuli) ? (full.stimuli as unknown[]) : [],
    override: pick(override, [
      'hiddenOptionIdsByQuestion',
      'modifiedQuestions',
      'modificationLevel',
      'supports',
      'questionIds',
    ]),
    studentVersions: servedFor(versions, input.studentSourcedId),
    seat,
  };
}

export async function handleSavePaperCopyBatch(
  db: Firestore,
  caller: RunCaller,
  raw: unknown,
  deps: PaperCopyDeps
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
  const { questions } = await servedPaperQuestions(target, deps);
  const batchId = checkStaffBatch(batch, {
    quizId,
    seat,
    questions,
    override: (target.pointer?.override ?? {}) as Doc,
  });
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
