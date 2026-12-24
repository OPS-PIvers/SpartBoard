import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  studentPreviewBlocksWrite,
  updateViewAsTabState,
} from '@/utils/viewAsTab';
import {
  onIdTokenChanged,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { isCourseLinkPath } from '@/utils/myAssignmentsPath';
import { StudentIdleWarning } from '@/components/student/StudentIdleWarning';
import { auth, isAuthBypass } from '@/config/firebase';
import { dropOtherStudentsQuizDrafts } from '@/components/quiz/quizDraftStore';
import {
  idleLoginWithNext,
  isStudentSessionStale,
  useStudentIdleTimeout,
  STUDENT_LOGIN_PATH,
  STUDENT_SIGNED_OUT_LOGIN_PATH,
} from '@/hooks/useStudentIdleTimeout';
import {
  StudentAuthContext,
  STUDENT_FIRST_NAME_KEY,
  clearStudentDeviceData,
  clearStudentFirstName,
  type StudentAuthStatus,
  type StudentAuthValue,
} from './StudentAuthContextValue';
import { readStaffIdentity } from '@/utils/staffAudience';
import { PageLoader } from '@/components/common/PageLoader';

const readFirstName = (): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STUDENT_FIRST_NAME_KEY);
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
};

const PROTECTED_STUDENT_PATH_PREFIXES: readonly string[] = [
  '/my-assignments',
  '/student/assignments', // Reserved for future use.
  '/flashcards/a/',
  '/writing/',
];

const isProtectedStudentRoute = (pathname: string): boolean =>
  PROTECTED_STUDENT_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));

interface ValidatedStudentClaims {
  orgId: string;
  classIds: string[];
  pinLogin: boolean;
}

export type StudentClaimRejectionReason = 'no-classes' | 'invalid-claims';

type ClaimExtractionResult =
  | { ok: true; value: ValidatedStudentClaims }
  | { ok: false; reason: StudentClaimRejectionReason };

async function extractStudentClaims(
  user: User
): Promise<ClaimExtractionResult> {
  const result = await user.getIdTokenResult();
  const claims = result.claims;

  if (claims.studentRole !== true) {
    return { ok: false, reason: 'invalid-claims' };
  }
  if (typeof claims.orgId !== 'string' || claims.orgId.length === 0) {
    return { ok: false, reason: 'invalid-claims' };
  }
  const rawClassIds: unknown = claims.classIds;
  if (!Array.isArray(rawClassIds)) {
    return { ok: false, reason: 'invalid-claims' };
  }
  if (!rawClassIds.every((c): c is string => typeof c === 'string')) {
    return { ok: false, reason: 'invalid-claims' };
  }
  if (rawClassIds.length === 0) {
    return { ok: false, reason: 'no-classes' };
  }

  return {
    ok: true,
    value: {
      orgId: claims.orgId,
      classIds: rawClassIds,
      pinLogin: claims.pinLogin === true,
    },
  };
}

const MOCK_STUDENT: Omit<StudentAuthValue, 'signOut'> & {
  status: 'authenticated';
} = {
  status: 'authenticated',
  pseudonymUid: 'mock-student',
  orgId: 'mock-org',
  classIds: ['mock-class-1'],
  firstName: 'Demo',
  pinLogin: false,
};

interface ProviderState {
  status: StudentAuthStatus;
  pseudonymUid: string | null;
  orgId: string | null;
  classIds: string[];
  firstName: string | null;
  pinLogin: boolean;
}

const INITIAL_STATE: ProviderState = {
  status: 'loading',
  pseudonymUid: null,
  orgId: null,
  classIds: [],
  firstName: null,
  pinLogin: false,
};

const UNAUTH_STATE: ProviderState = {
  status: 'unauthenticated',
  pseudonymUid: null,
  orgId: null,
  classIds: [],
  firstName: null,
  pinLogin: false,
};

function redirectToLoginIfProtected(
  reason?: StudentClaimRejectionReason
): void {
  if (typeof window === 'undefined') return;
  if (!isProtectedStudentRoute(window.location.pathname)) return;
  const params = new URLSearchParams();
  if (reason) params.set('reason', reason);
  if (
    window.location.pathname.startsWith('/flashcards/a/') ||
    window.location.pathname.startsWith('/writing/') ||
    isCourseLinkPath(window.location.pathname)
  ) {
    params.set('next', window.location.pathname);
  }
  const query = params.toString();
  const target = query ? `${STUDENT_LOGIN_PATH}?${query}` : STUDENT_LOGIN_PATH;
  if (studentPreviewBlocksWrite()) {
    updateViewAsTabState({ ended: true });
    return;
  }
  window.location.assign(target);
}

export const StudentAuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<ProviderState>(() =>
    isAuthBypass
      ? {
          status: MOCK_STUDENT.status,
          pseudonymUid: MOCK_STUDENT.pseudonymUid,
          orgId: MOCK_STUDENT.orgId,
          classIds: MOCK_STUDENT.classIds,
          firstName: MOCK_STUDENT.firstName,
          pinLogin: false,
        }
      : INITIAL_STATE
  );

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (isAuthBypass) return;

    const unsubscribe = onIdTokenChanged(auth, (user) => {
      if (!user) {
        if (!mountedRef.current) return;
        setState(UNAUTH_STATE);
        redirectToLoginIfProtected();
        return;
      }

      void extractStudentClaims(user).then(
        async (outcome) => {
          if (!mountedRef.current) return;
          if (auth.currentUser?.uid !== user.uid) return;

          if (!outcome.ok) {
            clearStudentDeviceData();
            const staff = await readStaffIdentity(user).catch(() => null);
            if (!mountedRef.current || auth.currentUser?.uid !== user.uid)
              return;
            if (!staff)
              void firebaseSignOut(auth).catch(() => {
                // Swallow — the redirect below is the actual remediation.
              });
            setState(UNAUTH_STATE);
            redirectToLoginIfProtected(outcome.reason);
            return;
          }

          const stale =
            !studentPreviewBlocksWrite() && (await isStudentSessionStale(user));
          if (!mountedRef.current || auth.currentUser?.uid !== user.uid) return;
          if (stale) {
            clearStudentFirstName();
            setState(UNAUTH_STATE);
            void firebaseSignOut(auth)
              .catch(() => undefined)
              .finally(() => window.location.assign(idleLoginWithNext()));
            return;
          }

          dropOtherStudentsQuizDrafts(user);
          setState({
            status: 'authenticated',
            pseudonymUid: user.uid,
            orgId: outcome.value.orgId,
            classIds: outcome.value.classIds,
            firstName: readFirstName(),
            pinLogin: outcome.value.pinLogin,
          });
        },
        () => {
          if (!mountedRef.current) return;
          clearStudentFirstName();
          setState(UNAUTH_STATE);
          redirectToLoginIfProtected('invalid-claims');
        }
      );
    });

    return unsubscribe;
  }, []);

  const { warning: idleWarning } = useStudentIdleTimeout(
    !isAuthBypass &&
      state.status === 'authenticated' &&
      !studentPreviewBlocksWrite()
  );

  const signOut = useCallback(async () => {
    if (studentPreviewBlocksWrite()) {
      updateViewAsTabState({ ended: true });
      await firebaseSignOut(auth).catch(() => undefined);
      return;
    }
    clearStudentDeviceData();
    if (isAuthBypass) {
      setState(UNAUTH_STATE);
      if (typeof window !== 'undefined') {
        window.location.assign(STUDENT_SIGNED_OUT_LOGIN_PATH);
      }
      return;
    }
    try {
      await firebaseSignOut(auth);
    } finally {
      if (typeof window !== 'undefined') {
        window.location.assign(STUDENT_SIGNED_OUT_LOGIN_PATH);
      }
    }
  }, []);

  const value = useMemo<StudentAuthValue>(
    () => ({
      status: state.status,
      pseudonymUid: state.pseudonymUid,
      orgId: state.orgId,
      classIds: state.classIds,
      firstName: state.firstName,
      pinLogin: state.pinLogin,
      signOut,
    }),
    [
      state.status,
      state.pseudonymUid,
      state.orgId,
      state.classIds,
      state.firstName,
      state.pinLogin,
      signOut,
    ]
  );

  return (
    <StudentAuthContext.Provider value={value}>
      {children}
      <StudentIdleWarning visible={idleWarning} />
    </StudentAuthContext.Provider>
  );
};

const StudentAuthLoader: React.FC = () => (
  <PageLoader className="bg-slate-50" />
);

export const RequireStudentAuth: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { status } = React.useContext(StudentAuthContext) ?? {
    status: 'loading' as StudentAuthStatus,
  };

  if (status === 'loading') return <StudentAuthLoader />;
  if (status === 'unauthenticated') return null;
  return <>{children}</>;
};
