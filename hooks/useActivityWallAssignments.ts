// The teacher's Activity Wall assignments, from users/{uid}/activity_wall_assignments.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { ActivityWallAssignment } from '@/types';
import {
  WALL_ASSIGNMENTS,
  setWallAssignmentOpen,
} from '@/utils/activityWallAssign';

export interface UseActivityWallAssignmentsResult {
  assignments: ActivityWallAssignment[];
  loading: boolean;
  endAssignment: (assignmentId: string) => Promise<void>;
  reopenAssignment: (assignmentId: string) => Promise<void>;
}

export const useActivityWallAssignments = (
  userId: string | undefined
): UseActivityWallAssignmentsResult => {
  const [state, setState] = useState<{
    uid: string | undefined;
    assignments: ActivityWallAssignment[];
  }>({ uid: undefined, assignments: [] });

  useEffect(() => {
    if (!userId) return undefined;
    return onSnapshot(
      collection(db, 'users', userId, WALL_ASSIGNMENTS),
      (snap) =>
        setState({
          uid: userId,
          assignments: snap.docs
            .map((d) => ({ ...d.data(), id: d.id }) as ActivityWallAssignment)
            .sort((a, b) => b.createdAt - a.createdAt),
        }),
      (err) => {
        console.error('[useActivityWallAssignments] Firestore error:', err);
        setState({ uid: userId, assignments: [] });
      }
    );
  }, [userId]);

  const assignments = useMemo(
    () => (state.uid === userId && userId ? state.assignments : []),
    [state, userId]
  );
  const loading = !!userId && state.uid !== userId;

  const setOpen = useCallback(
    async (assignmentId: string, open: boolean) => {
      if (!userId) throw new Error('Not signed in.');
      const found = assignments.find((a) => a.id === assignmentId);
      if (!found) throw new Error('This assignment is gone.');
      await setWallAssignmentOpen(userId, found, open);
    },
    [userId, assignments]
  );

  const endAssignment = useCallback(
    (assignmentId: string) => setOpen(assignmentId, false),
    [setOpen]
  );
  const reopenAssignment = useCallback(
    (assignmentId: string) => setOpen(assignmentId, true),
    [setOpen]
  );

  return { assignments, loading, endAssignment, reopenAssignment };
};
