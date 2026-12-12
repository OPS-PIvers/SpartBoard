import { useEffect, useState } from 'react';
import { signInAnonymously } from 'firebase/auth';
import { auth } from '@/config/firebase';
import { dropPinLogin, pinLoginProvenInThisTab } from '@/utils/pinLoginScope';
import { logError } from '@/utils/logError';
import { signOutStaleStudentSession } from '@/hooks/useStudentIdleTimeout';
import { dropOtherStudentsQuizDrafts } from '@/components/quiz/quizDraftStore';

export interface StudentAuthBootstrapOptions {
  /** False skips sign-in entirely (teacher preview links). */
  enabled?: boolean;
  /** Quiz and Video Activity keep a PIN-bridge token; every other app drops it. */
  keepPinLogin?: boolean;
  /** Read studentRole, pinLogin and classIds; a failed read then fails the sign-in. */
  readClaims?: boolean;
  /** /join still signs in anonymously when IndexedDB hydration fails. */
  continueOnHydrationError?: boolean;
  /** Tag for the error log when sign-in fails. */
  label: string;
}

export interface StudentAuthBootstrap {
  ready: boolean;
  failed: boolean;
  uid: string | null;
  /** The ClassLink or Classroom `studentRole` claim. */
  isStudentRole: boolean;
  /** A `pinLoginV1` token: signed in for one session only. */
  isPinLogin: boolean;
  /** The token's `classIds` claim; empty for anonymous joiners. */
  classIds: string[];
}

const INITIAL: StudentAuthBootstrap = {
  ready: false,
  failed: false,
  uid: null,
  isStudentRole: false,
  isPinLogin: false,
  classIds: [],
};

/** The one student-app sign-in: wait for hydration, keep an SSO user, else sign in anonymously. */
export async function bootstrapStudentAuth(
  options: Omit<StudentAuthBootstrapOptions, 'enabled'>
): Promise<StudentAuthBootstrap> {
  try {
    // Awaiting hydration stops a full-page hop from /my-assignments demoting the SSO user.
    try {
      await auth.authStateReady();
    } catch (err) {
      if (!options.continueOnHydrationError) throw err;
      console.warn(`[${options.label}] authStateReady failed:`, err);
    }
    // A student who walked away from a closed tab is not resumed by the next person at the browser.
    if (await signOutStaleStudentSession()) {
      return INITIAL;
    }
    // Auth is shared by every tab, so quiz and video never sign out here; the join step drops an unproven PIN token.
    if (!options.keepPinLogin) await dropPinLogin(auth);
    const existing = auth.currentUser;
    dropOtherStudentsQuizDrafts(existing);
    const user = existing ?? (await signInAnonymously(auth)).user;
    const result: StudentAuthBootstrap = {
      ...INITIAL,
      ready: true,
      uid: user.uid,
    };
    if (options.readClaims && existing && !existing.isAnonymous) {
      const { claims } = await existing.getIdTokenResult();
      // A PIN token this tab never proved is someone else's, so it must not auto-join.
      if (claims?.pinLogin === true && !pinLoginProvenInThisTab(existing.uid))
        return result;
      result.isStudentRole = claims?.studentRole === true;
      result.isPinLogin = claims?.pinLogin === true;
      const raw: unknown = claims?.classIds;
      if (Array.isArray(raw)) {
        result.classIds = raw.filter(
          (id): id is string => typeof id === 'string' && id.length > 0
        );
      }
    }
    return result;
  } catch (err) {
    logError(`${options.label}.authInit`, err);
    return {
      ...INITIAL,
      ready: true,
      failed: true,
      uid: auth.currentUser?.uid ?? null,
    };
  }
}

/** Runs `bootstrapStudentAuth` once on mount. */
export function useStudentAuthBootstrap({
  enabled = true,
  keepPinLogin = false,
  readClaims = false,
  continueOnHydrationError = false,
  label,
}: StudentAuthBootstrapOptions): StudentAuthBootstrap {
  const [state, setState] = useState<StudentAuthBootstrap>(INITIAL);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void bootstrapStudentAuth({
      keepPinLogin,
      readClaims,
      continueOnHydrationError,
      label,
    }).then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, keepPinLogin, readClaims, continueOnHydrationError, label]);
  return state;
}
