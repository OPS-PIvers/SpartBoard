import { withQuizStudentTimes } from './quizStudentTimes';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { attemptLevel } from './quizAttemptLevel';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { GRADE_INDEX, loadSessionContext } from './gradebook/gradeIndex';
import {
  calcAttemptKey,
  formatCalcAnswer,
  withLevelCalcValues,
} from './shared/quizCalculated';
import { gradeGroupAnswer, trustedPaperTranscript } from './plcAssessmentMath';
import { applyMediaSlots } from './quizMediaSlots';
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
import {
  notChosenIds,
  notScoredIds,
  parseChooseSections,
  parseCountedChoices,
} from './quizSectionsChosen';
import { closedPartGates } from './quizResponseTotal';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  GRADEBOOK_COLUMNS,
  GRADEBOOK_MARKS,
  loadClassSettings,
  parseColumn,
  parseMark,
} from './gradebook/gradeProjection';
import { legacyRowId, rowId } from './gradebook/gradeRowMath';
import {
  resolveFinalScore,
  type GradebookColumnConfig,
} from './shared/gradebookCore';
import type { IndexRow } from './gradebook/types';
import { quizGradeRef } from './quizGradeDocs';
import { holdsAnswers } from './quizHeldAnswers';
import { readQuizGrade } from './shared/readQuizGrade';
import { asRecord, finiteOrNull, nonEmptyStringsIn } from './utils/guards';
import { isShortId } from './utils/ids';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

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
  score: number | null;
  points?: { earned: number; possible: number };
  answers?: MyAttemptAnswer[];
  grading?: Doc;
  servedQuestionIds?: string[];
  countedChoices?: {
    attempt: number;
    bySection: Record<string, string[]>;
    revived?: string[];
  };
  calcAnswers?: Record<string, string>;
}

export interface MyFinalScore {
  policy: 'highest' | 'average' | 'override';
  score: number;
}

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

const pctOf = (points: number | null, max: number | null): number | null =>
  points !== null && max !== null && max > 0
    ? Math.round((points / max) * 100)
    : null;

export function passesClassGate(
  session: Doc,
  claims: MyAttemptsClaims
): boolean {
  if (claims.studentRole !== true && claims.pinLogin !== true) return true;
  const listed = Array.isArray(session.classIds) && session.classIds.length > 0;
  const sessionClasses = listed
    ? nonEmptyStringsIn(session.classIds)
    : nonEmptyStringsIn([session.classId]);
  if (!listed && sessionClasses.length === 0) return claims.pinLogin !== true;
  const tokenClasses = nonEmptyStringsIn(claims.classIds);
  return sessionClasses.some((c) => tokenClasses.includes(c));
}

function listEntry(list: Doc | undefined, n: number): Doc | null {
  const entries: unknown = list?.attempts;
  if (!Array.isArray(entries)) return null;
  const hit = entries.map(asRecord).find((e) => e.n === n);
  return hit && hit.state === 'scored' ? hit : null;
}

function listScore(list: Doc | undefined, n: number): number | null {
  const hit = listEntry(list, n);
  return hit ? pctOf(finiteOrNull(hit.points), finiteOrNull(hit.max)) : null;
}

function listPoints(
  list: Doc | undefined,
  n: number
): { earned: number; possible: number } | null {
  const hit = listEntry(list, n);
  const earned = finiteOrNull(hit?.points);
  const possible = finiteOrNull(hit?.max);
  if (earned === null || possible === null || !(possible > 0)) return null;
  if (earned < 0 || earned > possible) return null;
  return { earned, possible };
}

export async function studentFinalScore(
  db: Firestore,
  input: {
    sessionId: string;
    teacherUid: string;
    studentUid: string;
    liveAttempt: number;
    column: GradebookColumnConfig | null;
    now: number;
  }
): Promise<MyFinalScore | null> {
  const column =
    input.column?.ownerUid === input.teacherUid ? input.column : null;
  const policy = column?.attemptPolicy;
  const id = legacyRowId(input.sessionId, input.studentUid);
  const [rowSnap, legacySnap, markSnap] = await Promise.all([
    db
      .collection(GRADE_INDEX)
      .doc(rowId('quiz', input.sessionId, input.studentUid))
      .get(),
    db.collection(GRADE_INDEX).doc(id).get(),
    db.collection(GRADEBOOK_MARKS).doc(id).get(),
  ]);
  const row = (rowSnap.data() ?? legacySnap.data()) as IndexRow | undefined;
  if (
    !row ||
    row.ownerUid !== input.teacherUid ||
    row.studentUid !== input.studentUid
  )
    return null;
  const attempts = Array.isArray(row.attempts) ? row.attempts : [];
  const scored = attempts.filter(
    (a) => a.state === 'scored' && a.max !== null && a.max > 0
  );
  const newest = attempts.reduce<number>(
    (m, a) => (typeof a.n === 'number' && a.n > m ? a.n : m),
    0
  );
  const parsedMark = parseMark(markSnap.data());
  const mark =
    parsedMark &&
    parsedMark.ownerUid === input.teacherUid &&
    parsedMark.studentUid === input.studentUid
      ? parsedMark
      : null;
  const counted =
    (policy === 'highest' || policy === 'average') &&
    scored.length >= 2 &&
    newest === input.liveAttempt
      ? policy
      : null;
  const shown = mark?.override ? 'override' : counted;
  if (!shown) return null;
  const { settings } = await loadClassSettings(
    db,
    input.teacherUid,
    row.rosterId ?? null
  );
  const final = resolveFinalScore(row, mark, column, {
    flagDefs: settings.flags,
    autoFlags: settings.autoFlags,
    now: input.now,
  });
  const source = shown === 'override' ? 'override' : 'raw';
  if (
    final.status !== 'scored' ||
    final.source !== source ||
    final.pct === null
  )
    return null;
  return { policy: shown, score: Math.round(final.pct) };
}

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
  const revived = nonEmptyStringsIn(raw.revived);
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
): Promise<{ attempts: MyAttempt[]; finalScore?: MyFinalScore }> {
  if (!callerUid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const data = asRecord(raw);
  if (!isShortId(data.sessionId) || !isShortId(data.responseKey))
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
  if (response.status !== 'completed' || response.resultsLockedOut === true)
    return none;
  const { visibility } = resolveServerResultsVisibility(
    session,
    response,
    deps.now()
  );
  if (visibility === 'none') return none;

  const [copiesSnap, listSnap, columnSnap, gradeSnap] = await Promise.all([
    responseRef.collection(QUIZ_ATTEMPTS_SUBCOLLECTION).get(),
    sessionRef
      .collection(QUIZ_ATTEMPT_SCORES_COLLECTION)
      .doc(data.responseKey)
      .get(),
    deps.db.collection(GRADEBOOK_COLUMNS).doc(data.sessionId).get(),
    quizGradeRef(sessionRef, responseKey).get(),
  ]);
  const liveAttempt = finiteOrNull(response.completedAttempts) ?? 0;
  const withGrade = (copy: Doc, n: number): Doc =>
    n === liveAttempt && gradeSnap.exists
      ? readQuizGrade(
          { ...copy, status: 'completed', completedAttempts: n },
          gradeSnap.data()
        )
      : copy;
  const copies = copiesSnap.docs
    .map((d) => asRecord(d.data()))
    // A copy left by an earlier occupant of this key is never the caller's.
    .filter(
      (c) =>
        c.closed === true &&
        finiteOrNull(c.n) !== null &&
        c.studentUid === callerUid
    )
    .sort((a, b) => Number(a.n) - Number(b.n));
  const finalScore = await studentFinalScore(deps.db, {
    sessionId: data.sessionId,
    teacherUid: session.teacherUid,
    studentUid: callerUid,
    liveAttempt,
    column: parseColumn(columnSnap.data()),
    now: deps.now(),
  });
  if (copies.length === 0)
    return { ...none, ...(finalScore ? { finalScore } : {}) };

  const withResponses = visibilityIncludesResponses(visibility);
  const ctx = withResponses
    ? await loadSessionContext(deps.db, 'quiz', data.sessionId)
    : null;
  const byId = new Map((ctx?.quiz?.questions ?? []).map((q) => [q.id, q]));
  const fib = ctx?.quiz?.fibAnswersByStudent(callerUid) ?? {};
  const liveLevel = ctx?.quiz?.modificationLevel?.(callerUid, response) ?? 0;
  const extraPicks = session.extraPickScoring === true;
  const list = listSnap.data();
  const showsKey =
    visibility === 'score-responses-and-answers' &&
    !holdsAnswers(
      await withQuizStudentTimes(sessionRef, session, undefined, callerUid),
      response,
      deps.now()
    );

  const attempts = copies.map((copy): MyAttempt => {
    const n = Number(copy.n);
    const c = withGrade(copy, n);
    const points = listPoints(list, n);
    const base: MyAttempt = {
      n,
      submittedAt: finiteOrNull(c.submittedAt),
      score: listScore(list, n) ?? finiteOrNull(c.score),
      ...(points ? { points } : {}),
    };
    if (!withResponses) return base;
    const parsed = parseCompletedResponse(c);
    const attemptKey = calcAttemptKey(responseKey, {
      joinedAt: response.joinedAt,
      status: 'completed',
      completedAttempts: n,
    });
    const level = (ctx && attemptLevel(ctx, copy, response)) ?? liveLevel;
    const calcAnswers: Record<string, string> = {};
    if (showsKey)
      for (const q of byId.values()) {
        const own = withLevelCalcValues(q, attemptKey, level);
        if (own.calc && own.calcValues)
          calcAnswers[q.id] = formatCalcAnswer(own.calc, own.calcValues);
      }
    const representative = representativeAnswers(parsed.answers);
    const served = parsed.servedQuestionIds?.length
      ? new Set(parsed.servedQuestionIds)
      : null;
    const gates = closedPartGates({
      questions: byId.values(),
      answers: parsed.answers,
      servedQuestionIds: parsed.servedQuestionIds,
      notChosen: notChosenIds(
        parseChooseSections(session.sections),
        parsed.answers,
        parsed.servedQuestionIds,
        copyCountedChoices(c, n)?.bySection
      ),
      manualGrades: parsed.manualGrades,
    });
    const unscored = notScoredIds(parseChooseSections(session.sections));
    const answers = parsed.answers.map((a): MyAttemptAnswer => {
      const q = byId.get(a.questionId);
      const judged =
        representative.get(a.questionId) === a &&
        !unscored.has(a.questionId) &&
        (!served || served.has(a.questionId));
      const g =
        q && judged
          ? applyMediaSlots(
              q,
              parsed,
              gradeGroupAnswer(
                {
                  ...withLevelCalcValues(q, attemptKey, level),
                  ...(gates.has(q.id) ? { partGateClosed: true } : {}),
                  ...(extraPicks && q.type === 'MA'
                    ? { extraPickScoring: true }
                    : {}),
                },
                a.answer,
                parsed.manualGrades?.[q.id],
                q.type === 'FIB' ? fib[q.id] : undefined,
                trustedPaperTranscript(q, parsed.paperAttested, a)
              )
            )
          : null;
      return {
        questionId: a.questionId,
        answer: a.answer,
        ...(g?.state === 'scored' && !g.excused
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
  return { attempts, ...(finalScore ? { finalScore } : {}) };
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
