import {
  servedLevelOf,
  type ServedModificationLevel,
} from './quizModificationLevels.gen';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { isUnrosteredPinSeat } from './pinSeatRoster';
import {
  fibExtrasFor,
  parseSyncedQuestion,
  type GroupQuestion,
  type ManualGrade,
  type RawAnswer,
} from './plcAssessmentMath';
import { fibExtrasParts, type FibExtras } from './quizFibMatch';
import {
  notScoredIds,
  parseChooseSections,
  parseCountedChoices,
} from './quizSectionsChosen';
import { assertViewAsAllowed } from './viewAsGuard';
import { scoreResponseTotal } from './quizResponseTotal';
import { parsePaperWrittenQuestionIds } from './recomputePlcAssessments';
import { calcAttemptKey } from './quizCalculated';
import {
  resolveServerResultsVisibility,
  visibilityIncludesResponses,
} from './quizResultsVisibilityServer';
import {
  answerVerdict,
  withoutAnswerVerdict,
  type AnswerVerdictFields,
} from './quizAnswerVerdict';
import { quizGradeDoc, quizGradeRef } from './quizGradeDocs';

const SESSIONS = 'quiz_sessions';

const MAX_ID_LENGTH = 128;

export interface ScoreOnSubmitAnswer {
  questionId: string;
  answer?: string;
  answeredAt?: number;
  takeIndex?: number;
  unresponded?: unknown;
  isCorrect?: boolean;
  [extra: string]: unknown;
}

export interface KeyQuestion extends GroupQuestion {
  manual: boolean;
}

export interface ScoreContext {
  questions: KeyQuestion[];
  sections: ReturnType<typeof parseChooseSections>;
  overrideQuestionIds?: string[];
  fibAnswersByQuestion: Record<string, FibExtras>;
  modificationLevel?: ServedModificationLevel;
  paperWrittenQuestionIds?: string[];
  answerPoints?: boolean;
  extraPickScoring?: boolean;
  paperAttested?: boolean;
  manualGrades?: Record<string, ManualGrade>;
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_ID_LENGTH &&
  !value.includes('/');

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};

const asStringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];

export function parseKeyQuestions(raw: unknown): KeyQuestion[] {
  const byId = new Map<string, KeyQuestion>();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const parsed = parseSyncedQuestion(entry);
    if (!parsed || byId.has(parsed.id)) continue;
    const r = asRecord(entry);
    byId.set(parsed.id, {
      ...parsed,
      manual: parsed.type === 'free-response' || r.recording === true,
    });
  }
  return [...byId.values()];
}

export function representativeAnswers<
  T extends { questionId: string; takeIndex?: number; answeredAt?: number },
>(answers: T[]): Map<string, T> {
  const sorted = [...answers].sort((a, b) => {
    const ai = a.takeIndex ?? 0;
    const bi = b.takeIndex ?? 0;
    if (ai !== bi) return bi - ai;
    return (a.answeredAt ?? 0) - (b.answeredAt ?? 0);
  });
  const out = new Map<string, T>();
  for (const a of sorted) if (!out.has(a.questionId)) out.set(a.questionId, a);
  return out;
}

export function withoutVerdicts(
  answers: ScoreOnSubmitAnswer[]
): ScoreOnSubmitAnswer[] {
  return answers.map((a) => withoutAnswerVerdict(a) as ScoreOnSubmitAnswer);
}

export function scoreAttempt(
  response: Record<string, unknown>,
  ctx: ScoreContext,
  responseKey?: string
): {
  score: number;
  answers: ScoreOnSubmitAnswer[];
  points: { earned: number; possible: number; attempt: number };
} | null {
  const answers = (
    Array.isArray(response.answers) ? response.answers : []
  ).filter(
    (a): a is ScoreOnSubmitAnswer =>
      typeof a === 'object' &&
      a !== null &&
      typeof (a as ScoreOnSubmitAnswer).questionId === 'string'
  );
  const raw = answers.map((a): RawAnswer => ({
    ...a,
    answer: typeof a.answer === 'string' ? a.answer : '',
  }));
  const entryOf = new Map(raw.map((r, i) => [r, i]));
  const snapshot = asStringList(response.servedQuestionIds);
  const subset =
    snapshot.length > 0 ? snapshot : (ctx.overrideQuestionIds ?? []);
  const total = scoreResponseTotal({
    questions: ctx.questions,
    answers: raw,
    servedQuestionIds: subset,
    sections: ctx.sections,
    countedChoices: parseCountedChoices(response),
    fibAnswersFor: (id) => ctx.fibAnswersByQuestion[id],
    extraPickScoring: ctx.extraPickScoring === true,
    paperWrittenQuestionIds: ctx.paperWrittenQuestionIds,
    calcKey: responseKey ? calcAttemptKey(responseKey, response) : undefined,
    modificationLevel: ctx.modificationLevel ?? 0,
    paperAttested: ctx.paperAttested,
    manualGrades: ctx.manualGrades,
  });
  if (
    total.unknownServed.length > 0 ||
    total.noKey ||
    total.awaiting ||
    total.notScored
  )
    return null;
  const manual = new Set(
    ctx.questions.filter((q) => q.manual).map((q) => q.id)
  );
  if (
    !ctx.manualGrades &&
    total.questions.some((t) => t.counted && manual.has(t.question.id))
  )
    return null;

  const unscored = notScoredIds(ctx.sections);
  const verdicts = new Map<number, AnswerVerdictFields>();
  for (const t of total.questions) {
    const i = t.answer ? entryOf.get(t.answer) : undefined;
    if (i !== undefined && !unscored.has(t.question.id))
      verdicts.set(
        i,
        answerVerdict(
          t.question,
          t.answer?.answer ?? '',
          {
            ...t.grade,
            state: t.state,
          },
          ctx.answerPoints === true && t.counted
        )
      );
  }
  const graded = answers.map((a, i): ScoreOnSubmitAnswer => {
    const rest = withoutAnswerVerdict(a) as ScoreOnSubmitAnswer;
    const verdict = verdicts.get(i);
    return verdict === undefined ? rest : { ...rest, ...verdict };
  });
  return {
    score: total.max === 0 ? 0 : Math.round((total.earned / total.max) * 100),
    answers: graded,
    points: {
      earned: Math.round(total.earned * 100) / 100,
      possible: Math.round(total.max * 100) / 100,
      attempt:
        typeof response.completedAttempts === 'number'
          ? response.completedAttempts
          : 0,
    },
  };
}

export function servedFibAnswers(
  assignment: Record<string, unknown>,
  studentUid: string
): Record<string, FibExtras> {
  const override = asRecord(
    asRecord(assignment.overridesByStudentUid)[studentUid]
  );
  const served = asRecord(assignment.servedLanguageByStudentUid)[studentUid];
  const locale =
    typeof override.language === 'string'
      ? override.language
      : typeof served === 'string'
        ? served
        : undefined;
  const lenient = asStringList(assignment.lenientFibLocales);
  const out: Record<string, FibExtras> = {};
  for (const [qid, byLocale] of Object.entries(
    asRecord(assignment.localizedFibAnswers)
  )) {
    const extras = fibExtrasFor(asRecord(byLocale), locale, lenient);
    if (fibExtrasParts(extras).answers.length > 0) out[qid] = extras;
  }
  return out;
}

export async function handleScoreQuizOnSubmit(
  db: admin.firestore.Firestore,
  callerUid: string | null,
  rawInput: unknown
): Promise<{ score: number | null }> {
  if (!callerUid) throw new HttpsError('unauthenticated', 'Sign in required.');
  const sessionId = asRecord(rawInput).sessionId;
  if (!isId(sessionId))
    throw new HttpsError('invalid-argument', 'sessionId is required.');
  const sessionRef = db.collection(SESSIONS).doc(sessionId);
  const [sessionSnap, responseSnap] = await Promise.all([
    sessionRef.get(),
    sessionRef
      .collection('responses')
      .where('studentUid', '==', callerUid)
      .limit(2)
      .get(),
  ]);
  if (!sessionSnap.exists) throw new HttpsError('not-found', 'Quiz not found.');
  if (responseSnap.empty)
    throw new HttpsError('permission-denied', 'Join the quiz first.');
  const session = sessionSnap.data() ?? {};
  const responseRef = responseSnap.docs[0].ref;
  const responseKey = responseSnap.docs[0].id;
  const first = responseSnap.docs[0].data();
  if (typeof first.score === 'number') return { score: first.score };
  if (responseSnap.docs.length > 1) return { score: null };
  if (session.showScoreOnSubmit !== true || first.status !== 'completed')
    return { score: null };
  if (
    await isUnrosteredPinSeat(
      db,
      session,
      responseSnap.docs[0].id,
      callerUid,
      first
    )
  )
    return { score: null };
  const teacherUid: unknown = session.teacherUid;
  const assignmentId = isId(session.assignmentId)
    ? session.assignmentId
    : sessionId;
  if (!isId(teacherUid)) return { score: null };
  const assignmentRef = db
    .collection('users')
    .doc(teacherUid)
    .collection('quiz_assignments')
    .doc(assignmentId);
  const [keySnap, assignmentSnap] = await Promise.all([
    assignmentRef.collection('key').doc('answers').get(),
    assignmentRef.get(),
  ]);
  if (!keySnap.exists) return { score: null };
  const assignment = assignmentSnap.data() ?? {};
  const ctx: ScoreContext = {
    questions: parseKeyQuestions(keySnap.data()?.questions),
    sections: parseChooseSections(session.sections),
    overrideQuestionIds: asStringList(
      asRecord(asRecord(assignment.overridesByStudentUid)[callerUid])
        .questionIds
    ),
    fibAnswersByQuestion: servedFibAnswers(assignment, callerUid),
    paperWrittenQuestionIds: parsePaperWrittenQuestionIds(
      session.paperWrittenQuestionIds
    ),
    answerPoints: session.answerPoints === true,
    extraPickScoring: session.extraPickScoring === true,
    modificationLevel: 0,
  };
  return db.runTransaction(async (tx) => {
    const [snap, liveSessionSnap] = await Promise.all([
      tx.get(responseRef),
      tx.get(sessionRef),
    ]);
    const data = snap.data() ?? {};
    const liveSession = liveSessionSnap.data() ?? session;
    if (typeof data.score === 'number') return { score: data.score };
    if (data.status !== 'completed') return { score: null };
    const attempt =
      typeof data.completedAttempts === 'number' ? data.completedAttempts : 0;
    const stamped: unknown = data.scoredOnSubmitAttempt;
    if (typeof stamped === 'number' && attempt <= stamped)
      return { score: null };
    const level =
      session.sessionMode === 'student'
        ? servedLevelOf(
            data,
            asRecord(asRecord(assignment.overridesByStudentUid)[callerUid])
          )
        : 0;
    const result = scoreAttempt(
      data,
      { ...ctx, modificationLevel: level },
      snap.id
    );
    if (!result) return { score: null };
    const now = Date.now();
    const { visibility } = resolveServerResultsVisibility(
      liveSession,
      { ...data, score: result.score, answers: result.answers },
      now
    );
    const patch = {
      score: result.score,
      scorePoints: result.points,
      answers: visibilityIncludesResponses(visibility)
        ? result.answers
        : withoutVerdicts(result.answers),
      scoredOnSubmitAttempt: attempt,
      ...(data.scoreClearedBy ? { scoreClearedBy: null } : {}),
    };
    tx.update(responseRef, patch);
    tx.set(
      quizGradeRef(sessionRef, responseKey),
      quizGradeDoc({ ...data, ...patch }, liveSession.scoreVisibility, now)
    );
    return { score: result.score };
  });
}

export const scoreQuizOnSubmitV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request);
    return handleScoreQuizOnSubmit(
      admin.firestore(),
      request.auth?.uid ?? null,
      request.data
    );
  }
);
