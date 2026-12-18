import { isCourseLinkPath } from './myAssignmentsPath';

export function resolveNextTarget(rawNext: string | null): string | null {
  if (!rawNext) return null;
  if (
    !rawNext.startsWith('/') ||
    rawNext.startsWith('//') ||
    rawNext.includes('\\')
  ) {
    return null;
  }
  const path = rawNext.split(/[?#]/)[0];
  if (path === '/quiz' || path === '/join') return rawNext;
  if (/^\/flashcards\/a\/[A-Za-z0-9_-]+$/.test(path)) return rawNext;
  if (/^\/writing\/[A-Za-z0-9_-]+$/.test(path)) return rawNext;
  if (/^\/activity\/[A-Za-z0-9_-]+$/.test(path)) return rawNext;
  if (/^\/guided-learning\/[A-Za-z0-9_-]+$/.test(path)) return rawNext;
  if (isCourseLinkPath(path)) return rawNext;
  return /^\/activity-wall\/[A-Za-z0-9_-]+$/.test(path) &&
    !path.startsWith('/activity-wall/gallery')
    ? rawNext
    : null;
}

export function shouldGateToSso(args: {
  flagEnabled: boolean;
  isStudentRole: boolean;
  embedded: boolean;
  hasCode: boolean;
  classIds: string[] | undefined;
}): boolean {
  return (
    args.flagEnabled &&
    !args.isStudentRole &&
    !args.embedded &&
    args.hasCode &&
    Array.isArray(args.classIds) &&
    args.classIds.length > 0
  );
}
