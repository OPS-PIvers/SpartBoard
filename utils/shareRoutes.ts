export type LibraryShareKind =
  | 'quiz'
  | 'assignment'
  | 'videoActivity'
  | 'videoActivityCopy'
  | 'flashcards'
  | 'questionBank'
  | 'rubric'
  | 'miniApp'
  | 'folder';

export interface LibraryShareLink {
  kind: LibraryShareKind;
  shareId: string;
}

export const LIBRARY_SHARE_PREFIXES: Record<LibraryShareKind, string> = {
  quiz: '/share/quiz/',
  assignment: '/share/assignment/',
  videoActivity: '/share/video-activity/',
  videoActivityCopy: '/share/video/',
  flashcards: '/share/flashcards/',
  questionBank: '/share/question-bank/',
  rubric: '/share/rubric/',
  miniApp: '/share/mini-app/',
  folder: '/share/folder/',
};

const SHARE_ID = /^[a-zA-Z0-9_-]+$/;

export const parseLibrarySharePath = (
  pathname: string
): LibraryShareLink | null => {
  for (const [kind, prefix] of Object.entries(LIBRARY_SHARE_PREFIXES) as [
    LibraryShareKind,
    string,
  ][]) {
    if (!pathname.startsWith(prefix)) continue;
    const shareId = pathname.slice(prefix.length).replace(/\/$/, '');
    return SHARE_ID.test(shareId) ? { kind, shareId } : null;
  }
  return null;
};

export const isLibrarySharePath = (pathname: string): boolean =>
  Object.values(LIBRARY_SHARE_PREFIXES).some((prefix) =>
    pathname.startsWith(prefix)
  );

export const parseLibraryShareLink = (
  text: string
): LibraryShareLink | null => {
  let candidate = text.trim();
  if (!candidate) return null;
  if (
    !/^(http|https):\/\//i.test(candidate) &&
    /^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?:[/:?].*)?$/.test(candidate)
  ) {
    candidate = `https://${candidate}`;
  }
  try {
    return parseLibrarySharePath(
      new URL(candidate, window.location.origin).pathname
    );
  } catch {
    return null;
  }
};

export const librarySharePath = (kind: LibraryShareKind, shareId: string) =>
  `${LIBRARY_SHARE_PREFIXES[kind]}${shareId}`;
