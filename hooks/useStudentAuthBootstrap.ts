import { useEffect, useState } from 'react';
import { signInAnonymously } from 'firebase/auth';
import { auth } from '@/config/firebase';
import { dropPinLogin, pinLoginProvenInThisTab } from '@/utils/pinLoginScope';
import { logError } from '@/utils/logError';
import { signOutStaleStudentSession } from '@/hooks/useStudentIdleTimeout';
import { dropOtherStudentsQuizDrafts } from '@/components/quiz/quizDraftStore';

export interface StudentAuthBootstrapOptions {
  enabled?: boolean;
  keepPinLogin?: boolean;
  readClaims?: boolean;
  continueOnHydrationError?: boolean;
  label: string;
}

export interface StudentAuthBootstrap {
  ready: boolean;
  failed: boolean;
  uid: string | null;
  isStudentRole: boolean;
  isPinLogin: boolean;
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

export async function bootstrapStudentAuth(
  options: Omit<StudentAuthBootstrapOptions, 'enabled'>
): Promise<StudentAuthBootstrap> {
  try {
    try {
      await auth.authStateReady();
    } catch (err) {
      if (!options.continueOnHydrationError) throw err;
      console.warn(`[${options.label}] authStateReady failed:`, err);
    }
    if (await signOutStaleStudentSession()) {
      return INITIAL;
    }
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
