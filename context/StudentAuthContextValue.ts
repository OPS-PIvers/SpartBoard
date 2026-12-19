import { createContext } from 'react';
import { clearAllQuizDrafts } from '@/components/quiz/quizDraftStore';

export type StudentAuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface StudentAuthValue {
  status: StudentAuthStatus;
  pseudonymUid: string | null;
  orgId: string | null;
  classIds: string[];
  firstName: string | null;
  pinLogin: boolean;
  signOut: () => Promise<void>;
}

export const STUDENT_FIRST_NAME_KEY = 'sb_student_first_name';

export const clearStudentFirstName = (): void => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STUDENT_FIRST_NAME_KEY);
  } catch {
    // Storage disabled — nothing to clear; the value couldn't have been
    // written either.
  }
};

export const clearStudentDeviceData = (): void => {
  clearStudentFirstName();
  clearAllQuizDrafts();
};

export const StudentAuthContext = createContext<StudentAuthValue | undefined>(
  undefined
);
