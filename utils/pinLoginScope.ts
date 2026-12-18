import { signInAnonymously, type Auth, type User } from 'firebase/auth';

const PIN_LOGIN_TAB_KEY = 'sb_pin_login_uid';

export function markPinLoginInThisTab(uid: string): void {
  try {
    window.sessionStorage.setItem(PIN_LOGIN_TAB_KEY, uid);
  } catch {
    // Storage blocked: the next page load asks for the PIN again.
  }
}

export function pinLoginProvenInThisTab(uid: string): boolean {
  try {
    return window.sessionStorage.getItem(PIN_LOGIN_TAB_KEY) === uid;
  } catch {
    return false;
  }
}

export async function dropPinLoginFromOtherSession(
  auth: Auth,
  sessionId: string | null
): Promise<User | null> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) return user;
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

export function dropPinLogin(auth: Auth): Promise<User | null> {
  return dropPinLoginFromOtherSession(auth, null);
}
