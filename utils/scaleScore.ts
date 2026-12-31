import type { ScoreSource, WrittenAnswerGrade } from '@/types';
import { roundToHundredths, samePoints } from '@/utils/rubricRescore';

export interface ScaledScore {
  points: number;
  scaledFrom?: ScoreSource;
}

const scaledTo = (from: ScoreSource, max: number): number =>
  Math.min(max, roundToHundredths((from.points * max) / from.max));

export function scaleScore(
  score: ScaledScore,
  oldMax: number,
  newMax: number
): ScaledScore {
  const { points, scaledFrom } = score;
  if (oldMax <= 0 || newMax <= 0 || oldMax === newMax) return score;
  const from =
    scaledFrom &&
    scaledFrom.max > 0 &&
    samePoints(scaledTo(scaledFrom, oldMax), points)
      ? scaledFrom
      : { points, max: oldMax };
  if (from.points === 0) return { points: 0 };
  if (from.max === newMax) return { points: from.points };
  return { points: scaledTo(from, newMax), scaledFrom: from };
}

export function withScaledFrom<T extends { scaledFrom?: ScoreSource }>(
  value: T,
  scaledFrom: ScoreSource | undefined
): T {
  const { scaledFrom: _previous, ...rest } = value;
  return { ...rest, ...(scaledFrom ? { scaledFrom } : {}) } as T;
}

export type RecordedMaximum = Pick<
  WrittenAnswerGrade,
  'pointsMax' | 'scaledFrom'
>;

export const recordedMaximumOf = (
  grade: Pick<WrittenAnswerGrade, 'pointsMax'>,
  scaledFrom: ScoreSource | undefined
): RecordedMaximum => ({
  ...(grade.pointsMax !== undefined ? { pointsMax: grade.pointsMax } : {}),
  ...(scaledFrom ? { scaledFrom } : {}),
});
