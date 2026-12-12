/**
 * useStudentIdleTimeout — 15-minute idle auto-sign-out for student sessions
 * on shared Chromebook carts.
 *
 * A single setTimeout, reset on interaction (throttled to once per 5s). On
 * expiry, calls `firebaseSignOut` and redirects to `/student/login`. The
 * 15-min window is meaningfully shorter than the ~1h custom-token TTL so
 * the worst-case exposure window on a walk-away is 15 min, not 60.
 *
 * `enabled=false` fully tears down listeners and timers so teachers
 * previewing student routes are never timed out.
 */

import { useEffect, useState } from 'react';
import { signOut as firebaseSignOut, type User } from 'firebase/auth';
import { auth } from '@/config/firebase';
import { clearStudentDeviceData } from '@/context/StudentAuthContextValue';
import { resolveNextTarget } from '@/utils/studentJoinRouting';
import { studentPreviewBlocksWrite } from '@/utils/viewAsTab';

export const STUDENT_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const STUDENT_IDLE_WARNING_MS = 60 * 1000;
const INTERACTION_THROTTLE_MS = 5 * 1000;
export const STUDENT_LOGIN_PATH = '/student/login';
export const STUDENT_IDLE_LOGIN_PATH = `${STUDENT_LOGIN_PATH}?reason=idle`;
export const STUDENT_SIGNED_OUT_LOGIN_PATH = `${STUDENT_LOGIN_PATH}?reason=signed-out`;
const SHARED_ACTIVITY_KEY = 'sb_student_last_activity';

interface ActivityStamp {
  uid: string;
  session: string;
  at: number;
}

const readStamp = (): ActivityStamp | null => {
  try {
    const raw: unknown = JSON.parse(
      window.localStorage.getItem(SHARED_ACTIVITY_KEY) ?? 'null'
    );
    if (!raw || typeof raw !== 'object') return null;
    const { uid, session, at } = raw as Partial<ActivityStamp>;
    if (typeof uid !== 'string' || typeof session !== 'string') return null;
    if (typeof at !== 'number' || !Number.isFinite(at)) return null;
    return { uid, session, at };
  } catch {
    return null;
  }
};

type StampUser = {
  uid: string;
  getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
};

// The sign-in this device holds, so a sign-in on another device never matches it.
let knownSession: { uid: string; session: string } | null = null;

/** This device's sign-in, from the token's `auth_time`; empty when it can't be read. */
async function studentSession(user: StampUser): Promise<string> {
  if (knownSession?.uid === user.uid) return knownSession.session;
  try {
    const { claims } = await user.getIdTokenResult();
    const authTime: unknown = claims?.auth_time;
    const session =
      typeof authTime === 'string' || typeof authTime === 'number'
        ? String(authTime)
        : '';
    if (session) knownSession = { uid: user.uid, session };
    return session;
  } catch {
    return '';
  }
}

/** This sign-in's last activity in any tab, on this device's clock; 0 when none is recorded. */
const readSharedActivity = (user: Pick<User, 'uid'> | null): number => {
  const stamp = readStamp();
  if (!user || !stamp || knownSession?.uid !== user.uid) return 0;
  return stamp.uid === user.uid && stamp.session === knownSession.session
    ? stamp.at
    : 0;
};

const writeSharedActivity = (at: number): void => {
  const user = auth.currentUser;
  if (!user || knownSession?.uid !== user.uid) return;
  try {
    const stamp: ActivityStamp = {
      uid: user.uid,
      session: knownSession.session,
      at,
    };
    window.localStorage.setItem(SHARED_ACTIVITY_KEY, JSON.stringify(stamp));
  } catch {
    // Storage blocked: this tab's own activity still counts.
  }
};

/** True when this device's sign-in was last used more than the idle limit ago. */
export async function isStudentSessionStale(
  user: StampUser | null | undefined,
  now: number = Date.now()
): Promise<boolean> {
  if (!user || !(await studentSession(user))) return false;
  const lastActive = readSharedActivity(user);
  return lastActive > 0 && now - lastActive >= STUDENT_IDLE_TIMEOUT_MS;
}

/** For tests: forget the cached sign-in. */
export function resetStudentSessionForTest(): void {
  knownSession = null;
}

/** The idle login path, returning to this assignment link after sign-in when it is one. */
export function idleLoginWithNext(
  redirectPath: string = STUDENT_IDLE_LOGIN_PATH
): string {
  if (!redirectPath.startsWith(STUDENT_LOGIN_PATH)) return redirectPath;
  const next = resolveNextTarget(
    `${window.location.pathname}${window.location.search ?? ''}`
  );
  if (!next || !redirectPath.includes('?')) return redirectPath;
  return `${redirectPath}&next=${encodeURIComponent(next)}`;
}

/** Signs out a stale `studentRole` session; true when it is sending the student to sign in again. */
export async function signOutStaleStudentSession(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous || studentPreviewBlocksWrite()) return false;
  if (!(await isStudentSessionStale(user))) return false;
  let pinLogin: boolean;
  try {
    const { claims } = await user.getIdTokenResult();
    if (claims?.studentRole !== true) return false;
    pinLogin = claims.pinLogin === true;
  } catch {
    return false;
  }
  clearStudentDeviceData();
  knownSession = null;
  await firebaseSignOut(auth).catch(() => undefined);
  // A PIN student enters the PIN again on this page; a ClassLink student signs in again.
  if (pinLogin) return false;
  window.location.assign(idleLoginWithNext());
  return true;
}

const isFocusInsideFrame = (): boolean =>
  document.hasFocus() && document.activeElement instanceof HTMLIFrameElement;

export function useStudentIdleTimeout(
  enabled: boolean,
  redirectPath: string = STUDENT_IDLE_LOGIN_PATH,
  /** Only record activity: for student pages where a long quiet stretch is normal. */
  stampOnly = false
): { warning: boolean } {
  const [warning, setWarning] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    if (typeof window === 'undefined') return;

    let timeoutId: number | undefined;
    let cancelled = false;
    let lastInteractionAt = Date.now();

    const triggerIdleSignOut = () => {
      const target = idleLoginWithNext(redirectPath);
      // Always clear the cached first name before tearing down the
      // session — same hygiene as the explicit `signOut()` and the
      // claim-rejection path. Without this, a tab that idles out on a
      // shared cart leaves the previous student's greeting in
      // sessionStorage until the next successful login overwrites it.
      clearStudentDeviceData();
      knownSession = null;
      // Redirect after sign-out settles so the provider's bare login redirect can't replace ?reason=idle.
      let redirected = false;
      const redirect = () => {
        if (redirected) return;
        redirected = true;
        window.location.assign(target);
      };
      // A hung sign-out still redirects.
      window.setTimeout(redirect, 3000);
      void firebaseSignOut(auth)
        .catch(() => undefined)
        .finally(redirect);
    };

    const scheduleTimeout = (
      delay: number = STUDENT_IDLE_TIMEOUT_MS - STUDENT_IDLE_WARNING_MS
    ) => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(onTimeout, delay);
    };

    // Sign-out is shared by every tab, so activity in another tab or inside an embedded frame counts too.
    function onTimeout() {
      const now = Date.now();
      if (isFocusInsideFrame()) {
        lastInteractionAt = now;
        writeSharedActivity(now);
      }
      const lastActive = Math.max(
        lastInteractionAt,
        readSharedActivity(auth.currentUser)
      );
      const remaining = lastActive + STUDENT_IDLE_TIMEOUT_MS - now;
      if (remaining > STUDENT_IDLE_WARNING_MS) {
        setWarning(false);
        scheduleTimeout(remaining - STUDENT_IDLE_WARNING_MS);
      } else if (remaining > 0) {
        setWarning(true);
        scheduleTimeout(remaining);
      } else {
        triggerIdleSignOut();
      }
    }

    const handleInteraction = () => {
      const now = Date.now();
      if (now - lastInteractionAt < INTERACTION_THROTTLE_MS) return;
      lastInteractionAt = now;
      writeSharedActivity(now);
      if (stampOnly) return;
      setWarning(false);
      scheduleTimeout();
    };

    const events = [
      'mousemove',
      'pointerdown',
      'keydown',
      'touchstart',
      'click',
      'wheel',
      'scroll',
    ] as const;
    const options: AddEventListenerOptions = { passive: true, capture: true };

    const start = async () => {
      const user = auth.currentUser;
      // A session left unused in a closed tab is stale on load; its last activity must not be overwritten first.
      const stale = await isStudentSessionStale(user);
      if (cancelled) return;
      if (stale) {
        // Stamp-only pages leave the sign-out to the page's own bootstrap, which must still see the stale stamp.
        if (!stampOnly) triggerIdleSignOut();
        return;
      }
      if (user) await studentSession(user);
      if (cancelled) return;
      lastInteractionAt = Date.now();
      writeSharedActivity(lastInteractionAt);
      if (!stampOnly) scheduleTimeout();
      events.forEach((event) => {
        window.addEventListener(event, handleInteraction, options);
      });
    };
    void start();

    return () => {
      cancelled = true;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      events.forEach((event) => {
        window.removeEventListener(event, handleInteraction, options);
      });
    };
  }, [enabled, redirectPath, stampOnly]);

  return { warning: enabled && warning };
}
