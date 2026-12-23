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

let knownSession: { uid: string; session: string } | null = null;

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

export async function isStudentSessionStale(
  user: StampUser | null | undefined,
  now: number = Date.now()
): Promise<boolean> {
  if (!user || !(await studentSession(user))) return false;
  const lastActive = readSharedActivity(user);
  return lastActive > 0 && now - lastActive >= STUDENT_IDLE_TIMEOUT_MS;
}

export function resetStudentSessionForTest(): void {
  knownSession = null;
}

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
  if (pinLogin) return false;
  window.location.assign(idleLoginWithNext());
  return true;
}

const isFocusInsideFrame = (): boolean =>
  document.hasFocus() && document.activeElement instanceof HTMLIFrameElement;

export function useStudentIdleTimeout(
  enabled: boolean,
  redirectPath: string = STUDENT_IDLE_LOGIN_PATH,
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
      clearStudentDeviceData();
      knownSession = null;
      let redirected = false;
      const redirect = () => {
        if (redirected) return;
        redirected = true;
        window.location.assign(target);
      };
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
      const stale = await isStudentSessionStale(user);
      if (cancelled) return;
      if (stale) {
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
