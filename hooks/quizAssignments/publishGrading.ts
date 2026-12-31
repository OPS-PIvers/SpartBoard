import { answerVerdict, withoutAnswerVerdict } from '@/utils/quizAnswerVerdict';
import {
  calcAttemptKey,
  calcModifiedNeedsAnswer,
  formatCalcAnswer,
  isCalcQuestion,
  withCalcValues,
} from '@/functions/src/shared/quizCalculated';
import { deleteField } from 'firebase/firestore';
import {
  modifiedPartsFor,
  servedLevelOf,
  withModificationLevel,
  type ServedModificationLevel,
} from '@/functions/src/shared/quizModificationLevels';
import { NOT_CHOSEN } from '@/types';
import { isPartGateClosed } from '@/utils/quizCalcResponse';
import { gradableAnswers } from '@/utils/quizTeacherScored';
import { sectionScoringFor } from '@/utils/quizSections';
import type {
  QuestionTranslation,
  QuizData,
  QuizQuestion,
  QuizResponse,
  QuizResponseAnswer,
  QuizScorePoints,
  QuizScoreVisibility,
  QuizSession,
  QuizSessionSection,
  QuizTranslation,
  RevealedExplanations,
  RevealedRubricExamples,
  RevealedRubrics,
  Rubric,
  StudentOverride,
} from '@/types';
import {
  rubricExamplesByCriterion,
  stripRubricExamples,
} from '@/utils/rubricGuide';
import { notChosenQuestionIds } from '@/utils/quizSections';
import { dedupeQuestionsById } from '@/utils/quizMaxPoints';
import { buildRevealedExplanations } from '@/utils/quizExplanations';
import { fibAcceptedAnswers } from '@/utils/quizFibAnswers';
import { fibTranslationIssue } from '@/utils/quizFibTranslation';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';
import { applyMediaSlots, scoringGradeFor } from '@/utils/mediaGrading';
import { gradingPaperTranscript } from '@/utils/paperWritten';
import { revealValueFor } from '@/utils/quizFibAlternates';
import {
  activeResultsOverride,
  answersWithoutVerdicts,
  visibilityShowsResponses,
} from '@/utils/quizResultsVisibility';
import { wellFormedAnswers } from '@/utils/quizResponseShape';
import { isAtAttemptCap } from '@/utils/quizStudentPhase';
import { getServerNow } from '@/utils/serverTime';
import { gradeAnswer, isPaperWrittenSlotAwaiting } from '../useQuizSession';
import { quizGradeDoc, type QuizGradeDoc } from './gradeDocs';
export type QuizTranslationsByLocale = Record<string, QuizTranslation>;

export function selectQuestionTranslations(
  questionId: string,
  translations: QuizTranslationsByLocale | undefined,
  freshQuestionIdsByLocale?: Record<string, ReadonlySet<string>>,
  question?: Pick<QuizQuestion, 'type' | 'text' | 'correctAnswer'>
): Record<string, QuestionTranslation> | undefined {
  if (!translations) return undefined;
  const out: Record<string, QuestionTranslation> = {};
  for (const [locale, translation] of Object.entries(translations)) {
    const entry = translation.questions?.[questionId];
    if (!entry) continue;
    if (!translation.reviewedQuestionIds?.includes(questionId)) continue;
    if (!freshQuestionIdsByLocale?.[locale]?.has(questionId)) continue;
    if (question && fibTranslationIssue(question, entry)) continue;
    out[locale] = entry;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface ResponseGradingContext {
  questionsById: Map<string, QuizQuestion>;
  overridesByStudentUid: Record<string, StudentOverride>;
  servedLanguageByStudentUid: Record<string, string>;
  localizedFibAnswers: Record<string, Record<string, string[]>>;
  lenientFibLocales?: string[];
  sections?: QuizSessionSection[];
  paperWrittenQuestionIds?: string[];
  bankDraw?: boolean;
  modifiedWording?: boolean;
  answerPoints?: boolean;
}

export function servedModificationLevel(
  ctx: Pick<
    ResponseGradingContext,
    'overridesByStudentUid' | 'modifiedWording'
  >,
  response: Pick<QuizResponse, 'studentUid' | 'modificationLevel'>
): ServedModificationLevel {
  return ctx.modifiedWording === true
    ? servedLevelOf(response, ctx.overridesByStudentUid[response.studentUid])
    : 0;
}

export function buildResponseGradingContext(
  quizData: QuizData,
  assignmentData: Record<string, unknown> | undefined
): ResponseGradingContext {
  const questionsById = new Map<string, QuizQuestion>();
  const extraPicks = assignmentData?.extraPickScoring === true;
  for (const q of dedupeQuestionsById(quizData.questions))
    questionsById.set(
      q.id,
      extraPicks && q.type === 'MA' ? { ...q, extraPickScoring: true } : q
    );
  return {
    questionsById,
    modifiedWording: assignmentData?.sessionMode === 'student',
    answerPoints: assignmentData?.answerPoints === true,
    overridesByStudentUid: (assignmentData?.overridesByStudentUid ??
      {}) as Record<string, StudentOverride>,
    servedLanguageByStudentUid: (assignmentData?.servedLanguageByStudentUid ??
      {}) as Record<string, string>,
    localizedFibAnswers: (assignmentData?.localizedFibAnswers ?? {}) as Record<
      string,
      Record<string, string[]>
    >,
    lenientFibLocales: Array.isArray(assignmentData?.lenientFibLocales)
      ? (assignmentData.lenientFibLocales as unknown[]).filter(
          (l): l is string => typeof l === 'string'
        )
      : undefined,
    bankDraw:
      typeof assignmentData?.resolvedDriveFileId === 'string' &&
      assignmentData.resolvedDriveFileId.length > 0,
    paperWrittenQuestionIds: Array.isArray(
      assignmentData?.paperWrittenQuestionIds
    )
      ? (assignmentData.paperWrittenQuestionIds as unknown[]).filter(
          (id): id is string => typeof id === 'string'
        )
      : undefined,
  };
}

export function buildRevealedAnswers(
  quizData: QuizData
): Record<string, string> {
  const revealed: Record<string, string> = {};
  for (const q of dedupeQuestionsById(quizData.questions))
    if (!isCalcQuestion(q)) revealed[q.id] = revealValueFor(q);
  return revealed;
}

export function withCalcRevealed(
  answerKey: Record<string, string> | null,
  questions: Iterable<QuizQuestion>,
  responseKey: string,
  response: Pick<QuizResponse, 'status' | 'completedAttempts'> &
    Partial<Pick<QuizResponse, 'joinedAt'>>,
  level: ServedModificationLevel = 0
): Record<string, string> | null {
  if (!answerKey) return answerKey;
  const key = calcAttemptKey(responseKey, response);
  let out = answerKey;
  for (const base of questions) {
    if (!isCalcQuestion(base) || !base.calc) continue;
    const q = withModificationLevel(base, level);
    if (!q.calc) continue;
    const own = withCalcValues(
      q,
      key,
      level > 0 && calcModifiedNeedsAnswer(q.modifiedText, q.calc, q.text)
    );
    if (!own.calcValues || !own.calc) continue;
    if (out === answerKey) out = { ...answerKey };
    out[q.id] = formatCalcAnswer(own.calc, own.calcValues);
  }
  return out;
}

export function buildRevealedRubricExamples(
  quizData: QuizData
): RevealedRubricExamples | null {
  const out: RevealedRubricExamples = {};
  for (const q of dedupeQuestionsById(quizData.questions)) {
    if (!q.rubricSnapshot) continue;
    const level2 = modifiedPartsFor(q, 2).rubricSnapshot;
    const examples = {
      ...rubricExamplesByCriterion(q.rubricSnapshot),
      ...(q.modifiedRubricSnapshot
        ? rubricExamplesByCriterion(q.modifiedRubricSnapshot)
        : {}),
      ...(level2 ? rubricExamplesByCriterion(level2) : {}),
    };
    if (Object.keys(examples).length > 0) out[q.id] = examples;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export type HiddenRubrics = Record<
  string,
  { rubric: Rubric; modified?: Rubric; level2?: Rubric }
>;

export function buildRevealedRubrics(quizData: QuizData): HiddenRubrics | null {
  const out: HiddenRubrics = {};
  for (const q of dedupeQuestionsById(quizData.questions)) {
    if (!q.rubricSnapshot || q.rubricVisibleToStudents === true) continue;
    const level2 = q.modifiedLevel2?.rubricSnapshot;
    out[q.id] = {
      rubric: stripRubricExamples(q.rubricSnapshot),
      ...(q.modifiedRubricSnapshot && {
        modified: stripRubricExamples(q.modifiedRubricSnapshot),
      }),
      ...(level2 && { level2: stripRubricExamples(level2) }),
    };
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function revealedRubricsFor(
  rubrics: HiddenRubrics | null,
  level: ServedModificationLevel
): RevealedRubrics | null {
  if (!rubrics) return null;
  const out: RevealedRubrics = {};
  for (const [id, r] of Object.entries(rubrics)) {
    const modified = level === 2 ? (r.level2 ?? r.modified) : r.modified;
    out[id] = { rubric: level > 0 && modified ? modified : r.rubric };
  }
  return out;
}

function withPartGate(
  question: QuizQuestion,
  data: QuizResponse,
  ctx: ResponseGradingContext,
  served: ReadonlySet<string> | null
): QuizQuestion {
  if (question.needsPartA !== true) return question;
  const notChosen = notChosenQuestionIds(
    { ...data, servedQuestionIds: served ? [...served] : undefined },
    ctx.sections
  );
  return isPartGateClosed(
    question,
    { ...data, [NOT_CHOSEN]: notChosen },
    [...ctx.questionsById.values()],
    served ? [...served] : undefined
  )
    ? { ...question, partGateClosed: true }
    : question;
}

function baseServedQuestionIds(
  data: QuizResponse,
  ctx: ResponseGradingContext
): Set<string> | null {
  const snapshotIds =
    Array.isArray(data.servedQuestionIds) && data.servedQuestionIds.length > 0
      ? data.servedQuestionIds
      : undefined;
  const subsetIds =
    snapshotIds ?? ctx.overridesByStudentUid[data.studentUid]?.questionIds;
  return Array.isArray(subsetIds) && subsetIds.length > 0
    ? new Set(subsetIds)
    : null;
}

export function servedQuestionIdSet(
  data: QuizResponse,
  ctx: ResponseGradingContext
): Set<string> | null {
  const baseServed = baseServedQuestionIds(data, ctx);
  const notChosen = new Set(
    notChosenQuestionIds(
      {
        answers: Array.isArray(data.answers) ? data.answers : [],
        servedQuestionIds: baseServed ? [...baseServed] : undefined,
        status: data.status,
        countedChoices: data.countedChoices,
        completedAttempts: data.completedAttempts,
      },
      ctx.sections
    )
  );
  return notChosen.size > 0
    ? new Set(
        [...(baseServed ?? ctx.questionsById.keys())].filter(
          (id) => !notChosen.has(id)
        )
      )
    : baseServed;
}

export function limitKeyToServed<T>(
  key: Record<string, T> | null,
  servedIds: ReadonlySet<string> | null | undefined
): Record<string, T> | null {
  if (!key || !servedIds) return key;
  const out: Record<string, T> = {};
  for (const [id, value] of Object.entries(key))
    if (servedIds.has(id)) out[id] = value;
  return Object.keys(out).length > 0 ? out : null;
}

export interface PublishGrade {
  score: number | null;
  answers: QuizResponseAnswer[];
  points?: QuizScorePoints | null;
  servedIds?: ReadonlySet<string> | null;
}

export function gradeResponseForPublish(
  data: QuizResponse,
  ctx: ResponseGradingContext,
  responseKey: string
): PublishGrade {
  const {
    questionsById,
    overridesByStudentUid,
    servedLanguageByStudentUid,
    localizedFibAnswers,
  } = ctx;
  const answers = wellFormedAnswers(data.answers);
  const baseServed = baseServedQuestionIds(data, ctx);
  const servedIds = servedQuestionIdSet(data, ctx);
  const scoring = sectionScoringFor(
    {
      servedQuestionIds: baseServed ? [...baseServed] : undefined,
      status: data.status,
    },
    ctx.sections
  );
  const notScored = new Set(scoring?.notScored);
  const servedKeyIds =
    ctx.bankDraw && !baseServed ? new Set<string>() : baseServed;
  const keyServedIds =
    notScored.size > 0
      ? new Set(
          [...(servedKeyIds ?? questionsById.keys())].filter(
            (id) => !notScored.has(id)
          )
        )
      : servedKeyIds;
  const servedLocale =
    overridesByStudentUid[data.studentUid]?.language ??
    servedLanguageByStudentUid[data.studentUid] ??
    undefined;
  let pointsEarned = scoring?.award ?? 0;
  let pointsMax = scoring?.award ?? 0;
  let awaitingGrade = false;
  const representativeAnswers = selectRepresentativeAnswers(answers);
  const gradedAnswers: QuizResponseAnswer[] = answers.map((a) => {
    const q = questionsById.get(a.questionId);
    if (!q) {
      return withoutAnswerVerdict(a);
    }
    const manualGrade = scoringGradeFor(data.grading, q);
    const level = servedModificationLevel(ctx, data);
    const levelled = withPartGate(
      withModificationLevel(q, level),
      data,
      ctx,
      baseServed
    );
    const result = applyMediaSlots(
      q,
      data,
      gradeAnswer(
        withCalcValues(
          levelled,
          calcAttemptKey(responseKey, data),
          !!levelled.calc &&
            level > 0 &&
            calcModifiedNeedsAnswer(
              levelled.modifiedText,
              levelled.calc,
              levelled.text
            )
        ),
        a.answer,
        manualGrade,
        fibAcceptedAnswers(
          localizedFibAnswers,
          q.id,
          servedLocale,
          ctx.lenientFibLocales
        ),
        gradingPaperTranscript(q, data, a)
      )
    );
    if (
      representativeAnswers.get(a.questionId) !== a ||
      (baseServed && !baseServed.has(a.questionId))
    ) {
      return withoutAnswerVerdict(a);
    }
    if (!servedIds || servedIds.has(a.questionId)) {
      pointsEarned += result.pointsEarned;
      pointsMax += result.pointsMax;
      if (result.state === 'awaiting-grade') awaitingGrade = true;
    }
    if (notScored.has(a.questionId)) return withoutAnswerVerdict(a);
    return {
      ...withoutAnswerVerdict(a),
      ...answerVerdict(
        q,
        a.answer,
        result,
        ctx.answerPoints === true && (!servedIds || servedIds.has(a.questionId))
      ),
    };
  });
  const answeredQuestionIds = new Set<string>();
  for (const a of answers) answeredQuestionIds.add(a.questionId);
  for (const qId of ctx.paperWrittenQuestionIds ?? []) {
    if (servedIds && !servedIds.has(qId)) continue;
    if (
      questionsById.has(qId) &&
      isPaperWrittenSlotAwaiting(data, qId, ctx.paperWrittenQuestionIds)
    )
      awaitingGrade = true;
  }
  const ownIds = new Set(representativeAnswers.keys());
  const counted = {
    ...data,
    answers,
    servedQuestionIds: servedIds ? [...servedIds] : undefined,
  };
  for (const qId of gradableAnswers(counted, questionsById.values()).keys()) {
    const q = questionsById.get(qId);
    if (!q || ownIds.has(qId) || (servedIds && !servedIds.has(qId))) continue;
    const result = gradeAnswer(q, '', scoringGradeFor(data.grading, q));
    pointsEarned += result.pointsEarned;
    if (result.state === 'awaiting-grade') awaitingGrade = true;
  }
  for (const [qId, q] of questionsById) {
    if (servedIds && !servedIds.has(qId)) continue;
    if (!answeredQuestionIds.has(qId)) {
      pointsMax += q.points ?? 1;
    }
  }
  const score =
    pointsMax === 0 ? 0 : Math.round((pointsEarned / pointsMax) * 100);
  if (awaitingGrade || (pointsMax === 0 && notScored.size > 0))
    return {
      score: null,
      answers: gradedAnswers,
      points: null,
      servedIds: keyServedIds,
    };
  return {
    score,
    answers: gradedAnswers,
    points: {
      earned: pointsEarned,
      possible: pointsMax,
      attempt: data.completedAttempts ?? 0,
    },
    servedIds: keyServedIds,
  };
}

export function refreshedKeyFields(
  data: QuizResponse,
  graded: PublishGrade,
  quiz: QuizData,
  responseKey: string,
  ctx: Pick<
    ResponseGradingContext,
    'overridesByStudentUid' | 'modifiedWording'
  >,
  classKey: boolean
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const override =
    data.resultsOverride?.mode === 'shown' ? data.resultsOverride : undefined;
  const refresh = <T>(
    field: string,
    held: boolean,
    heldByOverride: boolean,
    build: () => Record<string, T> | null
  ): void => {
    if (!held && !heldByOverride) return;
    const next = limitKeyToServed(build(), graded.servedIds) ?? deleteField();
    if (held) out[field] = next;
    if (heldByOverride) out[`resultsOverride.${field}`] = next;
  };
  refresh(
    'revealedAnswers',
    classKey && data.revealedAnswers != null,
    override?.revealedAnswers != null,
    () =>
      withCalcRevealed(
        buildRevealedAnswers(quiz),
        dedupeQuestionsById(quiz.questions),
        responseKey,
        data,
        servedModificationLevel(ctx, data)
      )
  );
  refresh(
    'revealedRubricExamples',
    classKey && data.revealedRubricExamples != null,
    override?.revealedRubricExamples != null,
    () => buildRevealedRubricExamples(quiz)
  );
  refresh(
    'revealedRubrics',
    data.revealedRubrics != null,
    override?.revealedRubrics != null,
    () =>
      revealedRubricsFor(
        buildRevealedRubrics(quiz),
        servedModificationLevel(ctx, data)
      )
  );
  refresh(
    'revealedExplanations',
    classKey && data.revealedExplanations != null,
    override?.revealedExplanations != null,
    () => buildRevealedExplanations(quiz)
  );
  return out;
}

export function publishScoreFields(graded: PublishGrade): {
  score: number | ReturnType<typeof deleteField>;
  scorePoints: QuizScorePoints | ReturnType<typeof deleteField>;
} {
  return {
    score: graded.score ?? deleteField(),
    scorePoints: graded.points ?? deleteField(),
  };
}

export function withholdsPublishedResults(
  data: QuizResponse,
  now: number
): boolean {
  return (
    data.status !== 'completed' ||
    activeResultsOverride(data.resultsOverride, now)?.mode === 'hidden'
  );
}

export function rescoreReveals(
  data: QuizResponse,
  session: Pick<
    QuizSession,
    'scoreVisibility' | 'showScoreOnSubmit' | 'showRightWrongOnSubmit'
  >,
  now: number
): { verdicts: boolean; classKey: boolean } {
  if (withholdsPublishedResults(data, now))
    return { verdicts: false, classKey: false };
  const classVisibility = session.scoreVisibility;
  const override = activeResultsOverride(data.resultsOverride, now);
  const onSubmit =
    (classVisibility ?? 'none') === 'none' &&
    session.showScoreOnSubmit === true &&
    session.showRightWrongOnSubmit === true &&
    typeof data.score === 'number';
  return {
    verdicts:
      visibilityShowsResponses(classVisibility) ||
      onSubmit ||
      (override?.mode === 'shown' &&
        visibilityShowsResponses(override.visibility)),
    classKey: classVisibility === 'score-responses-and-answers',
  };
}

export function hasVerdicts(data: QuizResponse): boolean {
  return wellFormedAnswers(data.answers).some(
    (a) => typeof a.isCorrect === 'boolean'
  );
}

export function verdictsPatch(
  data: QuizResponse,
  graded: PublishGrade,
  shown: boolean
): QuizResponseAnswer[] | null {
  if (!hasVerdicts(data)) return null;
  return shown ? graded.answers : answersWithoutVerdicts(graded.answers);
}

export type AnswerHoldSession = Pick<QuizSession, 'attemptLimit' | 'status'> &
  Partial<Pick<QuizSession, 'endedAt'>>;

export const RUN_CLOSE_GRACE_MS = 120_000;

export function holdsAnswerKey(
  session: AnswerHoldSession | undefined,
  response: Pick<QuizResponse, 'completedAttempts' | 'discardedAttempts'>,
  now = getServerNow()
): boolean {
  if (
    session?.status === 'ended' &&
    (session.endedAt ?? 0) + RUN_CLOSE_GRACE_MS <= now
  )
    return false;
  const completedAttempts = Math.max(1, response.completedAttempts ?? 0);
  return !isAtAttemptCap(session ?? {}, { ...response, completedAttempts });
}

export function hasStudentsWithAttemptsLeft(
  session: AnswerHoldSession | undefined,
  responses: Pick<QuizResponse, 'completedAttempts' | 'discardedAttempts'>[]
): boolean {
  if (!session || session.status === 'ended') return false;
  return responses.length === 0
    ? holdsAnswerKey(session, {})
    : responses.some((r) => holdsAnswerKey(session, r));
}

export const HELD_KEY_FIELDS = [
  'revealedAnswers',
  'revealedRubricExamples',
  'revealedExplanations',
] as const;

export function classPublishPatch(
  data: QuizResponse,
  graded: PublishGrade,
  opts: {
    visibility: QuizScoreVisibility;
    now: number;
    session: AnswerHoldSession | undefined;
    answerKey: Record<string, string> | null;
    rubricExamples: RevealedRubricExamples | null;
    explanations: RevealedExplanations | null;
    rubrics: RevealedRubrics | null;
  }
): Record<string, unknown> & { answers: QuizResponseAnswer[] } {
  const withhold = withholdsPublishedResults(data, opts.now);
  const withholdKey = withhold || holdsAnswerKey(opts.session, data);
  const override = activeResultsOverride(data.resultsOverride, opts.now);
  const keepVerdicts =
    !withhold &&
    (visibilityShowsResponses(opts.visibility) ||
      (override?.mode === 'shown' &&
        visibilityShowsResponses(override.visibility)));
  return {
    ...publishScoreFields(graded),
    answers: keepVerdicts
      ? graded.answers
      : answersWithoutVerdicts(graded.answers),
    revealedAnswers:
      (withholdKey
        ? null
        : limitKeyToServed(opts.answerKey, graded.servedIds)) ?? deleteField(),
    revealedRubricExamples:
      (withholdKey
        ? null
        : limitKeyToServed(opts.rubricExamples, graded.servedIds)) ??
      deleteField(),
    revealedExplanations:
      (withholdKey
        ? null
        : limitKeyToServed(opts.explanations, graded.servedIds)) ??
      deleteField(),
    revealedRubrics:
      (withhold || !visibilityShowsResponses(opts.visibility)
        ? null
        : limitKeyToServed(opts.rubrics, graded.servedIds)) ?? deleteField(),
  };
}

export function hiddenResultsPatch(
  data: QuizResponse,
  override: Record<string, unknown>
): Record<string, unknown> {
  return {
    resultsOverride: override,
    revealedAnswers: deleteField(),
    revealedRubricExamples: deleteField(),
    revealedExplanations: deleteField(),
    revealedRubrics: deleteField(),
    ...(Array.isArray(data.answers)
      ? { answers: answersWithoutVerdicts(data.answers) }
      : {}),
  };
}

export interface PublishWrite {
  patch: Record<string, unknown>;
  grade: QuizGradeDoc;
}

export function classPublishWriter(
  quizData: QuizData,
  ctx: ResponseGradingContext,
  opts: {
    visibility: QuizScoreVisibility;
    now: number | (() => number);
    showExplanations: boolean;
    session: AnswerHoldSession | undefined;
  }
): (
  data: QuizResponse,
  responseKey: string,
  session?: AnswerHoldSession
) => PublishWrite {
  const { visibility } = opts;
  const clock = opts.now;
  const answers = visibility === 'score-responses-and-answers';
  const answerKey = answers ? buildRevealedAnswers(quizData) : null;
  const rubricExamples = answers ? buildRevealedRubricExamples(quizData) : null;
  const rubrics = visibilityShowsResponses(visibility)
    ? buildRevealedRubrics(quizData)
    : null;
  const explanations =
    answers && opts.showExplanations
      ? buildRevealedExplanations(quizData)
      : null;
  return (data, responseKey, session = opts.session) => {
    const now = typeof clock === 'number' ? clock : clock();
    const graded = gradeResponseForPublish(data, ctx, responseKey);
    const patch = classPublishPatch(data, graded, {
      visibility,
      now,
      session,
      answerKey: withCalcRevealed(
        answerKey,
        ctx.questionsById.values(),
        responseKey,
        data,
        servedModificationLevel(ctx, data)
      ),
      rubricExamples,
      explanations,
      rubrics: revealedRubricsFor(rubrics, servedModificationLevel(ctx, data)),
    });
    return {
      patch,
      grade: quizGradeDoc(
        { ...data, answers: patch.answers },
        graded,
        visibility,
        now
      ),
    };
  };
}
