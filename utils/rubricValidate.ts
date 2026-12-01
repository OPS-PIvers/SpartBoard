// What stops a rubric from saving to the library, as the rubric builder shows it.
import type { Rubric } from '@/types';
import { RUBRIC_MAX_LEVELS, RUBRIC_MIN_LEVELS } from '@/utils/rubricPoints';

export const validateRubric = (rubric: Rubric): string[] => {
  const errors: string[] = [];
  if (!rubric.title.trim()) errors.push('Rubric needs a title.');
  if (rubric.criteria.length === 0) errors.push('Add at least one criterion.');
  if (
    rubric.totalPoints !== undefined &&
    (!Number.isInteger(rubric.totalPoints) || rubric.totalPoints < 1)
  )
    errors.push('Total points must be a whole number of 1 or more.');
  rubric.criteria.forEach((c, i) => {
    if (c.guide) {
      if (!c.name.trim()) errors.push(`Part ${i + 1} needs a label.`);
      return;
    }
    const name = c.name.trim() || `Criterion ${i + 1}`;
    if (!c.name.trim()) errors.push(`${name} needs a name.`);
    if (
      c.levels.length < RUBRIC_MIN_LEVELS ||
      c.levels.length > RUBRIC_MAX_LEVELS
    ) {
      errors.push(`${name} must have between 2 and 6 levels.`);
    }
    const seen = new Set<number>();
    c.levels.forEach((l, li) => {
      if (!l.label.trim())
        errors.push(`${name}: level ${li + 1} needs a label.`);
      if (!Number.isInteger(l.points) || l.points < 0) {
        errors.push(
          `${name}: level ${li + 1} points must be a whole number ≥ 0.`
        );
      } else if (seen.has(l.points)) {
        errors.push(`${name}: duplicate point value ${l.points}.`);
      } else {
        seen.add(l.points);
      }
    });
  });
  return errors;
};
