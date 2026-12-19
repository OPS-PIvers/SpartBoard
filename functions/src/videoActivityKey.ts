import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { isPeriodFrozen, isStudentPaused } from './quizSessionContent';
import {
  dedupeById,
  gradeVaAnswer,
  hasEmbeddedKey,
  isVaShortAnswer,
  toVaPublicQuestion,
  vaAnswerRules,
  type VaKeyQuestion,
} from './videoActivityGrade';
import { assertViewAsAllowed } from './viewAsGuard';

const SESSIONS = 'video_activity_sessions';
const MAX_ID_LENGTH = 128;
const MAX_ANSWER_LENGTH = 2000;
const CLOSE_GRACE_MS = 120_000;
export const QUESTION_CLOSED_REASON = 'question-closed';

export interface CheckVideoActivityAnswerInput {
  sessionId: string;
  questionId: string;
  answer: string;
}

export interface CheckVideoActivityAnswerResult {
  isCorrect: boolean | null;
  correctAnswer: string;
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_ID_LENGTH &&
  !value.includes('/');

export function parseCheckVideoActivityAnswerInput(
  raw: unknown
): CheckVideoActivityAnswerInput {
  const data =
    typeof raw === 'object' && raw !== null
      ? (raw as Record<string, unknown>)
      : {};
  if (!isId(data.sessionId) || !isId(data.questionId))
    throw new HttpsError(
      'invalid-argument',
      'sessionId and questionId are required.'
    );
  if (typeof data.answer !== 'string' || data.answer.length > MAX_ANSWER_LENGTH)
    throw new HttpsError(
      'invalid-argument',
      'answer must be a string of at most 2000 characters.'
    );
  return {
    sessionId: data.sessionId,
    questionId: data.questionId,
    answer: data.answer,
  };
}

const keyRef = (db: admin.firestore.Firestore, sessionId: string) =>
  db.collection(SESSIONS).doc(sessionId).collection('key').doc('answers');

const keyQuestions = (raw: unknown): VaKeyQuestion[] =>
  Array.isArray(raw)
    ? raw.filter(
        (q): q is VaKeyQuestion =>
          typeof q === 'object' &&
          q !== null &&
          typeof (q as VaKeyQuestion).id === 'string'
      )
    : [];

export function isLiveQuestionOpen(
  session: Record<string, unknown>,
  questionId: string
): boolean {
  const live = session.live as
    { currentQuestionId?: unknown; questionPhase?: unknown } | undefined;
  return (
    live?.currentQuestionId === questionId &&
    live.questionPhase === 'open' &&
    (live as { answerRevealed?: unknown }).answerRevealed !== true
  );
}

export function allEarlierAnswered(
  questions: VaKeyQuestion[],
  target: VaKeyQuestion,
  rawAnswers: unknown
): boolean {
  const answered = new Set(
    Array.isArray(rawAnswers)
      ? rawAnswers
          .map((a: unknown) =>
            typeof a === 'object' && a !== null
              ? (a as { questionId?: unknown }).questionId
              : undefined
          )
          .filter((id): id is string => typeof id === 'string')
      : []
  );
  const at = target.timestamp ?? 0;
  return questions.every(
    (q) => q.id === target.id || (q.timestamp ?? 0) >= at || answered.has(q.id)
  );
}

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};

export const CHECKED_ANSWERS_FIELD = 'checkedAnswers';
const NO_VERDICT: CheckVideoActivityAnswerResult = {
  isCorrect: null,
  correctAnswer: '',
};

type AnswerEntry = {
  questionId?: unknown;
  answer?: unknown;
  isCorrect?: unknown;
};
const answerList = (data: Record<string, unknown>): AnswerEntry[] =>
  Array.isArray(data.answers) ? (data.answers as AnswerEntry[]) : [];
const attemptOf = (data: Record<string, unknown>): number =>
  typeof data.completedAttempts === 'number' ? data.completedAttempts : 0;

export function serverRecordedAnswer(
  data: Record<string, unknown>,
  questionId: string
): string | null {
  const rec = asRecord(asRecord(data[CHECKED_ANSWERS_FIELD])[questionId]);
  if (typeof rec.answer !== 'string' || rec.attempt !== attemptOf(data))
    return null;
  const first = answerList(data).find((a) => a?.questionId === questionId);
  return first?.answer === rec.answer ? rec.answer : null;
}

const sessionKeyQuestions = (
  keySnap: { exists: boolean; data: () => Record<string, unknown> | undefined },
  session: Record<string, unknown>
): VaKeyQuestion[] =>
  keySnap.exists
    ? keyQuestions(keySnap.data()?.questions)
    : hasEmbeddedKey(session.questions)
      ? keyQuestions(session.questions)
      : [];

export async function handleCheckVideoActivityAnswer(
  db: admin.firestore.Firestore,
  callerUid: string | null,
  rawInput: unknown,
  nowMs = Date.now(),
  pinLogin = false
): Promise<CheckVideoActivityAnswerResult> {
  if (!callerUid) throw new HttpsError('unauthenticated', 'Sign in required.');
  const input = parseCheckVideoActivityAnswerInput(rawInput);
  const sessionRef = db.collection(SESSIONS).doc(input.sessionId);
  const [sessionSnap, keySnap, responseSnap] = await Promise.all([
    sessionRef.get(),
    keyRef(db, input.sessionId).get(),
    sessionRef
      .collection('responses')
      .where('studentUid', '==', callerUid)
      .limit(2)
      .get(),
  ]);
  if (!sessionSnap.exists)
    throw new HttpsError('not-found', 'Activity not found.');
  const session = sessionSnap.data() ?? {};
  const isTeacher = session.teacherUid === callerUid;
  const isViewOnly = session.mode === 'view-only';
  if (responseSnap.empty && !isTeacher && !isViewOnly)
    throw new HttpsError('permission-denied', 'Join the activity first.');

  const questions = sessionKeyQuestions(keySnap, session);
  const question = questions.find((q) => q.id === input.questionId);
  if (!question)
    throw new HttpsError('not-found', 'Question not found in this activity.');
  const settings = (session.settings ?? {}) as {
    allowSkipping?: boolean;
    requireCorrectAnswer?: boolean;
  };
  const rules = vaAnswerRules(session.settings, session.sessionOptions);
  const responseDoc = responseSnap.docs[0];
  const isLive = session.sessionMode === 'teacher';
  const isStudent = !isTeacher && !isViewOnly && !!responseDoc;
  const freeIdentity = !isTeacher && responseDoc?.id !== callerUid;
  const untiedSeat =
    isStudent &&
    !isLive &&
    !rules.requireCorrectAnswer &&
    (freeIdentity || pinLogin || responseSnap.docs.length > 1);
  const withholdKey =
    (isLive && isStudent) || (!isTeacher && !rules.revealAnswer) || untiedSeat;
  const withholdResult =
    !isTeacher &&
    (isLive ||
      !rules.showResult ||
      (!rules.revealAnswer && freeIdentity) ||
      untiedSeat);
  const shortAnswer = isVaShortAnswer(question);
  if (shortAnswer && input.answer.trim().length === 0)
    throw new HttpsError('invalid-argument', 'Type an answer first.');
  const result = (answer: string): CheckVideoActivityAnswerResult => ({
    isCorrect:
      withholdResult || shortAnswer ? null : gradeVaAnswer(question, answer),
    correctAnswer:
      withholdKey || shortAnswer ? '' : (question.correctAnswer ?? ''),
  });
  if (!isStudent) return result(input.answer);
  if (isPeriodFrozen(session, responseDoc.data(), nowMs))
    throw new HttpsError(
      'failed-precondition',
      "Your class period isn't open right now."
    );
  if (
    isStudentPaused(session, callerUid, nowMs) ||
    isStudentPaused(session, responseDoc.id, nowMs)
  )
    throw new HttpsError('failed-precondition', 'Stopped for now.');
  const questionClosed = () =>
    new HttpsError('failed-precondition', 'Question closed.', {
      reason: QUESTION_CLOSED_REASON,
    });
  if (isLive && !isLiveQuestionOpen(session, question.id))
    throw questionClosed();
  if (
    !isLive &&
    settings.allowSkipping !== true &&
    !allEarlierAnswered(questions, question, responseDoc.data().answers)
  )
    throw new HttpsError(
      'failed-precondition',
      'Answer the earlier questions first.'
    );
  const closeAt: unknown = session.closeAt;
  const endedAt = typeof session.endedAt === 'number' ? session.endedAt : 0;
  const shut = (data: Record<string, unknown>) =>
    data.completedAt != null ||
    (data.unlocked !== true &&
      ((typeof closeAt === 'number' && nowMs > closeAt + CLOSE_GRACE_MS) ||
        (session.status === 'ended' && nowMs >= endedAt + CLOSE_GRACE_MS)));
  if (!isLive && rules.requireCorrectAnswer)
    return shut(responseDoc.data()) ? NO_VERDICT : result(input.answer);
  return db.runTransaction(async (tx) => {
    const [snap, liveSnap] = await Promise.all([
      tx.get(responseDoc.ref),
      isLive ? tx.get(sessionRef) : null,
    ]);
    const data = snap.data() ?? {};
    const recorded = serverRecordedAnswer(data, question.id);
    if (recorded !== null) return result(recorded);
    if (liveSnap && !isLiveQuestionOpen(liveSnap.data() ?? {}, question.id))
      throw questionClosed();
    const answers = answerList(data);
    if (answers.some((a) => a?.questionId === question.id) || shut(data))
      return NO_VERDICT;
    tx.update(responseDoc.ref, {
      answers: [
        ...answers,
        {
          questionId: question.id,
          answer: input.answer,
          answeredAt: nowMs,
          ...(withholdResult || shortAnswer
            ? {}
            : { isCorrect: gradeVaAnswer(question, input.answer) }),
        },
      ],
      [CHECKED_ANSWERS_FIELD]: {
        ...asRecord(data[CHECKED_ANSWERS_FIELD]),
        [question.id]: { answer: input.answer, attempt: attemptOf(data) },
      },
    });
    return result(input.answer);
  });
}

export async function stampRevealedVerdicts(
  db: admin.firestore.Firestore,
  sessionId: string,
  after: Record<string, unknown> | null,
  before: Record<string, unknown> | null = null
): Promise<number> {
  const live = asRecord(after?.live);
  const questionId = live.currentQuestionId;
  if (
    !after ||
    after.sessionMode !== 'teacher' ||
    live.answerRevealed !== true ||
    typeof questionId !== 'string'
  )
    return 0;
  const prev = asRecord(before?.live);
  if (prev.answerRevealed === true && prev.currentQuestionId === questionId)
    return 0;
  const [keySnap, responses] = await Promise.all([
    keyRef(db, sessionId).get(),
    db.collection(SESSIONS).doc(sessionId).collection('responses').get(),
  ]);
  const question = sessionKeyQuestions(keySnap, after).find(
    (q) => q.id === questionId
  );
  if (!question || isVaShortAnswer(question)) return 0;
  const pendingStamp = (data: Record<string, unknown>) => {
    const answers = [...answerList(data)];
    const i = answers.findIndex((a) => a?.questionId === questionId);
    if (i < 0) return null;
    const entry = answers[i];
    const isCorrect = gradeVaAnswer(
      question,
      typeof entry.answer === 'string' ? entry.answer : ''
    );
    if (entry.isCorrect === isCorrect) return null;
    answers[i] = { ...entry, isCorrect };
    return answers;
  };
  const stamped = await Promise.allSettled(
    responses.docs
      .filter((doc) => pendingStamp(doc.data() ?? {}) !== null)
      .map((doc) =>
        db.runTransaction(async (tx) => {
          const snap = await tx.get(doc.ref);
          const answers = pendingStamp(snap.data() ?? {});
          if (!answers) return false;
          tx.update(doc.ref, { answers });
          return true;
        })
      )
  );
  const failed = stamped.filter((r) => r.status === 'rejected').length;
  if (failed > 0)
    logger.error('stampRevealedVerdicts: responses left unstamped', {
      sessionId,
      failed,
    });
  return stamped.filter((r) => r.status === 'fulfilled' && r.value).length;
}

export const checkVideoActivityAnswerV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request);
    return handleCheckVideoActivityAnswer(
      admin.firestore(),
      request.auth?.uid ?? null,
      request.data,
      Date.now(),
      request.auth?.token.pinLogin === true
    );
  }
);

const stampMillis = (value: unknown): number | null =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { toMillis?: unknown }).toMillis === 'function'
    ? (value as { toMillis: () => number }).toMillis()
    : typeof value === 'number'
      ? value
      : null;

export async function scrubVideoActivitySessionKey(
  db: admin.firestore.Firestore,
  sessionId: string,
  after: Record<string, unknown> | null,
  before: Record<string, unknown> | null = null
): Promise<'deleted' | 'scrubbed' | 'clean' | 'deferred'> {
  if (!after) {
    await Promise.all([
      keyRef(db, sessionId).delete(),
      db
        .collection(SESSIONS)
        .doc(sessionId)
        .collection('content')
        .doc('questions')
        .delete(),
    ]);
    return 'deleted';
  }
  if (!hasEmbeddedKey(after.questions)) return 'clean';
  const requested = stampMillis(after.keyScrubRequestedAt);
  const backfillAsked =
    requested !== null &&
    requested !== stampMillis(before?.keyScrubRequestedAt);
  if (after.status === 'active' && !backfillAsked) return 'deferred';
  const questions = dedupeById(keyQuestions(after.questions));
  const batch = db.batch();
  batch.set(keyRef(db, sessionId), { questions });
  batch.update(db.collection(SESSIONS).doc(sessionId), {
    questions: [],
    publicQuestions: questions.map(toVaPublicQuestion),
  });
  await batch.commit();
  return 'scrubbed';
}

export const scrubVideoActivitySessionKeyV1 = onDocumentWritten(
  {
    document: `${SESSIONS}/{sessionId}`,
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    const { sessionId } = event.params;
    if (!event.data) return;
    const { after, before } = event.data;
    const afterData = after.exists ? (after.data() ?? {}) : null;
    const beforeData = before.exists ? (before.data() ?? {}) : null;
    const db = admin.firestore();
    const [scrub, stamp] = await Promise.allSettled([
      scrubVideoActivitySessionKey(db, sessionId, afterData, beforeData),
      stampRevealedVerdicts(db, sessionId, afterData, beforeData),
    ]);
    if (stamp.status === 'rejected')
      logger.error('stampRevealedVerdicts failed', {
        sessionId,
        error: String(stamp.reason),
      });
    if (scrub.status === 'rejected') throw scrub.reason;
    if (scrub.value === 'scrubbed')
      logger.info('scrubVideoActivitySessionKeyV1: moved embedded key', {
        sessionId,
      });
  }
);
