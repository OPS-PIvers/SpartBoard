import type { ClassRoster } from '@/types';
import type { Course, SaveCourseRequest } from '@/functions/src/shared/course';
import type { CourseGroup } from './courseGroups';

export function courseEditRequests(
  groups: readonly CourseGroup<Pick<ClassRoster, 'id'>>[],
  course: Course | null,
  name: string,
  selected: readonly string[]
): SaveCourseRequest[] {
  if (!course) {
    const existing = new Set(groups.flatMap((g) => g.rosters.map((r) => r.id)));
    const base = groups
      .map((g) => g.course)
      .filter(
        (c): c is Course =>
          c !== null &&
          c.rosterIds
            .filter((id) => existing.has(id))
            .every((id) => selected.includes(id))
      )
      .sort((a, b) => b.rosterIds.length - a.rosterIds.length)[0];
    return [
      {
        action: 'save',
        course: base
          ? {
              id: base.id,
              name,
              rosterIds: [...selected],
              expectedUpdatedAt: base.updatedAt,
            }
          : { name, rosterIds: [...selected] },
      },
    ];
  }
  const out: SaveCourseRequest[] = [];
  const added = selected.filter((id) => !course.rosterIds.includes(id));
  const removed = course.rosterIds.filter((id) => !selected.includes(id));
  if (name !== course.name || added.length > 0) {
    out.push({
      action: 'save',
      course: {
        id: course.id,
        ...(name !== course.name ? { name } : {}),
        ...(added.length > 0
          ? { rosterIds: [...course.rosterIds, ...added] }
          : {}),
        expectedUpdatedAt: course.updatedAt,
      },
    });
  }
  for (const rosterId of removed)
    out.push({ action: 'unlink', courseId: course.id, rosterId });
  return out;
}
