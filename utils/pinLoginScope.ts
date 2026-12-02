import { signInAnonymously, type Auth, type User } from 'firebase/auth';

const PIN_LOGIN_TAB_KEY = 'sb_pin_login_uid';

/** Records that the student in this tab typed the PIN for `uid`; the record ends with the tab. */
export function markPinLoginInThisTab(uid: string): void {
  try {
    window.sessionStorage.setItem(PIN_LOGIN_TAB_KEY, uid);
  } catch {
    // Storage blocked: the next page load asks for the PIN again.
  }
}

function pinLoginProvenInThisTab(uid: string): boolean {
  try {
    return window.sessionStorage.getItem(PIN_LOGIN_TAB_KEY) === uid;
  } catch {
    return false;
  }
}

/** A pinLoginV1 token only works in its own session and its own tab, so swap any other back to anonymous to re-run the PIN join. */
export async function dropPinLoginFromOtherSession(
  auth: Auth,
  sessionId: string | null
): Promise<User | null> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) return user;
  // Best effort: if the claims can't be read, rules still decide what the token reaches.
  let claims: Record<string, unknown>;
  try {
    claims = (await user.getIdTokenResult()).claims;
  } catch {
    return user;
  }
  if (
    claims.pinLogin !== true ||
    (claims.pinSessionId === sessionId && pinLoginProvenInThisTab(user.uid))
  ) {
    return user;
  }
  await signInAnonymously(auth);
  return auth.currentUser;
}

/** Apps other than quiz and video never PIN-bridge, so a leftover pinLoginV1 token there goes back to anonymous. */
export function dropPinLogin(auth: Auth): Promise<User | null> {
  return dropPinLoginFromOtherSession(auth, null);
}

/** Quiz and video keep a PIN token only when this tab typed its PIN, so the next student on the browser gets the PIN form. */
export async function dropPinLoginFromOtherTab(
  auth: Auth
): Promise<User | null> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous || pinLoginProvenInThisTab(user.uid))
    return user;
  let claims: Record<string, unknown>;
  try {
    claims = (await user.getIdTokenResult()).claims;
  } catch {
    return user;
  }
  if (claims.pinLogin !== true) return user;
  await signInAnonymously(auth);
  return auth.currentUser;
}
