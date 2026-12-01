// Rebuilds rubric data read from Firestore field by field; malformed shapes return null.
import type { Rubric, RubricCriterion } from '@/types';

function parseLevels(raw: unknown): RubricCriterion['levels'] | null {
  if (!Array.isArray(raw)) return null;
  const levels: RubricCriterion['levels'] = [];
  for (const l of raw) {
    if (!l || typeof l !== 'object') return null;
    const rec = l as Record<string, unknown>;
    if (
      typeof rec.id !== 'string' ||
      typeof rec.label !== 'string' ||
      typeof rec.points !== 'number'
    ) {
      return null;
    }
    levels.push({
      id: rec.id,
      label: rec.label,
      points: rec.points,
      ...(typeof rec.description === 'string'
        ? { description: rec.description }
        : {}),
    });
  }
  return levels;
}

export function parseRubricCriteria(raw: unknown): RubricCriterion[] | null {
  if (!Array.isArray(raw)) return null;
  const criteria: RubricCriterion[] = [];
  for (const c of raw) {
    if (!c || typeof c !== 'object') return null;
    const rec = c as Record<string, unknown>;
    const levels = parseLevels(rec.levels);
    if (typeof rec.id !== 'string' || typeof rec.name !== 'string' || !levels) {
      return null;
    }
    const guide = rec.guide as { examples?: unknown } | null | undefined;
    criteria.push({
      id: rec.id,
      name: rec.name,
      levels,
      ...(typeof rec.description === 'string'
        ? { description: rec.description }
        : {}),
      ...(guide && typeof guide === 'object'
        ? {
            guide: {
              examples: Array.isArray(guide.examples)
                ? guide.examples.filter(
                    (e): e is string => typeof e === 'string'
                  )
                : [],
            },
          }
        : {}),
    });
  }
  return criteria;
}

/** A stored rubric's Total points and Scale, each kept only when well formed. */
export function parseRubricScoring(
  rec: Record<string, unknown>
): Pick<Rubric, 'totalPoints' | 'scale'> {
  const { totalPoints, scale } = rec;
  return {
    ...(typeof totalPoints === 'number' &&
    Number.isInteger(totalPoints) &&
    totalPoints >= 1
      ? { totalPoints }
      : {}),
    ...(Array.isArray(scale) &&
    scale.every((p) => typeof p === 'number' && Number.isFinite(p))
      ? { scale: scale as number[] }
      : {}),
  };
}

export function parseRubric(raw: unknown): Rubric | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const criteria = parseRubricCriteria(rec.criteria);
  if (typeof rec.id !== 'string' || typeof rec.title !== 'string' || !criteria)
    return null;
  return {
    id: rec.id,
    title: rec.title,
    ...(typeof rec.description === 'string'
      ? { description: rec.description }
      : {}),
    criteria,
    ...parseRubricScoring(rec),
    createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : 0,
    updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : 0,
  };
}
