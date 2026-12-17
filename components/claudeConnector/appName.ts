const GEMINI_REDIRECT_HOSTS = new Set([
  'oauth-redirect.googleusercontent.com',
  'oauth-redirect-sandbox.googleusercontent.com',
]);

/** Display name from the return address; the server checks the address itself. */
export const appNameForRedirect = (redirectUri: string): string => {
  try {
    return GEMINI_REDIRECT_HOSTS.has(new URL(redirectUri).host)
      ? 'Gemini'
      : 'Claude';
  } catch {
    return 'Claude';
  }
};
