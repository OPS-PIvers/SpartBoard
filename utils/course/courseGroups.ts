import type { ClassRoster } from '@/types';
import type { Course } from '@/functions/src/shared/course';

export interface CourseGroup<R extends Pick<ClassRoster, 'id'>> {
  course: Course | null;
  rosters: R[];
}

export function courseForRoster(
  courses: readonly Course[],
  rosterId: string
): Course | null {
  return courses.find((c) => c.rosterIds.includes(rosterId)) ?? null;
}

export function courseGroups<R extends Pick<ClassRoster, 'id'>>(
  courses: readonly Course[],
  rosters: readonly R[]
): CourseGroup<R>[] {
  const out: CourseGroup<R>[] = [];
  const seen = new Set<string>();
  for (const roster of rosters) {
    if (seen.has(roster.id)) continue;
    const course = courseForRoster(courses, roster.id);
    if (!course) {
      seen.add(roster.id);
      out.push({ course: null, rosters: [roster] });
      continue;
    }
    const members = rosters.filter((r) => course.rosterIds.includes(r.id));
    members.forEach((r) => seen.add(r.id));
    out.push({ course, rosters: members });
  }
  return out;
}
