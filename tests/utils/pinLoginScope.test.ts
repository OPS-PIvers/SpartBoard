import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Auth, User } from 'firebase/auth';

const signInAnonymously = vi.fn();
vi.mock('firebase/auth', () => ({
  signInAnonymously: (auth: Auth) => signInAnonymously(auth) as unknown,
}));

import {
  dropPinLogin,
  dropPinLoginFromOtherSession,
  dropPinLoginFromOtherTab,
  markPinLoginInThisTab,
} from '@/utils/pinLoginScope';

const anon = { isAnonymous: true } as User;
const custom = (claims: Record<string, unknown>, uid = 'pseudo-1') =>
  ({
    uid,
    isAnonymous: false,
    getIdTokenResult: () => Promise.resolve({ claims }),
  }) as unknown as User;

function authWith(user: User | null) {
  const auth: { currentUser: User | null } = { currentUser: user };
  signInAnonymously.mockImplementation(() => {
    auth.currentUser = anon;
    return Promise.resolve();
  });
  return auth as unknown as Auth;
}

describe('dropPinLoginFromOtherSession', () => {
  beforeEach(() => {
    signInAnonymously.mockReset();
    sessionStorage.clear();
    markPinLoginInThisTab('pseudo-1');
  });

  it('swaps a PIN token proven for another session back to anonymous', async () => {
    const auth = authWith(custom({ pinLogin: true, pinSessionId: 's-a' }));
    expect(await dropPinLoginFromOtherSession(auth, 's-b')).toBe(anon);
    expect(signInAnonymously).toHaveBeenCalledOnce();
  });

  it('keeps a PIN token in its own session, an SSO token, and an anonymous user', async () => {
    for (const user of [
      custom({ pinLogin: true, pinSessionId: 's-a' }),
      custom({ studentRole: true, sso: true }),
      anon,
    ]) {
      expect(await dropPinLoginFromOtherSession(authWith(user), 's-a')).toBe(
        user
      );
    }
    expect(signInAnonymously).not.toHaveBeenCalled();
  });
});

describe('dropPinLogin', () => {
  beforeEach(() => signInAnonymously.mockReset());

  it('swaps any PIN token, scoped or not, back to anonymous', async () => {
    for (const claims of [
      { pinLogin: true, pinSessionId: 's-a' },
      { pinLogin: true },
    ]) {
      expect(await dropPinLogin(authWith(custom(claims)))).toBe(anon);
    }
    expect(signInAnonymously).toHaveBeenCalledTimes(2);
  });

  it('keeps an SSO token and an anonymous user', async () => {
    const sso = custom({ studentRole: true, sso: true });
    expect(await dropPinLogin(authWith(sso))).toBe(sso);
    expect(await dropPinLogin(authWith(anon))).toBe(anon);
    expect(signInAnonymously).not.toHaveBeenCalled();
  });
});

describe('PIN token proven in another tab', () => {
  beforeEach(() => {
    signInAnonymously.mockReset();
    sessionStorage.clear();
  });

  it('drops a same-session PIN token this tab never proved', async () => {
    const auth = authWith(custom({ pinLogin: true, pinSessionId: 's-a' }));
    expect(await dropPinLoginFromOtherSession(auth, 's-a')).toBe(anon);
    expect(signInAnonymously).toHaveBeenCalledOnce();
  });

  it('drops a leftover PIN token on page load unless this tab typed its PIN', async () => {
    const leftover = authWith(custom({ pinLogin: true, pinSessionId: 's-a' }));
    expect(await dropPinLoginFromOtherTab(leftover)).toBe(anon);

    markPinLoginInThisTab('pseudo-1');
    const reload = custom({ pinLogin: true, pinSessionId: 's-a' });
    expect(await dropPinLoginFromOtherTab(authWith(reload))).toBe(reload);
    const otherStudent = custom({ pinLogin: true }, 'pseudo-2');
    expect(await dropPinLoginFromOtherTab(authWith(otherStudent))).toBe(anon);
    expect(signInAnonymously).toHaveBeenCalledTimes(2);
  });

  it('keeps SSO tokens and anonymous users on page load', async () => {
    const sso = custom({ studentRole: true, sso: true });
    expect(await dropPinLoginFromOtherTab(authWith(sso))).toBe(sso);
    expect(await dropPinLoginFromOtherTab(authWith(anon))).toBe(anon);
    expect(signInAnonymously).not.toHaveBeenCalled();
  });
});
