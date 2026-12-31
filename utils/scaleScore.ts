import type { PaperScore, ScoreSource, WrittenAnswerGrade } from '@/types';
import {
  roundToHundredths,
  samePoints,
} from '@/functions/src/shared/rubricRescore';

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

export const recordedMaximumOf = (grade: RecordedMaximum): RecordedMaximum => ({
  ...(grade.pointsMax !== undefined ? { pointsMax: grade.pointsMax } : {}),
  ...(grade.scaledFrom ? { scaledFrom: grade.scaledFrom } : {}),
});

const trustedPaper = ({ score, max, bubbled }: PaperScore) =>
  max !== undefined &&
  max > 0 &&
  bubbled &&
  bubbled.max > 0 &&
  samePoints(scaledTo(bubbled, max), score)
    ? { max, bubbled }
    : null;

export function paperRecordedMaximum(paper: PaperScore): RecordedMaximum {
  const trusted = trustedPaper(paper);
  if (!trusted) return {};
  return {
    pointsMax: trusted.max,
    ...(trusted.bubbled.max !== trusted.max
      ? { scaledFrom: trusted.bubbled }
      : {}),
  };
}

export const movePaperWithGrade = (
  paper: PaperScore,
  { points, scaledFrom }: ScaledScore,
  newMax: number
): PaperScore => ({
  ...paper,
  score: points,
  max: newMax,
  bubbled: scaledFrom ?? { points, max: newMax },
});

export function scalePaperScore(
  paper: PaperScore,
  oldTotals: number[],
  newMax: number
): PaperScore | null {
  const trusted = trustedPaper(paper);
  if (
    !trusted ||
    newMax <= 0 ||
    trusted.max === newMax ||
    !oldTotals.includes(trusted.max)
  )
    return null;
  return { ...paper, score: scaledTo(trusted.bubbled, newMax), max: newMax };
}
