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
  signOutStaleStudentSession,
  useStudentIdleTimeout,
  STUDENT_IDLE_TIMEOUT_MS,
  STUDENT_IDLE_LOGIN_PATH,
  STUDENT_IDLE_WARNING_MS,
} from '@/hooks/useStudentIdleTimeout';

const SIGN_IN = 'Mon, 30 Nov 2026 15:00:00 GMT';
const student = (claims: Record<string, unknown> = { studentRole: true }) => ({
  uid: 'stu-1',
  isAnonymous: false,
  metadata: { lastSignInTime: SIGN_IN },
  getIdTokenResult: () => Promise.resolve({ claims }),
});
const setStamp = (at: number, uid = 'stu-1', signIn = SIGN_IN) =>
  localStorage.setItem(
    'sb_student_last_activity',
    JSON.stringify({ uid, signIn, at })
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
    mockAuth.currentUser = student();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('signs out and redirects after the 15-minute idle window', async () => {
    renderHook(() => useStudentIdleTimeout(true));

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
    renderHook(() => useStudentIdleTimeout(true));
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

  it('still redirects when sign-out never settles', () => {
    signOutMock.mockReturnValueOnce(new Promise<void>(() => undefined));
    renderHook(() => useStudentIdleTimeout(true));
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
    renderHook(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    await flushSignOut();
    // Ordering matters — a stale greeting must be wiped before nav.
    const clearOrder = clearStudentFirstNameMock.mock.invocationCallOrder[0];
    const assignOrder = assignMock.mock.invocationCallOrder[0];
    expect(clearOrder).toBeLessThan(assignOrder);
  });

  it('resets the countdown on user interaction', () => {
    renderHook(() => useStudentIdleTimeout(true));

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

  it('throttles interaction resets to once per 5 seconds', () => {
    renderHook(() => useStudentIdleTimeout(true));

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

  it('does not arm any timer when disabled', () => {
    renderHook(() => useStudentIdleTimeout(false));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS * 2);
      window.dispatchEvent(new Event('click'));
    });
    expect(signOutMock).not.toHaveBeenCalled();
    expect(assignMock).not.toHaveBeenCalled();
  });

  it('tears down timer and listeners on unmount', () => {
    const { unmount } = renderHook(() => useStudentIdleTimeout(true));
    unmount();
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS * 2);
      window.dispatchEvent(new Event('keydown'));
    });
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it('redirects to a custom path when provided', async () => {
    renderHook(() => useStudentIdleTimeout(true, '/join'));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    await flushSignOut();
    expect(assignMock).toHaveBeenCalledWith('/join');
  });

  it('swallows a rejected firebase signOut without breaking the redirect', async () => {
    signOutMock.mockRejectedValueOnce(new Error('network'));
    renderHook(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    await flushSignOut();
    // The redirect is the real remediation and must happen regardless.
    expect(assignMock).toHaveBeenCalledWith(
      `${STUDENT_IDLE_LOGIN_PATH}&next=${encodeURIComponent('/quiz')}`
    );
  });
  it('stays signed in while another tab is in use', () => {
    renderHook(() => useStudentIdleTimeout(true));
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

  it('stays signed in while the student works inside an embedded frame', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    frame.focus();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    renderHook(() => useStudentIdleTimeout(true));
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

  it('counts scrolling as activity', () => {
    renderHook(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS - 1000);
      window.dispatchEvent(new Event('wheel'));
      vi.advanceTimersByTime(1000);
    });
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it('warns one minute before sign-out and still signs out at 15 minutes', () => {
    const { result } = renderHook(() => useStudentIdleTimeout(true));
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

  it('clears the warning on interaction and moves sign-out 15 minutes out', () => {
    const { result } = renderHook(() => useStudentIdleTimeout(true));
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

  it('never warns when disabled', () => {
    const { result } = renderHook(() => useStudentIdleTimeout(false));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    expect(result.current.warning).toBe(false);
  });

  it('signs a session left unused in a closed tab out on load, back to the assignment link', async () => {
    const now = Date.now();
    setStamp(now - STUDENT_IDLE_TIMEOUT_MS - 1);
    window.location.search = '?code=ABC';
    renderHook(() => useStudentIdleTimeout(true));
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
    renderHook(() => useStudentIdleTimeout(true));
    act(() => {
      vi.advanceTimersByTime(STUDENT_IDLE_TIMEOUT_MS);
    });
    await flushSignOut();
    expect(assignMock).toHaveBeenCalledWith(
      `${STUDENT_IDLE_LOGIN_PATH}&next=${encodeURIComponent('/quiz?code=ABC')}`
    );
  });

  it('only counts activity from this same sign-in on this device', () => {
    const now = Date.now();
    const old = now - STUDENT_IDLE_TIMEOUT_MS - 1;
    // No activity recorded yet, even long after sign-in: never stale.
    expect(isStudentSessionStale(student(), now)).toBe(false);
    setStamp(now - 60_000);
    expect(isStudentSessionStale(student(), now)).toBe(false);
    setStamp(old);
    expect(isStudentSessionStale(student(), now)).toBe(true);
    // Another student, or a fresh sign-in by the same student, starts clean.
    setStamp(old, 'stu-2');
    expect(isStudentSessionStale(student(), now)).toBe(false);
    setStamp(old, 'stu-1', 'Sun, 29 Nov 2026 15:00:00 GMT');
    expect(isStudentSessionStale(student(), now)).toBe(false);
    // An old number-only stamp is ignored.
    localStorage.setItem('sb_student_last_activity', String(old));
    expect(isStudentSessionStale(student(), now)).toBe(false);
    expect(isStudentSessionStale(null, now)).toBe(false);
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
