export const STUDENT_GRAMMARLY_SETTINGS_DOC = 'student_grammarly';

export function normalizeStudentGrammarlySettings(raw: unknown): {
  enabled: boolean;
} {
  if (!raw || typeof raw !== 'object') return { enabled: false };
  return { enabled: (raw as { enabled?: unknown }).enabled === true };
}

const STUDENT_PATH_PREFIXES = [
  '/join',
  '/quiz',
  '/nextup',
  '/activity',
  '/activity-wall',
  '/poll',
  '/flashcards/a',
  '/writing',
  '/student/login',
  '/my-assignments',
  '/project',
  '/guided-learning',
  '/miniapp',
  '/classroom-addon/student',
  '/lti/student',
];

export function isStudentFacingPath(pathname: string): boolean {
  if (pathname.startsWith('/activity-wall/gallery/')) return false;
  return STUDENT_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}
