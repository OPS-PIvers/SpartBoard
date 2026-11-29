/** Decodes one URL path segment; a malformed `%` gives null instead of throwing. */
const decodeSegment = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

/** `/activity-wall/gallery/{shareId}` */
export const activityWallGalleryShareId = (pathname: string): string | null => {
  const match = pathname.match(/^\/activity-wall\/gallery\/([^/?#]+)/);
  return match ? decodeSegment(match[1] ?? '') : null;
};

/** `/flashcards/a/{assignmentId}` */
export const flashcardAssignmentId = (pathname: string): string | null => {
  const match = pathname.match(/^\/flashcards\/a\/([^/?#]+)\/?$/u);
  return match?.[1] ? decodeSegment(match[1]) : null;
};

/** `/flashcards/{shareId}` */
export const publicFlashcardsShareId = (pathname: string): string | null => {
  const match = pathname.match(/^\/flashcards\/([^/?#]+)\/?$/u);
  return match?.[1] ? decodeSegment(match[1]) : null;
};

/** `/writing/{sessionId}`; empty when missing or malformed. */
export const writingSessionId = (pathname: string): string =>
  decodeSegment(pathname.replace(/^\/writing\//, '').split('/')[0] ?? '') ?? '';
