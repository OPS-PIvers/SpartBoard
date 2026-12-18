const DISMISS_KEY_PREFIX = 'spartboard.spotify.premium-dismiss.';

export function hasDismissedSpotifyPremiumNotice(uid: string | null): boolean {
  if (!uid || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DISMISS_KEY_PREFIX + uid) === '1';
  } catch {
    return false;
  }
}

export function setSpotifyPremiumNoticeDismissed(uid: string): void {
  try {
    window.localStorage.setItem(DISMISS_KEY_PREFIX + uid, '1');
  } catch {
    /* localStorage may be disabled — silently ignore */
  }
}
