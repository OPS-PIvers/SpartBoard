const decodeSegment = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

export const activityWallGalleryShareId = (pathname: string): string | null => {
  const match = pathname.match(/^\/activity-wall\/gallery\/([^/?#]+)/);
  return match ? decodeSegment(match[1] ?? '') : null;
};

export const flashcardAssignmentId = (pathname: string): string | null => {
  const match = pathname.match(/^\/flashcards\/a\/([^/?#]+)\/?$/u);
  return match?.[1] ? decodeSegment(match[1]) : null;
};

export const publicFlashcardsShareId = (pathname: string): string | null => {
  const match = pathname.match(/^\/flashcards\/([^/?#]+)\/?$/u);
  return match?.[1] ? decodeSegment(match[1]) : null;
};

export const writingSessionId = (pathname: string): string =>
  decodeSegment(pathname.replace(/^\/writing\//, '').split('/')[0] ?? '') ?? '';
