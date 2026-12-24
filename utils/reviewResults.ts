import type { QuizQuestion, QuizResponse, QuizSession } from '@/types';
import { gameDisplayPoints } from '@/utils/quizGame';
import {
  canScoreResponse,
  getDisplayScore,
  hasNoGradedScore,
  hasNothingScored,
  isGamificationActive,
  isResponseAwaitingGrade,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import type { FibGradingContext } from '@/utils/quizFibAnswers';

type ScoringSession = Pick<
  QuizSession,
  'sessionMode' | 'speedBonusEnabled' | 'streakBonusEnabled'
>;

export function isGameSession(
  session: Pick<QuizSession, 'sessionMode'> | null | undefined
): boolean {
  return session?.sessionMode === 'game';
}

export function resultsInPoints(
  session: ScoringSession | null | undefined
): boolean {
  return isGameSession(session) || isGamificationActive(session);
}

export function isResultsFinished(
  r: QuizResponse,
  session: Pick<QuizSession, 'sessionMode'> | null | undefined
): boolean {
  if (r.status === 'completed') return true;
  return isGameSession(session) && (r.game?.answered ?? 0) > 0;
}

export function canShowResultsScore(
  r: QuizResponse,
  questions: QuizQuestion[],
  session: Pick<QuizSession, 'sessionMode'> | null | undefined
): boolean {
  if (isGameSession(session)) return true;
  return canScoreResponse(r, questions);
}

export function resultsDisplayScore(
  r: QuizResponse,
  questions: QuizQuestion[],
  session: ScoringSession | null | undefined,
  fibGrading?: FibGradingContext | null
): number {
  if (isGameSession(session)) return gameDisplayPoints(r.game?.points ?? 0);
  return getDisplayScore(r, questions, session, fibGrading);
}

export interface ClassAverage {
  average: number | null;
  provisional: boolean;
  skipped: number;
}

export function classStatResponses(
  responses: QuizResponse[],
  questions: QuizQuestion[],
  session: Pick<QuizSession, 'paperWrittenQuestionIds'> | null | undefined,
  finalPctFor?: (r: QuizResponse) => number | null
): QuizResponse[] {
  return responses.filter(
    (r) =>
      (finalPctFor?.(r) ?? null) !== null ||
      !hasNoGradedScore(r, questions, {
        paperWrittenQuestionIds: session?.paperWrittenQuestionIds,
      })
  );
}

export function classAverage(
  scoreable: QuizResponse[],
  questions: QuizQuestion[],
  session:
    | (ScoringSession & Pick<QuizSession, 'paperWrittenQuestionIds'>)
    | null
    | undefined,
  fibGrading: FibGradingContext | null | undefined,
  finalPctFor?: (r: QuizResponse) => number | null
): ClassAverage {
  const finalPct = (r: QuizResponse) =>
    isGamificationActive(session) ? null : (finalPctFor?.(r) ?? null);
  const awaiting = (r: QuizResponse) =>
    finalPct(r) === null &&
    isResponseAwaitingGrade(r, questions, session?.paperWrittenQuestionIds);
  const counted = classStatResponses(scoreable, questions, session, finalPct);
  const skipped =
    scoreable.filter(
      (r) => finalPct(r) !== null || !hasNothingScored(r, questions)
    ).length - counted.length;
  if (counted.length === 0)
    return { average: null, provisional: false, skipped };
  const sum = counted.reduce(
    (total, r) =>
      total +
      (finalPct(r) ?? resultsDisplayScore(r, questions, session, fibGrading)),
    0
  );
  return {
    average: Math.round(sum / counted.length),
    provisional: counted.some(awaiting),
    skipped,
  };
}

export interface FirstTryTally {
  correct: number;
  tried: number;
}

export function gameFirstTry(r: QuizResponse): FirstTryTally {
  const firstTry = r.game?.firstTry ?? {};
  const values = Object.values(firstTry);
  return {
    correct: values.filter((v) => v === true).length,
    tried: values.length,
  };
}

export function classFirstTryAccuracy(
  responses: QuizResponse[]
): number | null {
  let correct = 0;
  let tried = 0;
  for (const r of responses) {
    const t = gameFirstTry(r);
    correct += t.correct;
    tried += t.tried;
  }
  return tried === 0 ? null : Math.round((correct / tried) * 100);
}

export interface ReviewRankRow {
  response: QuizResponse;
  rank: number;
  score: number;
}

export function buildReviewRanking(
  responses: QuizResponse[],
  questions: QuizQuestion[],
  session: ScoringSession | null | undefined,
  fibGrading?: FibGradingContext | null
): ReviewRankRow[] {
  const scored = responses
    .filter(
      (r) =>
        isResultsFinished(r, session) &&
        canShowResultsScore(r, questions, session)
    )
    .map((response) => ({
      response,
      score: resultsDisplayScore(response, questions, session, fibGrading),
    }))
    .sort((a, b) => b.score - a.score);
  let rank = 0;
  return scored.map((row, i) => {
    if (i === 0 || row.score !== scored[i - 1].score) rank = i + 1;
    return { ...row, rank };
  });
}
