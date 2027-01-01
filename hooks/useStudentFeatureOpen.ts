import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import type { GlobalFeaturePermission } from '@/types';

export function isStudentFeatureOpen(
  permission: Partial<GlobalFeaturePermission> | undefined
): boolean {
  return (
    permission?.enabled === true &&
    permission.accessLevel === 'public' &&
    (permission.buildings ?? []).length === 0
  );
}

export function useStudentFeatureOpen(
  featureId:
    'student-gradebook' | 'student-live-tours' | 'student-results-overview'
): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    try {
      if (isAuthBypass) return undefined;
      return onSnapshot(
        doc(db, 'global_permissions_public', featureId),
        (snap) => setEnabled(isStudentFeatureOpen(snap.data())),
        () => setEnabled(false)
      );
    } catch {
      return undefined;
    }
  }, [featureId]);
  return enabled;
}

export const useStudentGradebookEnabled = (): boolean =>
  useStudentFeatureOpen('student-gradebook');
