// Server mirror of the Rubric score conversion in utils/rubricPoints.ts; tests/utils/rubricScoreConversion.test.ts holds the two together.

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const criteriaOf = (rubric: unknown): Record<string, unknown>[] =>
  isRecord(rubric) && Array.isArray(rubric.criteria)
    ? (rubric.criteria as unknown[]).filter(isRecord)
    : [];

/** Sum of each criterion's highest level points. */
export function rubricMaxOf(rubric: unknown): number {
  let total = 0;
  for (const c of criteriaOf(rubric)) {
    let top = 0;
    for (const l of Array.isArray(c.levels) ? (c.levels as unknown[]) : []) {
      const p = isRecord(l) ? l.points : undefined;
      if (typeof p === 'number' && Number.isFinite(p)) top = Math.max(top, p);
    }
    total += top;
  }
  return total;
}

/** The teacher's Total points, else the criteria total. */
export function rubricTotalPointsOf(rubric: unknown): number {
  const typed = isRecord(rubric) ? rubric.totalPoints : undefined;
  return typeof typed === 'number' && Number.isInteger(typed) && typed >= 1
    ? typed
    : rubricMaxOf(rubric);
}

function scaleOf(rubric: unknown): number[] | null {
  if (!isRecord(rubric) || !Array.isArray(rubric.scale)) return null;
  if (!criteriaOf(rubric).some((c) => c.guide)) return null;
  const scale = rubric.scale as unknown[];
  if (scale.length !== rubricMaxOf(rubric) + 1) return null;
  return scale.every(
    (p) => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 100
  )
    ? (scale as number[])
    : null;
}

/** A Rubric score converted to the Score, out of the rubric's Total points. */
export function rubricScoreToScoreOf(
  rubric: unknown,
  rubricScore: number
): number {
  const max = rubricMaxOf(rubric);
  const total = rubricTotalPointsOf(rubric);
  const scale = scaleOf(rubric);
  if (!scale && total === max) return rubricScore;
  if (max <= 0 || !Number.isFinite(rubricScore)) return 0;
  const clamped = Math.max(0, Math.min(max, rubricScore));
  const low = Math.floor(clamped);
  const percent = scale
    ? scale[low] + (scale[Math.ceil(clamped)] - scale[low]) * (clamped - low)
    : (clamped / max) * 100;
  return Math.round(((percent / 100) * total + Number.EPSILON) * 100) / 100;
}
