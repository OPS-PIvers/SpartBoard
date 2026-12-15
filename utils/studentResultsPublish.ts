import {
  deleteField,
  doc,
  getDoc,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  GuidedLearningResponse,
  GuidedLearningStep,
  QuizScoreVisibility,
  ResultsProtection,
  VideoActivityAnswer,
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
import {
  isLiveVideoActivitySession,
  scoredVideoActivityQuestions,
} from '@/utils/videoActivityLive';
import {
  currentShortAnswerGrading,
  dedupeQuestionsById,
  firstVaAnswers,
  gradeVideoActivityAnswer,
  liveScoredResponse,
} from '@/utils/videoActivityGrading';
import { videoActivityAnswerRules } from '@/utils/videoActivityAnswerRules';
import {
  activeResultsOverride,
  answersWithoutVerdicts,
  visibilityShowsResponses,
} from '@/utils/quizResultsVisibility';
import {
  dedupeStepsById,
  isAnswerCorrect,
} from '@/hooks/useGuidedLearningSession';

type ShownVisibility = Exclude<QuizScoreVisibility, 'none'>;

export const VA_SESSIONS_COLLECTION = 'video_activity_sessions';
export const GL_SESSIONS_COLLECTION = 'guided_learning_sessions';
const RESPONSES = 'responses';
const MAX_BATCH_WRITES = 400;

export interface PublishForStudentsResult {
  responsesUpdated: number;
  skipped: number;
}

/** A step's correct answer as review text; null for steps with no question. */
export function formatCanonicalAnswer(step: GuidedLearningStep): string | null {
  const q = step.question;
  if (!q) return null;
  switch (q.type) {
    case 'multiple-choice':
      return q.correctAnswer ?? null;
    case 'matching':
      if (!q.matchingPairs?.length) return null;
      return q.matchingPairs.map((p) => `${p.left} → ${p.right}`).join('\n');
    case 'sorting':
      if (!q.sortingItems?.length) return null;
      return q.sortingItems.join(' → ');
    default: {
      const _exhaustiveCheck: never = q.type;
      void _exhaustiveCheck;
      return null;
    }
  }
}

/** Grades one VA response the way a class publish does. */
export function gradeVideoActivityResponseForPublish(
  data: VideoActivityResponse,
  questionsById: ReadonlyMap<string, VideoActivityQuestion>,
  live = false
): { score: number | null; answers: VideoActivityAnswer[] } {
  const answers = Array.isArray(data.answers) ? data.answers : [];
  const grading = currentShortAnswerGrading(data);
  let pointsEarned = 0;
  let pointsMax = 0;
  let awaiting = false;
  // The first entry per question counts; a live run counts only what the check callable recorded.
  const representativeAnswers = firstVaAnswers(
    live ? liveScoredResponse({ ...data, answers }).answers : answers
  );
  const gradedAnswers: VideoActivityAnswer[] = answers.map((a) => {
    const q = questionsById.get(a.questionId);
    if (!q) {
      const { isCorrect: _stale, ...rest } = a;
      void _stale;
      return rest;
    }
    const result = gradeVideoActivityAnswer(
      q,
      a.answer,
      grading?.[a.questionId]
    );
    const scored = representativeAnswers.get(a.questionId) === a;
    if (scored) {
      pointsEarned += result.pointsEarned;
      pointsMax += result.pointsMax;
      if (result.state === 'awaiting-grade') awaiting = true;
    }
    // Unmarked short answers, and live entries the check never recorded, carry no verdict.
    if ((live && !scored) || result.state === 'awaiting-grade') {
      const { isCorrect: _stale, ...rest } = a;
      void _stale;
      return rest;
    }
    return { ...a, isCorrect: result.isCorrect };
  });
  // Unanswered questions count toward the denominator, so a blank response scores 0%.
  const answered = new Set(representativeAnswers.keys());
  for (const [qId, q] of questionsById) {
    if (!answered.has(qId)) pointsMax += q.points ?? 1;
  }
  // Like Quiz, a response still owed a mark publishes no score.
  const score = awaiting
    ? null
    : pointsMax === 0
      ? 0
      : Math.round((pointsEarned / pointsMax) * 100);
  return { score, answers: gradedAnswers };
}

/** True when a self-paced session already shows right/wrong as students answer. */
export function vaSessionShowsResults(
  session: Partial<VideoActivitySession> | undefined
): boolean {
  return (
    !isLiveVideoActivitySession(session) &&
    videoActivityAnswerRules(session ?? null).showResult
  );
}

/** Keeps only verdicts the response already carried (live reveals and free identities never get new ones). */
function priorVerdictsOnly(
  graded: VideoActivityAnswer[],
  before: VideoActivityAnswer[] | undefined
): VideoActivityAnswer[] {
  const prior = Array.isArray(before) ? before : [];
  return answersWithoutVerdicts(graded).map((a, i) =>
    typeof prior[i]?.isCorrect === 'boolean'
      ? { ...a, isCorrect: prior[i].isCorrect }
      : a
  );
}

/** Graded answers for the student doc; verdicts kept only where results are shown. */
export function vaPublishedAnswers(
  data: Pick<
    VideoActivityResponse,
    'answers' | 'completedAt' | 'resultsOverride' | 'pin'
  >,
  graded: VideoActivityAnswer[],
  visibility: QuizScoreVisibility,
  now: number,
  sessionShowsResults: boolean,
  responseKey?: string,
  studentUid?: string
): VideoActivityAnswer[] {
  if (typeof data.completedAt !== 'number') {
    return priorVerdictsOnly(graded, data.answers);
  }
  const override = activeResultsOverride(data.resultsOverride, now);
  // A PIN seat, or a uid-keyed seat carrying a PIN (rules allow that only with a pinLoginV1 token).
  const free =
    (typeof data.pin === 'string' && data.pin !== '') ||
    (responseKey !== undefined &&
      studentUid !== undefined &&
      responseKey !== studentUid);
  if (override?.mode === 'hidden') return answersWithoutVerdicts(graded);
  const levelShows = visibilityShowsResponses(
    override?.mode === 'shown' ? override.visibility : visibility
  );
  if (levelShows) return graded;
  return sessionShowsResults && !free
    ? graded
    : priorVerdictsOnly(graded, data.answers);
}

/** True when the published answers dropped a verdict the grader produced. */
export function vaVerdictsWithheld(
  graded: VideoActivityAnswer[],
  published: VideoActivityAnswer[]
): boolean {
  return graded.some(
    (a, i) =>
      typeof a.isCorrect === 'boolean' &&
      typeof published[i]?.isCorrect !== 'boolean'
  );
}

/** The response patch for a VA publish: right/wrong stays off where results stay hidden. */
export function vaPublishPatch(
  data: VideoActivityResponse,
  graded: { score: number | null; answers: VideoActivityAnswer[] },
  opts: {
    visibility: QuizScoreVisibility;
    now: number;
    sessionShowsResults: boolean;
    responseKey: string;
  }
): Record<string, unknown> {
  const answers = vaPublishedAnswers(
    data,
    graded.answers,
    opts.visibility,
    opts.now,
    opts.sessionShowsResults,
    opts.responseKey,
    data.studentUid
  );
  return {
    score: graded.score,
    answers,
    verdictsWithheld: vaVerdictsWithheld(graded.answers, answers)
      ? true
      : deleteField(),
  };
}

/** A VA class publish's per-response patch builder; Publish and the published-score sync share it. */
export function vaClassPublishPatcher(
  session: Partial<VideoActivitySession> | undefined,
  questions: VideoActivityQuestion[],
  visibility: QuizScoreVisibility,
  /** A clock to read per response, or one fixed time. */
  now: number | (() => number)
): (
  data: VideoActivityResponse,
  responseKey: string
) => Record<string, unknown> {
  // Dedupe first-wins before indexing; last-wins can grade against a duplicate's differing correctAnswer.
  const questionsById = new Map(
    scoredVideoActivityQuestions(session, dedupeQuestionsById(questions)).map(
      (q) => [q.id, q]
    )
  );
  const live = isLiveVideoActivitySession(session);
  const sessionShowsResults = vaSessionShowsResults(session);
  return (data, responseKey) =>
    vaPublishPatch(
      data,
      gradeVideoActivityResponseForPublish(data, questionsById, live),
      {
        visibility,
        now: typeof now === 'number' ? now : now(),
        sessionShowsResults,
        responseKey,
      }
    );
}

/** Grades one GL response the way a class publish does. */
export function gradeGuidedLearningResponseForPublish(
  data: GuidedLearningResponse,
  stepsById: ReadonlyMap<string, GuidedLearningStep>,
  gradableCount: number
): { score: number; answers: GuidedLearningResponse['answers'] } {
  const answers = Array.isArray(data.answers) ? data.answers : [];
  let correctCount = 0;
  // First answer per step counts, so a duplicate can't inflate the score.
  const scoredStepIds = new Set<string>();
  const gradedAnswers = answers.map((a) => {
    const step = stepsById.get(a.stepId);
    if (!step || !step.question) return { ...a, isCorrect: null };
    const correct = isAnswerCorrect(step, a.answer);
    if (!scoredStepIds.has(a.stepId)) {
      scoredStepIds.add(a.stepId);
      if (correct) correctCount += 1;
    }
    return { ...a, isCorrect: correct };
  });
  const score =
    gradableCount === 0 ? 0 : Math.round((correctCount / gradableCount) * 100);
  return { score, answers: gradedAnswers };
}

const responseRef = (
  collectionName: string,
  sessionId: string,
  key: string
): DocumentReference => doc(db, collectionName, sessionId, RESPONSES, key);

async function commitPatches(
  patches: { ref: DocumentReference; patch: Record<string, unknown> }[]
): Promise<void> {
  for (let i = 0; i < patches.length; i += MAX_BATCH_WRITES) {
    const batch = writeBatch(db);
    for (const { ref, patch } of patches.slice(i, i + MAX_BATCH_WRITES)) {
      batch.update(ref, patch);
    }
    await batch.commit();
  }
}

function shownOverride(
  visibility: ShownVisibility,
  expiresAt: number | null,
  revealedAnswers: Record<string, string>,
  protection: ResultsProtection | undefined
) {
  return {
    mode: 'shown',
    visibility,
    publishedAt: Date.now(),
    expiresAt,
    ...(visibility === 'score-responses-and-answers'
      ? { revealedAnswers }
      : {}),
    ...(protection ? { protection } : {}),
  };
}

async function publishForStudents<T extends { completedAt: number | null }>(
  collectionName: string,
  sessionId: string,
  responseKeys: string[],
  buildPatch: (data: T, key: string) => Record<string, unknown>
): Promise<PublishForStudentsResult> {
  const snaps = await Promise.all(
    Array.from(new Set(responseKeys)).map((key) =>
      getDoc(responseRef(collectionName, sessionId, key))
    )
  );
  const patches: { ref: DocumentReference; patch: Record<string, unknown> }[] =
    [];
  let skipped = 0;
  for (const snap of snaps) {
    const data = snap.exists() ? (snap.data() as T) : null;
    // Only a finished response can be shown.
    if (!data || typeof data.completedAt !== 'number') {
      skipped += 1;
      continue;
    }
    patches.push({ ref: snap.ref, patch: buildPatch(data, snap.id) });
  }
  await commitPatches(patches);
  return { responsesUpdated: patches.length, skipped };
}

/** Grades and shows results to chosen VA students, independent of the class setting. */
export async function publishVideoActivityResultsForStudents(
  sessionId: string,
  questions: VideoActivityQuestion[],
  responseKeys: string[],
  visibility: ShownVisibility,
  expiresAt: number | null,
  protection?: ResultsProtection
): Promise<PublishForStudentsResult> {
  const sessionSnap = await getDoc(doc(db, VA_SESSIONS_COLLECTION, sessionId));
  const deduped = dedupeQuestionsById(questions);
  const sessionData = sessionSnap.data() as
    Partial<VideoActivitySession> | undefined;
  const scored = scoredVideoActivityQuestions(sessionData, deduped);
  const questionsById = new Map(scored.map((q) => [q.id, q]));
  const live = isLiveVideoActivitySession(sessionData);
  const sessionShowsResults = vaSessionShowsResults(sessionData);
  const now = Date.now();
  const revealedAnswers: Record<string, string> = {};
  for (const q of deduped) revealedAnswers[q.id] = q.correctAnswer;
  return publishForStudents<VideoActivityResponse>(
    VA_SESSIONS_COLLECTION,
    sessionId,
    responseKeys,
    (data, key) => ({
      // The new override replaces the old one, so the level alone decides.
      ...vaPublishPatch(
        { ...data, resultsOverride: undefined },
        gradeVideoActivityResponseForPublish(data, questionsById, live),
        {
          visibility,
          now,
          sessionShowsResults,
          responseKey: key,
        }
      ),
      resultsOverride: shownOverride(
        visibility,
        expiresAt,
        revealedAnswers,
        protection
      ),
    })
  );
}

/** Grades and shows results to chosen GL students, independent of the class setting. */
export async function publishGuidedLearningResultsForStudents(
  sessionId: string,
  steps: GuidedLearningStep[],
  responseKeys: string[],
  visibility: ShownVisibility,
  expiresAt: number | null,
  protection?: ResultsProtection
): Promise<PublishForStudentsResult> {
  const deduped = dedupeStepsById(steps);
  const stepsById = new Map(deduped.map((s) => [s.id, s]));
  const gradableCount = deduped.filter((s) => !!s.question).length;
  const revealedAnswers: Record<string, string> = {};
  for (const s of deduped) {
    const formatted = formatCanonicalAnswer(s);
    if (formatted !== null) revealedAnswers[s.id] = formatted;
  }
  return publishForStudents<GuidedLearningResponse>(
    GL_SESSIONS_COLLECTION,
    sessionId,
    responseKeys,
    (data) => ({
      ...gradeGuidedLearningResponseForPublish(data, stepsById, gradableCount),
      resultsOverride: shownOverride(
        visibility,
        expiresAt,
        revealedAnswers,
        protection
      ),
    })
  );
}

/** Hides results from chosen students even when the class is published. */
export async function hideResultsForStudents(
  collectionName: string,
  sessionId: string,
  responseKeys: string[]
): Promise<void> {
  await commitPatches(
    Array.from(new Set(responseKeys)).map((key) => ({
      ref: responseRef(collectionName, sessionId, key),
      patch: { resultsOverride: { mode: 'hidden', publishedAt: Date.now() } },
    }))
  );
}

/** Returns chosen students to the class setting. */
export async function clearResultsOverride(
  collectionName: string,
  sessionId: string,
  responseKeys: string[]
): Promise<void> {
  await commitPatches(
    Array.from(new Set(responseKeys)).map((key) => ({
      ref: responseRef(collectionName, sessionId, key),
      patch: { resultsOverride: deleteField() },
    }))
  );
}

/** Lets a locked-out student back into their results; one more tab-away locks them again. */
export async function unlockResultsForStudent(
  collectionName: string,
  sessionId: string,
  responseKey: string
): Promise<void> {
  const ref = responseRef(collectionName, sessionId, responseKey);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Student response not found.');
  const prev =
    (snap.data() as { resultsTabWarnings?: number }).resultsTabWarnings ?? 0;
  await commitPatches([
    {
      ref,
      patch: {
        resultsTabWarnings: Math.max(0, prev - 1),
        resultsLockedOut: false,
        resultsLockedOutAt: deleteField(),
      },
    },
  ]);
}
