import { useContext } from 'react';
import { StudentAuthContext } from './StudentAuthContextValue';

export const useStudentAuth = () => {
  const context = useContext(StudentAuthContext);
  if (!context) {
    throw new Error('useStudentAuth must be used within a StudentAuthProvider');
  }
  return context;
};
