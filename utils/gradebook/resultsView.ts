import type {
  GradebookKind,
  GradeIndexRow,
} from '@/utils/gradebook/gradebookCore';
import { periodKeyForRoster } from '@/utils/periodPlan';
import type { ClassRoster } from '@/types';

export type GradebookResultsKind = Exclude<
  GradebookKind,
  'projects' | 'activity-wall'
>;

export function hasGradebookResultsView(
  kind: GradebookKind
): kind is GradebookResultsKind {
  return kind !== 'projects' && kind !== 'activity-wall';
}

export interface ResultsClass {
  key: string;
  name: string;
}

export function resultsClassFor(
  roster: Pick<ClassRoster, 'id' | 'name' | 'classlinkClassId' | 'testClassId'>,
  rows: readonly (GradeIndexRow | null)[],
  gradeRow: GradeIndexRow | null = null
): ResultsClass | null {
  const counts = new Map<string, number>();
  for (const r of rows)
    if (r?.classId) counts.set(r.classId, (counts.get(r.classId) ?? 0) + 1);
  const key =
    [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ??
    periodKeyForRoster(roster);
  if (gradeRow?.classId && gradeRow.classId !== key) return null;
  return { key, name: roster.name };
}
