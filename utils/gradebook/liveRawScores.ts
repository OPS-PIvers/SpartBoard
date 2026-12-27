import type {
  GuidedLearningResponse,
  QuizQuestion,
  QuizResponse,
  TurnInStamp,
  VideoActivityQuestion,
  VideoActivityResponse,
} from '@/types';
import type { FibGradingContext } from '@/utils/quizFibAnswers';
import {
  canScoreResponse,
  getEarnedPoints,
  isResponseAwaitingGrade,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { questionPointsFor } from '@/utils/mediaGrading';
import { awardFor, hasNotScored } from '@/utils/quizSectionScoring';
import { dedupeQuestionsById } from '@/utils/quizMaxPoints';
import {
  canScoreVideoActivityResponse,
  gradeVideoActivityAnswer,
  isVideoActivityResponseAwaitingGrade,
  liveScoredResponse,
} from '@/utils/videoActivityGrading';
import type { LiveRawScore } from '@/utils/gradebook/finalScoreOverlay';

export const TURN_IN_SLACK_MS = 15_000;

export function trustedTurnInMs(
  claimed: number | null | undefined,
  stamp: TurnInStamp | undefined
): number | null {
  if (claimed == null) return null;
  if (!stamp || typeof stamp.at !== 'number') return claimed;
  if (stamp.claimed !== claimed) return Math.max(claimed, stamp.at);
  return Math.abs(stamp.at - claimed) <= TURN_IN_SLACK_MS ? claimed : stamp.at;
}

const NOT_SCORED: LiveRawScore = {
  points: null,
  max: null,
  state: 'not-attempted',
  submittedAt: null,
};

export function quizLiveRaw(
  r: QuizResponse,
  questions: QuizQuestion[],
  fibGrading?: FibGradingContext | null,
  paperWrittenQuestionIds?: readonly string[]
): LiveRawScore {
  if (r.status !== 'completed') return NOT_SCORED;
  const deduped = dedupeQuestionsById(questions);
  const submittedAt = trustedTurnInMs(r.submittedAt, r.turnIn);
  if (!canScoreResponse(r, deduped)) return { ...NOT_SCORED, submittedAt };
  const max = deduped.reduce(
    (s, q) => s + questionPointsFor(q, r),
    awardFor(r)
  );
  if (max === 0 && hasNotScored(r))
    return { points: null, max: null, state: 'scored', submittedAt };
  if (isResponseAwaitingGrade(r, deduped, paperWrittenQuestionIds)) {
    return { points: null, max, state: 'awaiting-grade', submittedAt };
  }
  const earned = getEarnedPoints(r, deduped, undefined, fibGrading);
  return {
    points: Number.isFinite(earned) ? earned : 0,
    max,
    state: 'scored',
    submittedAt,
  };
}

export function videoActivityLiveRaw(
  rawResponse: VideoActivityResponse,
  questions: VideoActivityQuestion[],
  live = false
): LiveRawScore {
  const r = live ? liveScoredResponse(rawResponse) : rawResponse;
  if (r.completedAt === null) return NOT_SCORED;
  const submittedAt = trustedTurnInMs(r.completedAt, r.turnIn);
  if (!canScoreVideoActivityResponse(questions, r.answers)) {
    return { ...NOT_SCORED, submittedAt };
  }
  const seen = new Set<string>();
  let points = 0;
  let max = 0;
  for (const q of questions) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    max += q.points ?? 1;
    const a = r.answers.find((x) => x.questionId === q.id);
    if (a)
      points += gradeVideoActivityAnswer(
        q,
        a.answer,
        r.grading?.[q.id]
      ).pointsEarned;
  }
  if (max === 0) return { ...NOT_SCORED, submittedAt };
  if (isVideoActivityResponseAwaitingGrade(questions, r))
    return { points: null, max, state: 'awaiting-grade', submittedAt };
  return { points, max, state: 'scored', submittedAt };
}

export function guidedLearningLiveRaw(
  r: GuidedLearningResponse,
  qCorrect: number,
  questionCount: number
): LiveRawScore {
  if (r.completedAt === null) return NOT_SCORED;
  if (questionCount === 0) return { ...NOT_SCORED, submittedAt: r.completedAt };
  return {
    points: qCorrect,
    max: questionCount,
    state: 'scored',
    submittedAt: r.completedAt,
  };
}
