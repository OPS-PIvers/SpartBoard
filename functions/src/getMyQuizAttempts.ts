// A student's own earlier quiz attempts, shown only as far as the quiz's results settings allow (docs/plans/shipped/QUIZ_ATTEMPT_HISTORY.md D3).
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { loadSessionContext } from './gradebook/gradeIndex';
import {
  calcAttemptKey,
  formatCalcAnswer,
  withCalcValues,
} from './quizCalculated';
import { gradeGroupAnswer, trustedPaperTranscript } from './plcAssessmentMath';
import { parseCompletedResponse } from './recomputePlcAssessments';
import { representativeAnswers } from './quizScoreOnSubmit';
import {
  QUIZ_ATTEMPTS_SUBCOLLECTION,
  QUIZ_ATTEMPT_SCORES_COLLECTION,
} from './quizAttemptHistory';
import {
  resolveServerResultsVisibility,
  visibilityIncludesResponses,
} from './quizResultsVisibilityServer';
import { parseCountedChoices } from './quizSectionsChosen';
import { assertViewAsAllowed } from './viewAsGuard';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

const MAX_ID_LENGTH = 128;

export interface MyAttemptAnswer {
  questionId: string;
  answer: string;
  isCorrect?: boolean;
  answeredAt?: number;
  takeIndex?: number;
}

export interface MyAttempt {
  n: number;
  submittedAt: number | null;
  /** Percent, or null while a written answer still needs a grade. */
  score: number | null;
  /** Point total behind `score`, when the attempt list has one. */
  points?: { earned: number; possible: number };
  answers?: MyAttemptAnswer[];
  grading?: Doc;
  servedQuestionIds?: string[];
  /** The teacher's choose-N pick for this attempt, when it has one. */
  countedChoices?: {
    attempt: number;
    bySection: Record<string, string[]>;
    revived?: string[];
  };
  /** Random-number answers from this attempt's own numbers, when answers are shown. */
  calcAnswers?: Record<string, string>;
}

/** Auth token claims that limit which classes a student caller proved. */
export interface MyAttemptsClaims {
  studentRole?: unknown;
  pinLogin?: unknown;
  classIds?: unknown;
  [claim: string]: unknown;
}

export interface MyAttemptsDeps {
  db: Firestore;
  now: () => number;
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

const pctOf = (points: number | null, max: number | null): number | null =>
  points !== null && max !== null && max > 0
    ? Math.round((points / max) * 100)
    : null;

const nonEmptyIds = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((c): c is string => typeof c === 'string' && c.length > 0)
    : [];

/** Class gate (stricter than the rules' list gate: also honors a legacy classId); a PIN token must also match a targeted class. */
function passesClassGate(session: Doc, claims: MyAttemptsClaims): boolean {
  if (claims.studentRole !== true && claims.pinLogin !== true) return true;
  const listed = Array.isArray(session.classIds) && session.classIds.length > 0;
  const sessionClasses = listed
    ? nonEmptyIds(session.classIds)
    : nonEmptyIds([session.classId]);
  if (!listed && sessionClasses.length === 0) return claims.pinLogin !== true;
  const tokenClasses = nonEmptyIds(claims.classIds);
  return sessionClasses.some((c) => tokenClasses.includes(c));
}

/** The scored list entry for attempt `n`, which follows teacher grading of earlier attempts. */
function listEntry(list: Doc | undefined, n: number): Doc | null {
  const entries: unknown = list?.attempts;
  if (!Array.isArray(entries)) return null;
  const hit = entries.map(asRecord).find((e) => e.n === n);
  return hit && hit.state === 'scored' ? hit : null;
}

function listScore(list: Doc | undefined, n: number): number | null {
  const hit = listEntry(list, n);
  return hit ? pctOf(num(hit.points), num(hit.max)) : null;
}

/** Earned and possible points for attempt `n`, only when they make its percent. */
function listPoints(
  list: Doc | undefined,
  n: number
): { earned: number; possible: number } | null {
  const hit = listEntry(list, n);
  const earned = num(hit?.points);
  const possible = num(hit?.max);
  if (earned === null || possible === null || !(possible > 0)) return null;
  if (earned < 0 || earned > possible) return null;
  return { earned, possible };
}

/** The copy's own choose-N pick, only when it was made for this attempt. */
function copyCountedChoices(
  c: Doc,
  n: number
): MyAttempt['countedChoices'] | undefined {
  const bySection = parseCountedChoices({
    ...c,
    status: 'completed',
    completedAttempts: n,
  });
  if (!bySection) return undefined;
  const raw = asRecord(c.countedChoices);
  const revived = nonEmptyIds(raw.revived);
  return {
    attempt: n,
    bySection,
    ...(revived.length > 0 ? { revived } : {}),
  };
}

export async function handleGetMyQuizAttempts(
  deps: MyAttemptsDeps,
  callerUid: string | null,
  raw: unknown,
  claims: MyAttemptsClaims = {}
): Promise<{ attempts: MyAttempt[] }> {
  if (!callerUid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const data = asRecord(raw);
  if (!isId(data.sessionId) || !isId(data.responseKey))
    throw new HttpsError('invalid-argument', 'Missing quiz or response.');
  const responseKey: string = data.responseKey;
  const sessionRef = deps.db.collection('quiz_sessions').doc(data.sessionId);
  const responseRef = sessionRef.collection('responses').doc(data.responseKey);
  const [sessionSnap, responseSnap] = await Promise.all([
    sessionRef.get(),
    responseRef.get(),
  ]);
  const session = sessionSnap.data();
  const response = responseSnap.data();
  // The doc's own studentUid is the only ownership fact trusted.
  if (
    !session ||
    !response ||
    response.studentUid !== callerUid ||
    !passesClassGate(session, claims)
  )
    throw new HttpsError('permission-denied', 'Not your quiz.');
  const none = { attempts: [] };
  if (typeof session.teacherUid !== 'string' || !session.teacherUid)
    return none;
  // Mid-retake the earlier attempts stay hidden, as the client's results screen does.
  if (response.status !== 'completed' || response.resultsLockedOut === true)
    return none;
  const { visibility } = resolveServerResultsVisibility(
    session,
    response,
    deps.now()
  );
  if (visibility === 'none') return none;

  const [copiesSnap, listSnap] = await Promise.all([
    responseRef.collection(QUIZ_ATTEMPTS_SUBCOLLECTION).get(),
    sessionRef
      .collection(QUIZ_ATTEMPT_SCORES_COLLECTION)
      .doc(data.responseKey)
      .get(),
  ]);
  const copies = copiesSnap.docs
    .map((d) => asRecord(d.data()))
    // A copy left by an earlier occupant of this key is never the caller's.
    .filter(
      (c) =>
        c.closed === true && num(c.n) !== null && c.studentUid === callerUid
    )
    .sort((a, b) => Number(a.n) - Number(b.n));
  if (copies.length === 0) return none;

  const withResponses = visibilityIncludesResponses(visibility);
  const ctx = withResponses
    ? await loadSessionContext(deps.db, 'quiz', data.sessionId)
    : null;
  const byId = new Map((ctx?.quiz?.questions ?? []).map((q) => [q.id, q]));
  const fib = ctx?.quiz?.fibAnswersByStudent(callerUid) ?? {};
  const modified = ctx?.quiz?.modifiedStudent?.(callerUid) === true;
  const list = listSnap.data();

  const attempts = copies.map((c): MyAttempt => {
    const n = Number(c.n);
    const points = listPoints(list, n);
    const base: MyAttempt = {
      n,
      submittedAt: num(c.submittedAt),
      score: listScore(list, n) ?? num(c.score),
      ...(points ? { points } : {}),
    };
    if (!withResponses) return base;
    const parsed = parseCompletedResponse(c);
    const attemptKey = calcAttemptKey(responseKey, {
      joinedAt: response.joinedAt,
      status: 'completed',
      completedAttempts: n,
    });
    const calcAnswers: Record<string, string> = {};
    if (visibility === 'score-responses-and-answers')
      for (const q of byId.values()) {
        const own = withCalcValues(q, attemptKey, modified);
        if (own.calc && own.calcValues)
          calcAnswers[q.id] = formatCalcAnswer(own.calc, own.calcValues);
      }
    const representative = representativeAnswers(parsed.answers);
    const served = parsed.servedQuestionIds?.length
      ? new Set(parsed.servedQuestionIds)
      : null;
    const answers = parsed.answers.map((a): MyAttemptAnswer => {
      const q = byId.get(a.questionId);
      // Only the graded answer per served question carries a verdict.
      const judged =
        representative.get(a.questionId) === a &&
        (!served || served.has(a.questionId));
      const g =
        q && judged
          ? gradeGroupAnswer(
              withCalcValues(q, attemptKey, modified),
              a.answer,
              parsed.manualGrades?.[q.id],
              q.type === 'FIB' ? fib[q.id] : undefined,
              trustedPaperTranscript(q, parsed.paperAttested, a)
            )
          : null;
      return {
        questionId: a.questionId,
        answer: a.answer,
        ...(g?.state === 'scored'
          ? { isCorrect: g.isCorrect }
          : judged && typeof a.isCorrect === 'boolean'
            ? { isCorrect: a.isCorrect }
            : {}),
        ...(a.answeredAt !== undefined ? { answeredAt: a.answeredAt } : {}),
        ...(a.takeIndex !== undefined ? { takeIndex: a.takeIndex } : {}),
      };
    });
    const countedChoices = copyCountedChoices(c, n);
    return {
      ...base,
      answers,
      ...(countedChoices ? { countedChoices } : {}),
      grading: asRecord(c.grading),
      ...(parsed.servedQuestionIds
        ? { servedQuestionIds: parsed.servedQuestionIds }
        : {}),
      ...(Object.keys(calcAnswers).length > 0 ? { calcAnswers } : {}),
    };
  });
  return { attempts };
}

export const getMyQuizAttemptsV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    return handleGetMyQuizAttempts(
      {
        db: admin.firestore(),
        now: () => Date.now(),
      },
      request.auth?.uid ?? null,
      request.data,
      request.auth?.token ?? {}
    );
  }
);
