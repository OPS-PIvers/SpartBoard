import { useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import type { AssignmentLifecycle } from '@/hooks/useAssignmentClassActions';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { writingLifecycle } from './writingClassLifecycle';

export function useWritingLifecycle(): {
  uid: string;
  lifecycle: AssignmentLifecycle;
} {
  const { user } = useAuth();
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const uid = user?.uid ?? '';
  const lifecycle = useMemo(
    () => writingLifecycle(uid, { setAssignmentTargets }),
    [uid, setAssignmentTargets]
  );
  return { uid, lifecycle };
}
