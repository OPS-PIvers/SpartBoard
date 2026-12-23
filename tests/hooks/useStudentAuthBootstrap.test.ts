import { describe, it, expect, vi, beforeEach } from 'vitest';

interface MockUser {
  uid: string;
  isAnonymous: boolean;
  getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
}

const {
  mockAuth,
  signInAnonymously,
  signOut,
  dropPinLogin,
  pinLoginProvenInThisTab,
} = vi.hoisted(() => {
  const mockAuth = {
    authStateReady: vi.fn<() => Promise<void>>(),
    currentUser: null as MockUser | null,
  };
  return {
    mockAuth,
    signInAnonymously: vi.fn(() => {
      mockAuth.currentUser = {
        uid: 'anon-1',
        isAnonymous: true,
        getIdTokenResult: () => Promise.resolve({ claims: {} }),
      };
      return Promise.resolve({ user: mockAuth.currentUser });
    }),
    signOut: vi.fn(() => {
      mockAuth.currentUser = null;
      return Promise.resolve();
    }),
    dropPinLogin: vi.fn(() => Promise.resolve(null)),
    pinLoginProvenInThisTab: vi.fn(() => true),
  };
});

vi.mock('@/config/firebase', () => ({ auth: mockAuth }));
vi.mock('firebase/auth', () => ({ signInAnonymously, signOut }));
vi.mock('@/utils/pinLoginScope', () => ({
  dropPinLogin,
  pinLoginProvenInThisTab,
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

import { bootstrapStudentAuth } from '@/hooks/useStudentAuthBootstrap';
import {
  __forgetTabDraftsForTests,
  __resetQuizDraftStoreForTests,
  dropOtherStudentsQuizDrafts,
  keepQuizDrafts,
  quizDraftKey,
} from '@/components/quiz/quizDraftStore';

const keepFor = (uid: string) =>
  keepQuizDrafts(
    quizDraftKey('quiz-1', uid, 1, 0, uid, true),
    { q1: 'Unsent' },
    { q1: Date.now() },
    () => undefined
  );
const keptKeys = () =>
  Object.keys(localStorage).filter((k) =>
    k.startsWith('spartboard:quiz-draft:')
  );

const ssoUser = (claims: Record<string, unknown>): MockUser => ({
  uid: 'sso-1',
  isAnonymous: false,
  getIdTokenResult: () => Promise.resolve({ claims }),
});

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.currentUser = null;
  mockAuth.authStateReady.mockResolvedValue(undefined);
});

describe('bootstrapStudentAuth', () => {
  it('keeps a hydrated SSO user and reads its claims', async () => {
    mockAuth.currentUser = ssoUser({
      studentRole: true,
      classIds: ['c1', '', 7, 'c2'],
    });
    const r = await bootstrapStudentAuth({ label: 't', readClaims: true });
    expect(signInAnonymously).not.toHaveBeenCalled();
    expect(r).toMatchObject({
      ready: true,
      failed: false,
      uid: 'sso-1',
      isStudentRole: true,
      isPinLogin: false,
      classIds: ['c1', 'c2'],
    });
  });

  it('waits for hydration before deciding to sign in anonymously', async () => {
    mockAuth.authStateReady.mockImplementation(() => {
      mockAuth.currentUser = ssoUser({ studentRole: true });
      return Promise.resolve();
    });
    const r = await bootstrapStudentAuth({ label: 't' });
    expect(signInAnonymously).not.toHaveBeenCalled();
    expect(r.uid).toBe('sso-1');
  });

  it('signs a visitor in anonymously', async () => {
    const r = await bootstrapStudentAuth({ label: 't' });
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ uid: 'anon-1', isStudentRole: false });
  });

  it('drops a PIN-bridge token unless the app keeps it', async () => {
    mockAuth.currentUser = ssoUser({ pinLogin: true });
    await bootstrapStudentAuth({ label: 't' });
    expect(dropPinLogin).toHaveBeenCalledTimes(1);
    dropPinLogin.mockClear();
    const kept = await bootstrapStudentAuth({
      label: 't',
      keepPinLogin: true,
      readClaims: true,
    });
    expect(dropPinLogin).not.toHaveBeenCalled();
    expect(signInAnonymously).not.toHaveBeenCalled();
    expect(kept.isPinLogin).toBe(true);
  });

  it('keeps a PIN token this tab never proved signed in, but never auto-joins with it', async () => {
    pinLoginProvenInThisTab.mockReturnValueOnce(false);
    mockAuth.currentUser = ssoUser({ pinLogin: true, studentRole: true });
    const r = await bootstrapStudentAuth({
      label: 't',
      keepPinLogin: true,
      readClaims: true,
    });
    expect(signInAnonymously).not.toHaveBeenCalled();
    expect(r).toMatchObject({ isStudentRole: false, isPinLogin: false });
  });

  it('skips the claim read unless asked, so a token refresh failure cannot fail it', async () => {
    const user = ssoUser({ studentRole: true });
    user.getIdTokenResult = () => Promise.reject(new Error('refresh failed'));
    mockAuth.currentUser = user;
    const r = await bootstrapStudentAuth({ label: 't' });
    expect(r).toMatchObject({
      failed: false,
      uid: 'sso-1',
      isStudentRole: false,
    });
  });

  it('fails on a hydration error by default', async () => {
    mockAuth.authStateReady.mockRejectedValue(new Error('idb blocked'));
    const r = await bootstrapStudentAuth({ label: 't' });
    expect(r).toMatchObject({ ready: true, failed: true });
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it('can still sign in anonymously after a hydration error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockAuth.authStateReady.mockRejectedValue(new Error('idb blocked'));
    const r = await bootstrapStudentAuth({
      label: 't',
      continueOnHydrationError: true,
    });
    expect(r).toMatchObject({ failed: false, uid: 'anon-1' });
  });
});

describe('bootstrapStudentAuth and kept quiz answers', () => {
  beforeEach(() => {
    __resetQuizDraftStoreForTests();
  });

  it("drops another student's kept answers when a signed-in student opens an app", async () => {
    keepFor('someone-else');
    keepFor('sso-1');
    mockAuth.currentUser = ssoUser({ studentRole: true });

    await bootstrapStudentAuth({ label: 't' });

    expect(keptKeys()).toEqual([
      'spartboard:quiz-draft:quiz-1/sso-1/1/0/sso-1',
    ]);
  });

  it('keeps saving for a PIN student who re-joins after an idle sign-out', async () => {
    keepFor('pin-uid');
    __forgetTabDraftsForTests();
    localStorage.setItem(
      'sb_student_last_activity',
      JSON.stringify({
        uid: 'pin-uid',
        session: '1764514800',
        at: Date.now() - 2 * 60 * 60 * 1000,
      })
    );
    mockAuth.currentUser = {
      uid: 'pin-uid',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({
          claims: {
            auth_time: '1764514800',
            studentRole: true,
            pinLogin: true,
          },
        }),
    };

    await bootstrapStudentAuth({ label: 't' });
    expect(signOut).toHaveBeenCalled();
    expect(keptKeys()).toEqual([
      'spartboard:quiz-draft:quiz-1/pin-uid/1/0/pin-uid',
    ]);

    dropOtherStudentsQuizDrafts({ uid: 'pin-uid-2', isAnonymous: false });
    keepFor('pin-uid-2');
    keepFor('pin-uid');
    expect(keptKeys()).toEqual([
      'spartboard:quiz-draft:quiz-1/pin-uid-2/1/0/pin-uid-2',
    ]);
    localStorage.removeItem('sb_student_last_activity');
  });

  it('drops nothing on an anonymous sign-in', async () => {
    keepFor('pin-uid');

    await bootstrapStudentAuth({ label: 't' });

    expect(keptKeys()).toHaveLength(1);
  });
});
