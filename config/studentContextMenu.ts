/** Admin switch `admin_settings/student_grammarly` that asks Grammarly not to run on student pages. */
export const STUDENT_GRAMMARLY_SETTINGS_DOC = 'student_grammarly';

/** Off by default; only an explicit true turns it on. */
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

/** True on the pages students use; the Activity Wall gallery and public flashcard snapshots stay out. */
export function isStudentFacingPath(pathname: string): boolean {
  if (pathname.startsWith('/activity-wall/gallery/')) return false;
  return STUDENT_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}
