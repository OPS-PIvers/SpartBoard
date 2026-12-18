import React, { useEffect, useState } from 'react';
import { onIdTokenChanged } from 'firebase/auth';
import { auth, isAuthBypass } from '@/config/firebase';
import {
  STUDENT_IDLE_LOGIN_PATH,
  useStudentIdleTimeout,
} from '@/hooks/useStudentIdleTimeout';
import { studentPreviewBlocksWrite } from '@/utils/viewAsTab';
import { StudentIdleWarning } from './StudentIdleWarning';

export const StudentIdleTimeoutGuard: React.FC<{
  stampOnly?: boolean;
}> = ({ stampOnly = false }) => {
  const [isStudentRole, setIsStudentRole] = useState(false);
  const [isPinLogin, setIsPinLogin] = useState(false);

  useEffect(() => {
    if (isAuthBypass) return;
    let cancelled = false;
    const unsubscribe = onIdTokenChanged(auth, (user) => {
      if (!user) {
        if (!cancelled) setIsStudentRole(false);
        return;
      }
      void user
        .getIdTokenResult()
        .then((result) => {
          if (cancelled) return;
          if (auth.currentUser?.uid !== user.uid) return;
          setIsStudentRole(result.claims.studentRole === true);
          setIsPinLogin(result.claims.pinLogin === true);
        })
        .catch(() => {
          if (!cancelled) setIsStudentRole(false);
        });
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const redirectPath = isPinLogin
    ? `${window.location.pathname}${window.location.search}`
    : STUDENT_IDLE_LOGIN_PATH;
  const { warning } = useStudentIdleTimeout(
    isStudentRole && !studentPreviewBlocksWrite(),
    redirectPath,
    stampOnly
  );
  return <StudentIdleWarning visible={warning} />;
};
