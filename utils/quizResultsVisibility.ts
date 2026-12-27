import {
  withoutAnswerVerdict,
  type AnswerVerdictFields,
} from '@/utils/quizAnswerVerdict';
import type {
  QuizResponse,
  QuizResultsOverride,
  QuizScoreVisibility,
  QuizSession,
  ResultsProtection,
  RevealedExplanations,
  RevealedRubricExamples,
  RevealedRubrics,
} from '@/types';

export type ResultsOverrideState = 'follows' | 'shown' | 'hidden' | 'expired';

export interface EffectiveResultsVisibility {
  visibility: QuizScoreVisibility;
  publishedAt?: number;
  source: 'class' | 'student';
  revealedAnswers?: Record<string, string>;
  revealedRubricExamples?: RevealedRubricExamples;
  revealedRubrics?: RevealedRubrics;
  revealedExplanations?: RevealedExplanations;
  protection?: ResultsProtection;
}

type SessionPublication = Pick<
  QuizSession,
  | 'scoreVisibility'
  | 'scorePublishedAt'
  | 'revealedAnswers'
  | 'showScoreOnSubmit'
  | 'showRightWrongOnSubmit'
  | 'protection'
>;
type ResponsePublication = Pick<
  QuizResponse,
  | 'resultsOverride'
  | 'revealedAnswers'
  | 'revealedRubricExamples'
  | 'revealedRubrics'
  | 'revealedExplanations'
> &
  Partial<Pick<QuizResponse, 'score' | 'status'>> & {
    answers?: ReadonlyArray<{ isCorrect?: boolean | null }>;
  };

export const isResultsOverrideExpired = (
  override: QuizResultsOverride,
  now: number
): boolean =>
  typeof override.expiresAt === 'number' && override.expiresAt <= now;

export const activeResultsOverride = <T extends QuizResultsOverride>(
  override: T | undefined | null,
  now: number
): T | null =>
  override && !isResultsOverrideExpired(override, now) ? override : null;

export const resultsOverrideState = (
  override: QuizResultsOverride | undefined | null,
  now: number = Date.now()
): ResultsOverrideState => {
  if (!override) return 'follows';
  if (isResultsOverrideExpired(override, now)) return 'expired';
  return override.mode;
};

export const classResultsVisibility = (
  session: SessionPublication | null | undefined
): QuizScoreVisibility => {
  return session?.scoreVisibility ?? 'none';
};

export const visibilityShowsResponses = (
  visibility: QuizScoreVisibility | null | undefined
): boolean =>
  visibility === 'score-and-responses' ||
  visibility === 'score-responses-and-answers';

export function answersWithoutVerdicts<T extends AnswerVerdictFields>(
  answers: T[]
): T[] {
  return answers.map((a) => withoutAnswerVerdict(a) as T);
}

const hasVerdicts = (
  answers: ReadonlyArray<{ isCorrect?: boolean | null }> | undefined
) => !!answers?.some((a) => typeof a.isCorrect === 'boolean');

export const resolveResultsVisibility = (
  session: SessionPublication | null | undefined,
  response: ResponsePublication | null | undefined,
  now: number = Date.now()
): EffectiveResultsVisibility => {
  const override = activeResultsOverride(response?.resultsOverride, now);
  if (override) {
    if (override.mode === 'hidden') {
      return { visibility: 'none', source: 'student' };
    }
    return {
      visibility: override.visibility,
      publishedAt: override.publishedAt,
      source: 'student',
      protection: override.protection ?? session?.protection,
      revealedAnswers:
        override.visibility === 'score-responses-and-answers'
          ? (override.revealedAnswers ?? {})
          : undefined,
      revealedRubricExamples:
        override.visibility === 'score-responses-and-answers'
          ? override.revealedRubricExamples
          : undefined,
      revealedRubrics: visibilityShowsResponses(override.visibility)
        ? override.revealedRubrics
        : undefined,
      revealedExplanations:
        override.visibility === 'score-responses-and-answers'
          ? override.revealedExplanations
          : undefined,
    };
  }
  const visibility = classResultsVisibility(session);
  if (visibility === 'none') {
    const scored =
      session?.showScoreOnSubmit === true &&
      response?.status === 'completed' &&
      typeof response.score === 'number';
    if (!scored) return { visibility: 'none', source: 'class' };
    return {
      visibility:
        session?.showRightWrongOnSubmit === true &&
        hasVerdicts(response?.answers)
          ? 'score-and-responses'
          : 'score-only',
      source: 'class',
    };
  }
  return {
    visibility,
    publishedAt: session?.scorePublishedAt,
    source: 'class',
    protection: session?.protection,
    revealedAnswers:
      visibility === 'score-responses-and-answers'
        ? (response?.revealedAnswers ?? session?.revealedAnswers ?? {})
        : undefined,
    revealedRubricExamples:
      visibility === 'score-responses-and-answers'
        ? response?.revealedRubricExamples
        : undefined,
    revealedRubrics: visibilityShowsResponses(visibility)
      ? response?.revealedRubrics
      : undefined,
    revealedExplanations:
      visibility === 'score-responses-and-answers'
        ? response?.revealedExplanations
        : undefined,
  };
};

export type ResultsExpiryPreset = 'none' | 'today' | '3days' | '1week';

export const resultsExpiryFromPreset = (
  preset: ResultsExpiryPreset,
  now: number = Date.now()
): number | null => {
  const DAY = 24 * 60 * 60 * 1000;
  switch (preset) {
    case 'none':
      return null;
    case 'today': {
      const end = new Date(now);
      end.setHours(23, 59, 59, 999);
      return end.getTime();
    }
    case '3days':
      return now + 3 * DAY;
    case '1week':
      return now + 7 * DAY;
  }
};

export function publishedScorePoints(
  response: Partial<
    Pick<QuizResponse, 'score' | 'scorePoints' | 'completedAttempts'>
  >
): { earned: number; possible: number } | null {
  const points = response.scorePoints;
  if (typeof response.score !== 'number' || !points) return null;
  if (points.attempt !== (response.completedAttempts ?? 0)) return null;
  const { earned, possible } = points;
  if (typeof earned !== 'number' || typeof possible !== 'number') return null;
  if (!(possible > 0) || earned < 0 || earned > possible) return null;
  return Math.round((earned / possible) * 100) === response.score
    ? { earned, possible }
    : null;
}

export function formatScorePoints(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function resultsPublishedToStudent(
  session: Parameters<typeof resolveResultsVisibility>[0],
  response: Parameters<typeof resolveResultsVisibility>[1]
): boolean {
  const published = resolveResultsVisibility(session, response);
  return published.source === 'student'
    ? published.visibility !== 'none'
    : (session?.scoreVisibility ?? 'none') !== 'none';
}

export function contentReviewKey(
  session: Parameters<typeof resolveResultsVisibility>[0] & {
    status?: string;
  },
  response:
    | (Parameters<typeof resolveResultsVisibility>[1] & { status?: string })
    | null
): string {
  if (session?.status === 'ended') return 'ended';
  return response?.status === 'completed' &&
    visibilityShowsResponses(
      resolveResultsVisibility(session, response).visibility
    )
    ? 'review'
    : '';
}
