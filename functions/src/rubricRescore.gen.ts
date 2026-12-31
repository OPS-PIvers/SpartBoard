// Generated from utils/rubricRescore.ts by tests/serverMirrorParity.test.ts; rerun it with UPDATE_RUBRIC_RESCORE_COPY=1.
export interface RescoreLevel {
  id: string;
  points: number;
}

export interface RescoreCriterion {
  id: string;
  levels: RescoreLevel[];
}

export interface RescoreRubric {
  criteria: RescoreCriterion[];
  totalPoints?: number;
  scale?: number[];
}

export interface RescoreScore {
  criterionId: string;
  levelId: string;
  points: number;
}

export interface RescoreGrade {
  pointsAwarded: number;
  rubricScores?: RescoreScore[];
}

export const roundToHundredths = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

export const rubricMaxPoints = (rubric: RescoreRubric): number =>
  rubric.criteria.reduce(
    (sum, c) => sum + c.levels.reduce((max, l) => Math.max(max, l.points), 0),
    0
  );

export const sumRubricScorePoints = (
  scores: RescoreScore[] | undefined
): number =>
  (scores ?? []).reduce(
    (total, s) => total + (Number.isFinite(s.points) ? s.points : 0),
    0
  );

const isTotalPoints = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1;

export const rubricTotalPoints = (rubric: RescoreRubric): number =>
  isTotalPoints(rubric.totalPoints)
    ? rubric.totalPoints
    : rubricMaxPoints(rubric);

export const rubricScale = (rubric: RescoreRubric): number[] | null => {
  const { scale } = rubric;
  if (!Array.isArray(scale)) return null;
  if (scale.length !== rubricMaxPoints(rubric) + 1) return null;
  return scale.every(
    (p) => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 100
  )
    ? scale
    : null;
};

export const rubricConverts = (rubric: RescoreRubric): boolean =>
  rubricScale(rubric) !== null ||
  rubricTotalPoints(rubric) !== rubricMaxPoints(rubric);

export const rubricScorePercent = (
  rubric: RescoreRubric,
  rubricScore: number
): number => {
  const max = rubricMaxPoints(rubric);
  if (max <= 0 || !Number.isFinite(rubricScore)) return 0;
  const clamped = Math.max(0, Math.min(max, rubricScore));
  const scale = rubricScale(rubric);
  if (!scale) return (clamped / max) * 100;
  const low = Math.floor(clamped);
  const high = Math.ceil(clamped);
  return scale[low] + (scale[high] - scale[low]) * (clamped - low);
};

export const rubricScoreToScore = (
  rubric: RescoreRubric,
  rubricScore: number
): number =>
  rubricConverts(rubric)
    ? roundToHundredths(
        (rubricScorePercent(rubric, rubricScore) / 100) *
          rubricTotalPoints(rubric)
      )
    : rubricScore;

export const rubricScoresToScore = (
  rubric: RescoreRubric,
  scores: RescoreScore[] | undefined
): number =>
  scores?.length ? rubricScoreToScore(rubric, sumRubricScorePoints(scores)) : 0;

export const criterionMaxPoints = (criterion: RescoreCriterion): number =>
  criterion.levels.reduce((max, l) => Math.max(max, l.points), 0);

export const scalePoints = (
  from: { points: number; max: number },
  max: number
): number => Math.min(max, roundToHundredths((from.points * max) / from.max));

export const samePoints = (a: number, b: number): boolean =>
  Math.abs(a - b) < 0.005;

export const scoredFromLevels = (
  befores: RescoreRubric[],
  grade: RescoreGrade
): boolean => {
  if (!grade.rubricScores?.length) return false;
  const sum = sumRubricScorePoints(grade.rubricScores);
  return (
    samePoints(grade.pointsAwarded, sum) ||
    befores.some((b) =>
      samePoints(grade.pointsAwarded, rubricScoreToScore(b, sum))
    )
  );
};

export const rescoreRubricGrades = <G extends RescoreGrade>(
  before: RescoreRubric | RescoreRubric[],
  after: RescoreRubric,
  grading: Record<string, G>,
  isFromLevels: (grade: G, befores: RescoreRubric[]) => boolean = (g, b) =>
    scoredFromLevels(b, g)
): Array<[string, G]> => {
  const levelPoints = (r: RescoreRubric) =>
    new Map(
      r.criteria.flatMap((c) =>
        c.levels.map((l): [string, number] => [`${c.id}|${l.id}`, l.points])
      )
    );
  const oldPoints = (Array.isArray(before) ? before : [before]).map(
    levelPoints
  );
  const befores = Array.isArray(before) ? before : [before];
  const converts = rubricConverts(after) || befores.some(rubricConverts);
  const newPoints = levelPoints(after);
  const newMax = new Map(
    after.criteria.map((c) => [c.id, criterionMaxPoints(c)])
  );
  const out: Array<[string, G]> = [];
  for (const [key, grade] of Object.entries(grading)) {
    if (!grade.rubricScores?.some((s) => newMax.has(s.criterionId))) continue;
    let delta = 0;
    const rubricScores = grade.rubricScores.map((s) => {
      const id = `${s.criterionId}|${s.levelId}`;
      const now = newPoints.get(id);
      const max = newMax.get(s.criterionId);
      if (now === undefined && max !== undefined && s.points > max) {
        delta += max - s.points;
        return { ...s, points: max };
      }
      if (
        now === undefined ||
        now === s.points ||
        !oldPoints.some((m) => m.get(id) === s.points)
      )
        return s;
      delta += now - s.points;
      return { ...s, points: now };
    });
    const unchanged = rubricScores.every(
      (s, i) => s === grade.rubricScores?.[i]
    );
    if (!converts) {
      if (delta === 0 && unchanged) continue;
      out.push([
        key,
        {
          ...grade,
          rubricScores,
          pointsAwarded: Math.max(0, grade.pointsAwarded + delta),
        },
      ]);
      continue;
    }
    const pointsAwarded = isFromLevels(grade, befores)
      ? rubricScoresToScore(after, rubricScores)
      : grade.pointsAwarded;
    if (unchanged && samePoints(pointsAwarded, grade.pointsAwarded)) continue;
    out.push([key, { ...grade, rubricScores, pointsAwarded }]);
  }
  return out;
};

export const scoredFromLevelsAt = (
  befores: RescoreRubric[],
  grade: RescoreGrade,
  total: number | null
): boolean =>
  !!grade.rubricScores?.length &&
  befores.some(
    (b) =>
      (total === null || samePoints(rubricTotalPoints(b), total)) &&
      samePoints(
        grade.pointsAwarded,
        rubricScoreToScore(b, sumRubricScorePoints(grade.rubricScores))
      )
  );

export const rescoreGradeToTotal = <G extends RescoreGrade>(
  before: RescoreRubric[],
  after: RescoreRubric,
  grade: G,
  oldMax: number | null
): G | null => {
  const fromLevels = scoredFromLevelsAt(before, grade, oldMax);
  const rescored = rescoreRubricGrades(
    before,
    after,
    { grade },
    () => fromLevels
  )[0]?.[1];
  const newMax = rubricTotalPoints(after);
  if (
    fromLevels ||
    oldMax === null ||
    oldMax <= 0 ||
    newMax <= 0 ||
    samePoints(oldMax, newMax)
  )
    return rescored ?? null;
  const pointsAwarded = Math.min(
    newMax,
    roundToHundredths((grade.pointsAwarded * newMax) / oldMax)
  );
  if (!rescored && samePoints(pointsAwarded, grade.pointsAwarded)) return null;
  return { ...(rescored ?? grade), pointsAwarded };
};
