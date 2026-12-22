import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { loadSessionContext } from './gradebook/gradeIndex';
import { calcAttemptKey, withLevelCalcValues } from './quizCalculated';
import { gradeGroupAnswer, trustedPaperTranscript } from './plcAssessmentMath';
import { parseCompletedResponse } from './recomputePlcAssessments';
import { representativeAnswers } from './quizScoreOnSubmit';
import { QUIZ_ATTEMPTS_SUBCOLLECTION } from './quizAttemptHistory';
import { answerVerdict, type AnswerVerdictFields } from './quizAnswerVerdict';
import { passesClassGate, type MyAttemptsClaims } from './getMyQuizAttempts';
import {
  notChosenIds,
  notScoredIds,
  parseChooseSections,
  parseCountedChoices,
} from './quizSectionsChosen';
import { closedPartGates } from './quizResponseTotal';
import { assertViewAsAllowed } from './viewAsGuard';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

const MAX_ID_LENGTH = 128;

export interface PreviousAnswer extends AnswerVerdictFields {
  questionId: string;
  answer: string;
}

export interface PreviousAnswersResult {
  attempt?: number;
  answers: PreviousAnswer[];
}

const isId = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= MAX_ID_LENGTH &&
  !v.includes('/');

const asRecord = (v: unknown): Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Doc) : {};

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

export async function handleGetMyPreviousAnswers(
  deps: { db: Firestore },
  callerUid: string | null,
  raw: unknown,
  claims: MyAttemptsClaims = {}
): Promise<PreviousAnswersResult> {
  if (!callerUid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const data = asRecord(raw);
  if (!isId(data.sessionId) || !isId(data.responseKey))
    throw new HttpsError('invalid-argument', 'Missing quiz or response.');
  const responseKey: string = data.responseKey;
  const sessionRef = deps.db.collection('quiz_sessions').doc(data.sessionId);
  const responseRef = sessionRef.collection('responses').doc(responseKey);
  const [sessionSnap, responseSnap] = await Promise.all([
    sessionRef.get(),
    responseRef.get(),
  ]);
  const session = sessionSnap.data();
  const response = responseSnap.data();
  if (
    !session ||
    !response ||
    response.studentUid !== callerUid ||
    !passesClassGate(session, claims)
  )
    throw new HttpsError('permission-denied', 'Not your quiz.');
  const none: PreviousAnswersResult = { answers: [] };
  if (session.showPreviousAnswers !== true || session.sessionMode !== 'student')
    return none;
  if (typeof session.teacherUid !== 'string' || !session.teacherUid)
    return none;
  if (
    response.status === 'completed' ||
    (num(response.completedAttempts) ?? 0) < 1
  )
    return none;

  const copiesSnap = await responseRef
    .collection(QUIZ_ATTEMPTS_SUBCOLLECTION)
    .get();
  const last = copiesSnap.docs
    .map((d) => asRecord(d.data()))
    .filter(
      (c) =>
        c.closed === true && num(c.n) !== null && c.studentUid === callerUid
    )
    .sort((a, b) => Number(b.n) - Number(a.n))[0];
  if (!last) return none;
  const n = Number(last.n);
  const parsed = parseCompletedResponse(last);
  const representative = representativeAnswers(parsed.answers);
  const served = parsed.servedQuestionIds?.length
    ? new Set(parsed.servedQuestionIds)
    : null;
  const picked = [...representative.values()].filter(
    (a) => !served || served.has(a.questionId)
  );
  const plain = (a: {
    questionId: string;
    answer: string;
  }): PreviousAnswer => ({
    questionId: a.questionId,
    answer: a.answer,
  });
  if (
    session.showPreviousVerdicts !== true ||
    response.resultsLockedOut === true
  )
    return { attempt: n, answers: picked.map(plain) };

  const ctx = await loadSessionContext(deps.db, 'quiz', data.sessionId);
  const byId = new Map((ctx?.quiz?.questions ?? []).map((q) => [q.id, q]));
  const fib = ctx?.quiz?.fibAnswersByStudent(callerUid) ?? {};
  const level = ctx?.quiz?.modificationLevel?.(callerUid, response) ?? 0;
  const attemptKey = calcAttemptKey(responseKey, {
    joinedAt: response.joinedAt,
    status: 'completed',
    completedAttempts: n,
  });
  const gates = closedPartGates({
    questions: byId.values(),
    answers: parsed.answers,
    servedQuestionIds: parsed.servedQuestionIds,
    notChosen: notChosenIds(
      parseChooseSections(session.sections),
      parsed.answers,
      parsed.servedQuestionIds,
      parseCountedChoices({
        ...last,
        status: 'completed',
        completedAttempts: n,
      })
    ),
    manualGrades: parsed.manualGrades,
  });
  const unscored = notScoredIds(parseChooseSections(session.sections));
  const answers = picked.map((a): PreviousAnswer => {
    const q = byId.get(a.questionId);
    if (!q || unscored.has(q.id)) return plain(a);
    const g = gradeGroupAnswer(
      {
        ...withLevelCalcValues(q, attemptKey, level),
        ...(gates.has(q.id) ? { partGateClosed: true } : {}),
      },
      a.answer,
      parsed.manualGrades?.[q.id],
      q.type === 'FIB' ? fib[q.id] : undefined,
      trustedPaperTranscript(q, parsed.paperAttested, a)
    );
    if (g.state !== 'scored') return plain(a);
    const verdict = answerVerdict(q, a.answer, g);
    if (q.type === 'MC' || q.type === 'MA') {
      delete verdict.earnedPoints;
      delete verdict.possiblePoints;
    }
    return { ...plain(a), ...verdict };
  });
  return { attempt: n, answers };
}

export const getMyPreviousAnswersV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    return handleGetMyPreviousAnswers(
      { db: admin.firestore() },
      request.auth?.uid ?? null,
      request.data,
      request.auth?.token ?? {}
    );
  }
);
