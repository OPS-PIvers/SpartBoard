import type React from 'react';
import type { ClassRoster } from '@/types';
import type { CourseGroup } from '@/utils/course/courseGroups';
import type { UseCoursesResult } from '@/hooks/useCourses';

export type CourseRoster = Pick<
  ClassRoster,
  | 'id'
  | 'name'
  | 'classlinkClassId'
  | 'testClassId'
  | 'classlinkSubject'
  | 'classlinkClassCode'
>;

export interface CourseClassListProps<R extends CourseRoster> {
  rosters: readonly R[];
  courses: UseCoursesResult['courses'];
  saveCourse: UseCoursesResult['saveCourse'];
  renderRow: (roster: R, index: number, inCourse: boolean) => React.ReactNode;
  renderCourseMenu?: (
    sections: readonly R[],
    rowKey: string,
    courseName: string
  ) => React.ReactNode;
  listAttrs?: Record<string, string>;
}

export interface CourseGroupProps {
  group: CourseGroup<CourseRoster>;
  saveCourse: UseCoursesResult['saveCourse'];
}
