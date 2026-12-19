export type StudentClassTab = 'assignments' | 'grades';

const COURSE_LINK_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function parseMyAssignmentsPath(pathname: string): {
  classId: string | null;
  tab: StudentClassTab;
  courseLinkId: string | null;
} {
  const [, root, rawClass, rawTab] = pathname.split('/');
  if (root !== 'my-assignments' || !rawClass) {
    return { classId: null, tab: 'assignments', courseLinkId: null };
  }
  if (rawClass === 'course') {
    const linkId = rawTab && COURSE_LINK_ID.test(rawTab) ? rawTab : null;
    return { classId: null, tab: 'assignments', courseLinkId: linkId };
  }
  let classId: string | null;
  try {
    classId = decodeURIComponent(rawClass);
  } catch {
    classId = null;
  }
  return {
    classId,
    tab: rawTab === 'grades' ? 'grades' : 'assignments',
    courseLinkId: null,
  };
}

export function isCourseLinkPath(pathname: string): boolean {
  const [, root, course, linkId, extra] = pathname.split('/');
  return (
    root === 'my-assignments' &&
    course === 'course' &&
    COURSE_LINK_ID.test(linkId ?? '') &&
    extra === undefined
  );
}

export function pickCourseLinkClass(
  linkClassIds: readonly unknown[],
  studentClassIds: readonly string[]
): string | null {
  const mine = new Set(studentClassIds);
  for (const id of linkClassIds) {
    if (typeof id === 'string' && mine.has(id)) return id;
  }
  return null;
}

export function myAssignmentsPath(
  classId: string | null,
  tab: StudentClassTab
): string {
  if (!classId) return '/my-assignments';
  const base = `/my-assignments/${encodeURIComponent(classId)}`;
  return tab === 'grades' ? `${base}/grades` : base;
}
