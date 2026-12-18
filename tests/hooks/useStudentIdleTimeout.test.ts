import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// --- Mocks --------------------------------------------------------------
// The hook signs the student out via firebase/auth + config/firebase and
// clears the cached first name before redirecting. None of those side
// effects should touch a real Firebase instance in the unit test.
const signOutMock = vi.fn().mockResolvedValue(undefined);
const clearStudentFirstNameMock = vi.fn();

vi.mock('firebase/auth', () => ({
  signOut: (...args: unknown[]): Promise<void> =>
    signOutMock(...args) as Promise<void>,
}));
interface MockUser {
  uid: string;
  isAnonymous: boolean;
  metadata: { lastSignInTime?: string };
  getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
}
const mockAuth = vi.hoisted(() => {
  const value: { currentUser: MockUser | null } = { currentUser: null };
  return value;
});
vi.mock('@/config/firebase', () => ({ auth: mockAuth }));
vi.mock('@/utils/viewAsTab', () => ({
  studentPreviewBlocksWrite: () => false,
}));
vi.mock('@/context/StudentAuthContextValue', () => ({
  clearStudentFirstName: (): void => {
    clearStudentFirstNameMock();
  },
}));

import {
  isStudentSessionStale,
  resetStudentSessionForTest,
  signOutStaleStudentSession,
  useStudentIdleTimeout,
  STUDENT_IDLE_TIMEOUT_MS,
  STUDENT_IDLE_LOGIN_PATH,
  STUDENT_IDLE_WARNING_MS,
} from '@/hooks/useStudentIdleTimeout';

const SESSION = '1764514800';
const student = (
  claims: Record<string, unknown> = { studentRole: true },
  authTime = SESSION
) => ({
  uid: 'stu-1',
  isAnonymous: false,
  metadata: { lastSignInTime: 'Wed, 02 Dec 2026 09:00:00 GMT' },
  getIdTokenResult: () =>
    Promise.resolve({ claims: { auth_time: authTime, ...claims } }),
});
const setStamp = (at: number, uid = 'stu-1', session = SESSION) =>
  localStorage.setItem(
    'sb_student_last_activity',
    JSON.stringify({ uid, session, at })
  );
const stampAt = (): number =>
  (
    JSON.parse(localStorage.getItem('sb_student_last_activity') ?? '{}') as {
      at?: number;
    }
  ).at ?? 0;

// Stub the read-only window.location so `.assign()` is observable and
// jsdom's "navigation not implemented" is never hit.
let assignMock: ReturnType<typeof vi.fn>;
function installLocation(): void {
  assignMock = vi.fn();
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, pathname: '/quiz', assign: assignMock },
  });
}

const mount = async <T>(hook: () => T) => {
  const rendered = renderHook(hook);
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
  return rendered;
};

const flushSignOut = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

describe('useStudentIdleTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    signOutMock.mockClear();
    clearStudentFirstNameMock.mockClear();
    localStorage.clear();
    installLocation();
    resetStudentSessionForTest();
    mockAuth.currentUser = student();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('signs out and redirects after the 15-minute idle window', async () => {
    await mount(() => useStudentIdleTimeout(true));

    // Just short of the window — nothing has fired yet.
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS - 1);
    });
    expect(signOutMock).not.toHaveBeenCalled();
    expect(assignMock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(clearStudentFirstNameMock).toHaveBeenCalledTimes(1);
    expect(signOutMock).toHaveBeenCalledTimes(1);
    await flushSignOut();
    expect(assignMock).toHaveBeenCalledWith(
      `${STUDENT_IDLE_LOGIN_PATH}&next=${encodeURIComponent('/quiz')}`
    );
  });

  it('redirects only after sign-out settles, so ?reason=idle is the last navigation', async () => {
    let resolveSignOut: () => void = () => undefined;
    signOutMock.mockReturnValueOnce(
      new Promise<void>((r) => {
        resolveSignOut = r;
      })
    );
    await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    expect(assignMock).not.toHaveBeenCalled();
    resolveSignOut();
    await flushSignOut();
    expect(assignMock).toHaveBeenCalledWith(
      `${STUDENT_IDLE_LOGIN_PATH}&next=${encodeURIComponent('/quiz')}`
    );
  });

  it('still redirects when sign-out never settles', async () => {
    signOutMock.mockReturnValueOnce(new Promise<void>(() => undefined));
    await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    expect(assignMock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(assignMock).toHaveBeenCalledTimes(1);
  });

  it('clears the first name BEFORE redirecting (session hygiene)', async () => {
    await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    await flushSignOut();
    // Ordering matters — a stale greeting must be wiped before nav.
    const clearOrder = clearStudentFirstNameMock.mock.invocationCallOrder[0];
    const assignOrder = assignMock.mock.invocationCallOrder[0];
    expect(clearOrder).toBeLessThan(assignOrder);
  });

  it('resets the countdown on user interaction', async () => {
    await mount(() => useStudentIdleTimeout(true));

    // Advance most of the window, then interact — resetting the timer.
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS - 1000);
      window.dispatchEvent(new Event('keydown'));
    });
    // The original deadline passes, but the reset pushed it out.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(signOutMock).not.toHaveBeenCalled();

    // A full fresh window from the interaction does trigger sign-out.
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  it('throttles interaction resets to once per 5 seconds', async () => {
    await mount(() => useStudentIdleTimeout(true));

    // First interaction resets at t=0 (throttle already satisfied since
    // lastInteractionAt seeds at mount time... fire well after mount).
    act(() => {
      vi.advanceTimersByTime(6000);
      window.dispatchEvent(new Event('mousemove')); // resets, deadline now +15m
    });

    // A second interaction 2s later is inside the 5s throttle — ignored,
    // so the deadline stays anchored to the previous reset.
    act(() => {
      vi.advanceTimersByTime(2000);
      window.dispatchEvent(new Event('mousemove'));
    });

    // From the FIRST (honored) reset, 15m elapses → sign-out. The throttled
    // second event did not push the deadline further out.
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS - 2000);
    });
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  it('does not arm any timer when disabled', async () => {
    await mount(() => useStudentIdleTimeout(false));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS * 2);
      window.dispatchEvent(new Event('click'));
    });
    expect(signOutMock).not.toHaveBeenCalled();
    expect(assignMock).not.toHaveBeenCalled();
  });

  it('tears down timer and listeners on unmount', async () => {
    const { unmount } = await mount(() => useStudentIdleTimeout(true));
    unmount();
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS * 2);
      window.dispatchEvent(new Event('keydown'));
    });
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it('redirects to a custom path when provided', async () => {
    await mount(() => useStudentIdleTimeout(true, '/join'));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    await flushSignOut();
    expect(assignMock).toHaveBeenCalledWith('/join');
  });

  it('swallows a rejected firebase signOut without breaking the redirect', async () => {
    signOutMock.mockRejectedValueOnce(new Error('network'));
    await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    await flushSignOut();
    // The redirect is the real remediation and must happen regardless.
    expect(assignMock).toHaveBeenCalledWith(
      `${STUDENT_IDLE_LOGIN_PATH}&next=${encodeURIComponent('/quiz')}`
    );
  });
  it('stays signed in while another tab is in use', async () => {
    await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS - 60_000);
      setStamp(Date.now());
      vi.advanceTimersByTime(60_000);
    });
    expect(signOutMock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS - 60_000);
    });
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  it('stays signed in while the student works inside an embedded frame', async () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    frame.focus();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS * 3);
    });
    expect(signOutMock).not.toHaveBeenCalled();
    frame.remove();
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  it('counts scrolling as activity', async () => {
    await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS - 1000);
      window.dispatchEvent(new Event('wheel'));
      vi.advanceTimersByTime(1000);
    });
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it('warns one minute before sign-out and still signs out at 15 minutes', async () => {
    const { result } = await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(
        STUDENT_IDLE_TIMEOUT_MS - STUDENT_IDLE_WARNING_MS - 1000
      );
    });
    expect(result.current.warning).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.warning).toBe(true);
    expect(signOutMock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_WARNING_MS);
    });
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  it('clears the warning on interaction and moves sign-out 15 minutes out', async () => {
    const { result } = await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS - STUDENT_IDLE_WARNING_MS);
    });
    expect(result.current.warning).toBe(true);
    act(() => {
      window.dispatchEvent(new Event('keydown'));
    });
    expect(result.current.warning).toBe(false);
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS - 1000);
    });
    expect(signOutMock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  it('never warns when disabled', async () => {
    const { result } = await mount(() => useStudentIdleTimeout(false));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    expect(result.current.warning).toBe(false);
  });

  it('signs a session left unused in a closed tab out on load, back to the assignment link', async () => {
    const now = Date.now();
    setStamp(now - STUDENT_IDLE_TIMEOUT_MS - 1);
    window.location.search = '?code=ABC';
    await mount(() => useStudentIdleTimeout(true));
    expect(signOutMock).toHaveBeenCalledTimes(1);
    // The stale activity time is kept, not refreshed by the page load.
    expect(stampAt()).toBe(now - STUDENT_IDLE_TIMEOUT_MS - 1);
    await flushSignOut();
    expect(assignMock).toHaveBeenCalledWith(
      `${STUDENT_IDLE_LOGIN_PATH}&next=${encodeURIComponent('/quiz?code=ABC')}`
    );
  });

  it('returns to the assignment link after an idle sign-out mid-session', async () => {
    window.location.search = '?code=ABC';
    await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    await flushSignOut();
    expect(assignMock).toHaveBeenCalledWith(
      `${STUDENT_IDLE_LOGIN_PATH}&next=${encodeURIComponent('/quiz?code=ABC')}`
    );
  });

  it('returns to the Guided Learning session after an idle sign-out', async () => {
    window.location.pathname = '/guided-learning/gl-1';
    window.location.search = '';
    await mount(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    await flushSignOut();
    expect(assignMock).toHaveBeenCalledWith(
      `${STUDENT_IDLE_LOGIN_PATH}&next=${encodeURIComponent('/guided-learning/gl-1')}`
    );
  });

  it('only counts activity from this same sign-in on this device', async () => {
    const now = Date.now();
    const old = now - STUDENT_IDLE_TIMEOUT_MS - 1;
    const stale = (user = student()) => isStudentSessionStale(user, now);
    // No activity recorded yet, even long after sign-in: never stale.
    expect(await stale()).toBe(false);
    setStamp(now - 60_000);
    expect(await stale()).toBe(false);
    setStamp(old);
    expect(await stale()).toBe(true);
    // Another student, or a fresh sign-in by the same student, starts clean.
    setStamp(old, 'stu-2');
    expect(await stale()).toBe(false);
    setStamp(old, 'stu-1', '1764400000');
    expect(await stale()).toBe(false);
    // An old number-only stamp is ignored.
    localStorage.setItem('sb_student_last_activity', String(old));
    expect(await stale()).toBe(false);
    expect(await isStudentSessionStale(null, now)).toBe(false);
  });

  it('still signs out after the student signs in on another device', async () => {
    const now = Date.now();
    setStamp(now - STUDENT_IDLE_TIMEOUT_MS - 1);
    const elsewhere = {
      ...student(),
      metadata: { lastSignInTime: new Date(now).toUTCString() },
    };
    expect(await isStudentSessionStale(elsewhere, now)).toBe(true);
  });

  it('records activity on live-session pages without ever signing out there', async () => {
    const { result } = await mount(() =>
      useStudentIdleTimeout(true, STUDENT_IDLE_LOGIN_PATH, true)
    );
    expect(stampAt()).toBeGreaterThan(0);
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS * 2);
      window.dispatchEvent(new Event('keydown'));
    });
    expect(stampAt()).toBe(Date.now());
    expect(result.current.warning).toBe(false);
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it('leaves a stale stamp for the page bootstrap on live-session pages', async () => {
    const old = Date.now() - STUDENT_IDLE_TIMEOUT_MS - 1;
    setStamp(old);
    await mount(() =>
      useStudentIdleTimeout(true, STUDENT_IDLE_LOGIN_PATH, true)
    );
    expect(stampAt()).toBe(old);
    expect(signOutMock).not.toHaveBeenCalled();
    expect(await signOutStaleStudentSession()).toBe(true);
  });

  it('signs out a stale student before a student app joins, and never a teacher', async () => {
    setStamp(Date.now() - 2 * STUDENT_IDLE_TIMEOUT_MS);
    mockAuth.currentUser = student({});
    expect(await signOutStaleStudentSession()).toBe(false);
    expect(signOutMock).not.toHaveBeenCalled();
    mockAuth.currentUser = student();
    window.location.search = '?code=ABC';
    expect(await signOutStaleStudentSession()).toBe(true);
    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(assignMock).toHaveBeenCalledWith(
      `${STUDENT_IDLE_LOGIN_PATH}&next=${encodeURIComponent('/quiz?code=ABC')}`
    );
  });

  it('signs a stale PIN student out in place so they enter the PIN again', async () => {
    setStamp(Date.now() - 2 * STUDENT_IDLE_TIMEOUT_MS);
    mockAuth.currentUser = student({ studentRole: true, pinLogin: true });
    expect(await signOutStaleStudentSession()).toBe(false);
    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(assignMock).not.toHaveBeenCalled();
  });
});
