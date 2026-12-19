export const activityWallSessionId = (
  teacherUid: string,
  activityId: string
): string => `${teacherUid}_${activityId}`;

export const activityWallClassSessionId = (
  teacherUid: string,
  activityId: string,
  assignmentId: string
): string => `${teacherUid}_${activityId}__${assignmentId}`;

export const activityWallStudentPath = (sessionId: string): string =>
  `/activity-wall/${sessionId}`;

export const buildStudentWallLink = (
  origin: string,
  sessionId: string,
  allowGuests: boolean
): string => {
  const path = activityWallStudentPath(sessionId);
  return allowGuests
    ? `${origin}${path}`
    : `${origin}/student/login?next=${encodeURIComponent(path)}`;
};

export const buildGalleryLink = (origin: string, shareId: string): string =>
  `${origin}/activity-wall/gallery/${shareId}`;

export const buildShortLinkUrl = (origin: string, code: string): string =>
  `${origin}/r/${code}`;
