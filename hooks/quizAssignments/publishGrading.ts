import { answerVerdict, withoutAnswerVerdict } from '@/utils/quizAnswerVerdict';
import {
  calcAttemptKey,
  calcModifiedNeedsAnswer,
  formatCalcAnswer,
  isCalcQuestion,
  withCalcValues,
} from '@/utils/quizCalculated';
import { deleteField } from 'firebase/firestore';
import {
  modificationLevelOf,
  modifiedPartsFor,
  withModificationLevel,
  type ServedModificationLevel,
} from '@/utils/quizModificationLevels';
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
import { gradeAnswer, isPaperWrittenSlotAwaiting } from '../useQuizSession';
/** Per-quiz sidecars at publish, keyed by BCP-47 code. */
export type QuizTranslationsByLocale = Record<string, QuizTranslation>;

/**
 * Review AND staleness are both gated here, at publish (§4.3): a question is
 * projected for a locale only when the teacher reviewed it and the sidecar's
 * recorded hash still matches the live English body. `freshQuestionIdsByLocale`
 * is computed by the caller, which holds the quiz body and can await the hash.
 */
export function selectQuestionTranslations(
  questionId: string,
  translations: QuizTranslationsByLocale | undefined,
  freshQuestionIdsByLocale?: Record<string, ReadonlySet<string>>,
  /** The English question, so a FIB entry missing its answer key falls back. */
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

/** Teacher-only inputs `gradeResponseForPublish` needs beyond the response itself. */
export interface ResponseGradingContext {
  questionsById: Map<string, QuizQuestion>;
  overridesByStudentUid: Record<string, StudentOverride>;
  servedLanguageByStudentUid: Record<string, string>;
  localizedFibAnswers: Record<string, Record<string, string[]>>;
  /** Served locales graded with typo leniency. */
  lenientFibLocales?: string[];
  /** The session's sections; a choose-N section leaves unchosen questions out (E14). */
  sections?: QuizSessionSection[];
  /** Hybrid paper quiz: an unscanned written answer holds the score. */
  paperWrittenQuestionIds?: string[];
  /** Bank-draw assignment: a response with no served-question snapshot gets no answer key. */
  bankDraw?: boolean;
  /** Student-paced, the only pace that shows the modified prompt. */
  modifiedWording?: boolean;
  /** Write per-question points and choose-all marks. */
  answerPoints?: boolean;
}

/** The Modified version this student was shown of each question; 0 for the original. */
export function servedModificationLevel(
  ctx: Pick<
    ResponseGradingContext,
    'overridesByStudentUid' | 'modifiedWording'
  >,
  studentUid: string
): ServedModificationLevel {
  return ctx.modifiedWording === true
    ? modificationLevelOf(ctx.overridesByStudentUid[studentUid])
    : 0;
}

export function buildResponseGradingContext(
  quizData: QuizData,
  assignmentData: Record<string, unknown> | undefined
): ResponseGradingContext {
  // Dedupe first-wins (matches session creation) — last-wins can grade against a duplicate's differing correctAnswer.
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
    // The assignment doc never stores bankSlots; resolvedDriveFileId is written iff the session draws from banks.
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

/** Every question's answer text, as published at the answers level. */
export function buildRevealedAnswers(
  quizData: QuizData
): Record<string, string> {
  const revealed: Record<string, string> = {};
  // First-wins, matching buildResponseGradingContext — the revealed answer must match what the student was graded against.
  for (const q of dedupeQuestionsById(quizData.questions))
    // A random-number answer is added per student by `withCalcRevealed`.
    if (!isCalcQuestion(q)) revealed[q.id] = revealValueFor(q);
  return revealed;
}

/** The published key for one student: each random-number question's answer from their own numbers. */
export function withCalcRevealed(
  answerKey: Record<string, string> | null,
  questions: Iterable<QuizQuestion>,
  responseKey: string,
  response: Pick<QuizResponse, 'status' | 'completedAttempts'> &
    Partial<Pick<QuizResponse, 'joinedAt'>>,
  /** The Modified version the student gets of each question. */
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

/** Scoring-guide example responses by question, published with the answer key; null when there are none. */
export function buildRevealedRubricExamples(
  quizData: QuizData
): RevealedRubricExamples | null {
  const out: RevealedRubricExamples = {};
  for (const q of dedupeQuestionsById(quizData.questions)) {
    if (!q.rubricSnapshot) continue;
    // Modified-rubric criteria carry their own ids, so every level shares the question's map.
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

/** Both versions of each hidden rubric; `revealedRubricsFor` picks the one a student gets. */
export type HiddenRubrics = Record<
  string,
  { rubric: Rubric; modified?: Rubric; level2?: Rubric }
>;

/** Full rubrics the teacher hid while answering, without examples; null when every rubric was shown. */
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

/** One student's copy: their level's modified rubric (Level 2 falls back to Level 1), else the original. */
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

/** Question ids this student was served: their snapshot or override subset, else null (the full quiz). */
function baseServedQuestionIds(
  data: QuizResponse,
  ctx: ResponseGradingContext
): Set<string> | null {
  // Prefer the response doc's own snapshot; the live override map reflects current targeting, not what they were dealt.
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

/** Question ids that count for this student (served, minus unchosen choose-N questions); null means the full quiz. */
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

/** Keeps only the entries for questions this student was served; null servedIds keeps all. */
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

/** One response graded for publishing; `score` and `points` are null while a slot awaits a teacher grade. */
export interface PublishGrade {
  score: number | null;
  answers: QuizResponseAnswer[];
  points?: QuizScorePoints | null;
  /** Questions whose key this student may see; null means the full quiz. */
  servedIds?: ReadonlySet<string> | null;
}

/** Grades one response for publishing; `score` is null while a slot awaits a teacher grade. */
export function gradeResponseForPublish(
  data: QuizResponse,
  ctx: ResponseGradingContext,
  /** The response doc id; fixes each student's random numbers. */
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
  // The key covers every served question, unchosen choose-N ones included; a bank draw with no snapshot gets none.
  const keyServedIds =
    ctx.bankDraw && !baseServed ? new Set<string>() : baseServed;
  // Teacher-side truth only: never the client-asserted `response.locale`.
  const servedLocale =
    overridesByStudentUid[data.studentUid]?.language ??
    servedLanguageByStudentUid[data.studentUid] ??
    undefined;
  let pointsEarned = 0;
  let pointsMax = 0;
  // Set when any answered slot is still owed a teacher grade (ungraded
  // written response, or a rubric with criteria left unscored). Such a
  // response gets its `answers` refreshed but NO published `score` —
  // the ungraded slot counts as 0 here, so publishing now would show
  // the student a grade the teacher hasn't finished awarding.
  let awaitingGrade = false;
  // Pick one representative answer per questionId — highest takeIndex
  // wins, ties (equal or absent takeIndex, e.g. an arrayUnion race)
  // broken by earliest answeredAt — so a duplicate answer can't
  // inflate pointsEarned and pointsMax. Each answer is still graded
  // for its `isCorrect` flag, but only the representative contributes
  // to the totals — matching the dedup already applied in the
  // unanswered loop below and mirroring the identical guard in
  // `useVideoActivityAssignments.publishAssignmentScores` (#1728,
  // #1787, #1803).
  const representativeAnswers = selectRepresentativeAnswers(answers);
  const gradedAnswers: QuizResponseAnswer[] = answers.map((a) => {
    const q = questionsById.get(a.questionId);
    if (!q) {
      // Question deleted between submission and publish — we can't
      // claim correctness any more. Strip any stale `isCorrect`
      // from a prior publish so the response doesn't carry a
      // value the canonical quiz no longer supports.
      return withoutAnswerVerdict(a);
    }
    // Pull manual grades for written types so a teacher's stored
    // grade survives the archive snapshot. Without this, archiving
    // a quiz that contained essays would freeze them at 0 points
    // and the archive would silently disagree with the live results
    // view forever after.
    const manualGrade = scoringGradeFor(data.grading, q);
    const level = servedModificationLevel(ctx, data.studentUid);
    const levelled = withModificationLevel(q, level);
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
      // Only the graded answer per served question gets a verdict, so extra entries can't probe the key.
      return withoutAnswerVerdict(a);
    }
    if (!servedIds || servedIds.has(a.questionId)) {
      pointsEarned += result.pointsEarned;
      pointsMax += result.pointsMax;
      // An ungraded extra answer in a choose-N section is not scored, so it can't hold the score.
      if (result.state === 'awaiting-grade') awaitingGrade = true;
    }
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
  // Count questions the student didn't answer toward the denominator
  // so a blank response scores 0%, not undefined. Use a Set lookup
  // (O(Q) total) rather than `answers.some(...)` per question (O(Q*A))
  // — the inner `.some` would otherwise become a noticeable stall on
  // PLC-shared assignments with hundreds of submissions × dozens of
  // questions.
  //
  // Iterate questionsById (already deduped) rather than the raw
  // quizData.questions array. A duplicate question id in the raw array
  // (possible when a Drive export writes the same question twice via an
  // arrayUnion-style race) would cause pointsMax to count the same
  // question's points more than once, inflating the denominator and
  // deflating every student's published score. Mirrors the identical
  // fix in publishAssignmentScores for Video Activity (#1728, #1787).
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
  for (const [qId, q] of questionsById) {
    if (servedIds && !servedIds.has(qId)) continue;
    if (!answeredQuestionIds.has(qId)) {
      pointsMax += q.points ?? 1;
    }
  }
  const score =
    pointsMax === 0 ? 0 : Math.round((pointsEarned / pointsMax) * 100);
  if (awaitingGrade)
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

/** Rewrites a key already on a response after its counted set changed; keeps each key limited to what was served. */
export function refreshedKeyFields(
  data: QuizResponse,
  graded: PublishGrade,
  quiz: QuizData,
  responseKey: string,
  ctx: Pick<
    ResponseGradingContext,
    'overridesByStudentUid' | 'modifiedWording'
  >,
  /** The class publish shows the key (rescoreReveals); a top-level key field alone proves nothing. */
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
        servedModificationLevel(ctx, data.studentUid)
      )
  );
  refresh(
    'revealedRubricExamples',
    classKey && data.revealedRubricExamples != null,
    override?.revealedRubricExamples != null,
    () => buildRevealedRubricExamples(quiz)
  );
  // Rubrics ride every level that shows responses, so a held copy is refreshed wherever it is.
  refresh(
    'revealedRubrics',
    data.revealedRubrics != null,
    override?.revealedRubrics != null,
    () =>
      revealedRubricsFor(
        buildRevealedRubrics(quiz),
        servedModificationLevel(ctx, data.studentUid)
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

/** The score fields a publish writes; both clear while a slot awaits a grade. */
export function publishScoreFields(graded: PublishGrade): {
  score: number | ReturnType<typeof deleteField>;
  scorePoints: QuizScorePoints | ReturnType<typeof deleteField>;
} {
  return {
    score: graded.score ?? deleteField(),
    scorePoints: graded.points ?? deleteField(),
  };
}

/** True when a class publish must keep the key and verdicts off a response: an open attempt or a hidden student. */
export function withholdsPublishedResults(
  data: QuizResponse,
  now: number
): boolean {
  return (
    data.status !== 'completed' ||
    activeResultsOverride(data.resultsOverride, now)?.mode === 'hidden'
  );
}

/** What a rescore may leave on a response, from the teacher's publication alone: never from verdicts or key fields a student wrote. */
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
  // Right/wrong on submit: the server graded this attempt before any publish.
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

/** True when any answer carries a right/wrong verdict. */
export function hasVerdicts(data: QuizResponse): boolean {
  return wellFormedAnswers(data.answers).some(
    (a) => typeof a.isCorrect === 'boolean'
  );
}

/** The answers a rescore writes: new verdicts where shown, verdicts stripped where a student planted them, else nothing. */
export function verdictsPatch(
  data: QuizResponse,
  graded: PublishGrade,
  shown: boolean
): QuizResponseAnswer[] | null {
  if (!hasVerdicts(data)) return null;
  return shown ? graded.answers : answersWithoutVerdicts(graded.answers);
}

/** One response's class-publish patch; the key lives on each response, never the session (D4). */
export function classPublishPatch(
  data: QuizResponse,
  graded: PublishGrade,
  opts: {
    visibility: QuizScoreVisibility;
    now: number;
    answerKey: Record<string, string> | null;
    rubricExamples: RevealedRubricExamples | null;
    explanations: RevealedExplanations | null;
    /** Hidden rubrics; kept only where this publish shows responses. */
    rubrics: RevealedRubrics | null;
  }
): Record<string, unknown> {
  const withhold = withholdsPublishedResults(data, opts.now);
  const override = activeResultsOverride(data.resultsOverride, opts.now);
  // Right/wrong stays off the student-readable doc unless the class or this student's own publish shows responses.
  const keepVerdicts =
    !withhold &&
    (visibilityShowsResponses(opts.visibility) ||
      (override?.mode === 'shown' &&
        visibilityShowsResponses(override.visibility)));
  return {
    // `deleteField()` so a stale score can't linger once a slot awaits grading.
    ...publishScoreFields(graded),
    answers: keepVerdicts
      ? graded.answers
      : answersWithoutVerdicts(graded.answers),
    revealedAnswers:
      (withhold ? null : limitKeyToServed(opts.answerKey, graded.servedIds)) ??
      deleteField(),
    revealedRubricExamples:
      (withhold
        ? null
        : limitKeyToServed(opts.rubricExamples, graded.servedIds)) ??
      deleteField(),
    revealedExplanations:
      (withhold
        ? null
        : limitKeyToServed(opts.explanations, graded.servedIds)) ??
      deleteField(),
    revealedRubrics:
      (withhold || !visibilityShowsResponses(opts.visibility)
        ? null
        : limitKeyToServed(opts.rubrics, graded.servedIds)) ?? deleteField(),
  };
}

/** Hiding a student also pulls the key and right/wrong an earlier class publish wrote. */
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

/** The class publish's per-response patch builder; Publish and the published-score sync share it. */
export function classPublishPatcher(
  quizData: QuizData,
  ctx: ResponseGradingContext,
  opts: {
    visibility: QuizScoreVisibility;
    /** A clock to read per response, or one fixed time. */
    now: number | (() => number);
    /** The assignment's own `sessionOptions.showExplanations`. */
    showExplanations: boolean;
  }
): (data: QuizResponse, responseKey: string) => Record<string, unknown> {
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
  return (data, responseKey) =>
    classPublishPatch(data, gradeResponseForPublish(data, ctx, responseKey), {
      visibility,
      now: typeof clock === 'number' ? clock : clock(),
      answerKey: withCalcRevealed(
        answerKey,
        ctx.questionsById.values(),
        responseKey,
        data,
        servedModificationLevel(ctx, data.studentUid)
      ),
      rubricExamples,
      explanations,
      rubrics: revealedRubricsFor(
        rubrics,
        servedModificationLevel(ctx, data.studentUid)
      ),
    });
}
