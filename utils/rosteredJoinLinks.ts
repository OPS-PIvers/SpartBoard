const signInLink = (origin: string, target: string): string =>
  `${origin}/student/login?next=${encodeURIComponent(target)}`;

export const buildQuizSignInLink = (origin: string, code: string): string =>
  signInLink(origin, `/quiz?code=${encodeURIComponent(code)}`);

export const buildVideoActivitySignInLink = (
  origin: string,
  sessionId: string
): string => signInLink(origin, `/activity/${encodeURIComponent(sessionId)}`);

export const buildGuidedLearningSignInLink = (
  origin: string,
  sessionId: string
): string =>
  signInLink(origin, `/guided-learning/${encodeURIComponent(sessionId)}`);
