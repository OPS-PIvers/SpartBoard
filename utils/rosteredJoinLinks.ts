// Sign-in join links: the student signs in, then lands in the activity.

const signInLink = (origin: string, target: string): string =>
  `${origin}/student/login?next=${encodeURIComponent(target)}`;

/** Sign-in link into a quiz by join code. */
export const buildQuizSignInLink = (origin: string, code: string): string =>
  signInLink(origin, `/quiz?code=${encodeURIComponent(code)}`);

/** Sign-in link into a Video Activity session. */
export const buildVideoActivitySignInLink = (
  origin: string,
  sessionId: string
): string => signInLink(origin, `/activity/${encodeURIComponent(sessionId)}`);

/** Sign-in link into a Guided Learning session. */
export const buildGuidedLearningSignInLink = (
  origin: string,
  sessionId: string
): string =>
  signInLink(origin, `/guided-learning/${encodeURIComponent(sessionId)}`);
