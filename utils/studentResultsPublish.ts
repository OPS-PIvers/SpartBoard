import {
  deleteField,
  doc,
  getDoc,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { wellFormedGlAnswers } from '@/utils/guidedLearningResponseShape';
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
import {
  glGradeDoc,
  glGradeRef,
  type GlGradeDoc,
} from '@/utils/guidedLearningGradeDocs';
import {
  vaGradeDoc,
  vaGradeRef,
  type VaGradeDoc,
} from '@/utils/videoActivityGradeDocs';

type ShownVisibility = Exclude<QuizScoreVisibility, 'none'>;

export const VA_SESSIONS_COLLECTION = 'video_activity_sessions';
export const GL_SESSIONS_COLLECTION = 'guided_learning_sessions';
const RESPONSES = 'responses';
const MAX_BATCH_WRITES = 400;

export interface PublishForStudentsResult {
  responsesUpdated: number;
  skipped: number;
}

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
    if ((live && !scored) || result.state === 'awaiting-grade') {
      const { isCorrect: _stale, ...rest } = a;
      void _stale;
      return rest;
    }
    return { ...a, isCorrect: result.isCorrect };
  });
  const answered = new Set(representativeAnswers.keys());
  for (const [qId, q] of questionsById) {
    if (!answered.has(qId)) pointsMax += q.points ?? 1;
  }
  const score = awaiting
    ? null
    : pointsMax === 0
      ? 0
      : Math.round((pointsEarned / pointsMax) * 100);
  return { score, answers: gradedAnswers };
}

export function vaSessionShowsResults(
  session: Partial<VideoActivitySession> | undefined
): boolean {
  return (
    !isLiveVideoActivitySession(session) &&
    videoActivityAnswerRules(session ?? null).showResult
  );
}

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

export function vaClassPublishPatcher(
  session: Partial<VideoActivitySession> | undefined,
  questions: VideoActivityQuestion[],
  visibility: QuizScoreVisibility,
  now: number | (() => number)
): (
  data: VideoActivityResponse,
  responseKey: string
) => Record<string, unknown> {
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

export function gradeGuidedLearningResponseForPublish(
  data: GuidedLearningResponse,
  stepsById: ReadonlyMap<string, GuidedLearningStep>,
  gradableCount: number
): { score: number; answers: GuidedLearningResponse['answers'] } {
  const answers = wellFormedGlAnswers(data.answers);
  let correctCount = 0;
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

interface ResponsePatch {
  ref: DocumentReference;
  patch: Record<string, unknown>;
  grade?: { ref: DocumentReference; data: VaGradeDoc | GlGradeDoc };
  clearPublished?: DocumentReference;
}

async function commitPatches(patches: ResponsePatch[]): Promise<void> {
  const step = patches.some((p) => p.grade ?? p.clearPublished)
    ? MAX_BATCH_WRITES / 2
    : MAX_BATCH_WRITES;
  for (let i = 0; i < patches.length; i += step) {
    const batch = writeBatch(db);
    for (const { ref, patch, grade, clearPublished } of patches.slice(
      i,
      i + step
    )) {
      batch.update(ref, patch);
      if (grade) batch.set(grade.ref, grade.data);
      if (clearPublished)
        batch.set(
          clearPublished,
          { isCorrect: deleteField(), grading: deleteField() },
          { merge: true }
        );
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
  buildPatch: (data: T, key: string) => Record<string, unknown>,
  buildGrade?: (
    data: T,
    key: string,
    patch: Record<string, unknown>
  ) => ResponsePatch['grade']
): Promise<PublishForStudentsResult> {
  const snaps = await Promise.all(
    Array.from(new Set(responseKeys)).map((key) =>
      getDoc(responseRef(collectionName, sessionId, key))
    )
  );
  const patches: ResponsePatch[] = [];
  let skipped = 0;
  for (const snap of snaps) {
    const data = snap.exists() ? (snap.data() as T) : null;
    if (!data || typeof data.completedAt !== 'number') {
      skipped += 1;
      continue;
    }
    const patch = buildPatch(data, snap.id);
    patches.push({
      ref: snap.ref,
      patch,
      grade: buildGrade?.(data, snap.id, patch),
    });
  }
  await commitPatches(patches);
  return { responsesUpdated: patches.length, skipped };
}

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
    }),
    (data, key, patch) => ({
      ref: vaGradeRef(sessionId, key),
      data: vaGradeDoc(
        data,
        patch,
        sessionData?.scoreVisibility ?? 'none',
        now
      ),
    })
  );
}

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
  const now = Date.now();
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
    }),
    (data, key, patch) => ({
      ref: glGradeRef(sessionId, key),
      data: glGradeDoc(data, Number(patch.score), now),
    })
  );
}

async function patchResultsOverride(
  collectionName: string,
  sessionId: string,
  responseKeys: string[],
  resultsOverride: unknown
): Promise<void> {
  await commitPatches(
    Array.from(new Set(responseKeys)).map((key) => ({
      ref: responseRef(collectionName, sessionId, key),
      patch: { resultsOverride },
      ...(collectionName === VA_SESSIONS_COLLECTION
        ? { clearPublished: vaGradeRef(sessionId, key) }
        : {}),
    }))
  );
}

export async function hideResultsForStudents(
  collectionName: string,
  sessionId: string,
  responseKeys: string[]
): Promise<void> {
  await patchResultsOverride(collectionName, sessionId, responseKeys, {
    mode: 'hidden',
    publishedAt: Date.now(),
  });
}

async function restoreVaResults(
  sessionId: string,
  responseKeys: string[],
  classVisibility: QuizScoreVisibility
): Promise<void> {
  const now = Date.now();
  const snaps = await Promise.all(
    Array.from(new Set(responseKeys)).map((key) =>
      getDoc(responseRef(VA_SESSIONS_COLLECTION, sessionId, key))
    )
  );
  await commitPatches(
    snaps.map((snap) => {
      const data = snap.data() as VideoActivityResponse;
      return {
        ref: snap.ref,
        patch: { resultsOverride: deleteField() },
        grade: {
          ref: vaGradeRef(sessionId, snap.id),
          data: vaGradeDoc(
            { ...data, resultsOverride: undefined },
            { verdictsWithheld: data.verdictsWithheld },
            classVisibility,
            now
          ),
        },
      };
    })
  );
}

export async function clearResultsOverride(
  collectionName: string,
  sessionId: string,
  responseKeys: string[]
): Promise<void> {
  if (collectionName === VA_SESSIONS_COLLECTION) {
    const session = await getDoc(doc(db, VA_SESSIONS_COLLECTION, sessionId));
    const classVisibility = session.data()?.scoreVisibility as
      QuizScoreVisibility | undefined;
    if (classVisibility && visibilityShowsResponses(classVisibility)) {
      await restoreVaResults(sessionId, responseKeys, classVisibility);
      return;
    }
  }
  await patchResultsOverride(
    collectionName,
    sessionId,
    responseKeys,
    deleteField()
  );
}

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
