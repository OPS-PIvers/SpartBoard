// A sent rubric (IMPORT D22) as a Rubric Library rubric: levels low to high, within SpartBoard's level limits.
import type { Rubric, RubricCriterion, RubricLevel } from '@/types';
import { RUBRIC_MAX_LEVELS, RUBRIC_MIN_LEVELS } from '@/utils/rubricPoints';
import type { ImportRubric } from './contract';

export type RubricDraft = Omit<Rubric, 'id' | 'createdAt' | 'updatedAt'>;

export interface RubricFromSend {
  rubric: RubricDraft;
  warnings: string[];
}

const pointsLabel = (points: number): string =>
  points === 1 ? '1 point' : `${points} points`;

/** Never calls AI; anything SpartBoard can't hold is skipped and named in `warnings`. */
export function rubricFromSend(
  sent: ImportRubric,
  title: string
): RubricFromSend {
  const warnings: string[] = [];
  const criteria: RubricCriterion[] = [];
  sent.criteria.forEach((row, index) => {
    const name = row.name.trim() || `Category ${index + 1}`;
    const seen = new Set<number>();
    let unscored = 0;
    let repeated = 0;
    const levels: RubricLevel[] = [];
    for (const level of row.levels) {
      if (level.points === null) {
        unscored += 1;
        continue;
      }
      if (seen.has(level.points)) {
        repeated += 1;
        continue;
      }
      seen.add(level.points);
      const description = level.description?.trim();
      levels.push({
        id: crypto.randomUUID(),
        label: level.label.trim() || pointsLabel(level.points),
        points: level.points,
        ...(description ? { description } : {}),
      });
    }
    levels.sort((a, b) => a.points - b.points);
    if (levels.some((l) => !Number.isInteger(l.points)))
      warnings.push(
        `"${name}" has levels worth part of a point. Change them to whole points before saving.`
      );
    if (unscored > 0)
      warnings.push(
        `"${name}" has levels with no points. Those levels were skipped.`
      );
    if (repeated > 0)
      warnings.push(
        `"${name}" has two levels with the same points. The second one was skipped.`
      );
    if (levels.length > RUBRIC_MAX_LEVELS) {
      levels.splice(0, levels.length - RUBRIC_MAX_LEVELS);
      warnings.push(
        `${RUBRIC_MAX_LEVELS} level limit reached in "${name}". The lowest levels were skipped.`
      );
    }
    if (levels.length < RUBRIC_MIN_LEVELS) {
      warnings.push(
        `"${name}" needs at least ${RUBRIC_MIN_LEVELS} levels with points. This category was skipped.`
      );
      return;
    }
    const description = row.description?.trim();
    criteria.push({
      id: crypto.randomUUID(),
      name,
      ...(description ? { description } : {}),
      levels,
    });
  });
  const description = sent.description?.trim();
  return {
    rubric: {
      title: title.trim() || 'Imported rubric',
      ...(description ? { description } : {}),
      criteria,
    },
    warnings,
  };
}
