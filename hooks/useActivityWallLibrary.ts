import { withoutClaudeReview } from '@/utils/claudeReview';
import { useCallback, useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { ActivityWallLibraryEntry } from '@/types';
import { activityWallSessionId } from '@/utils/activityWallLinks';
import {
  normalizeActivityWallLibraryEntry,
  overridingWallModes,
  withoutWallModes,
} from '@/utils/activityWallNormalize';
import { clearWallSubmissions } from '@/components/widgets/ActivityWall/hooks/useActivityWallSession';
import { useSandboxedActivityWalls } from './useTourSandboxed';
import {
  ClassWallsNotClearedError,
  WallStillClosedError,
} from '@/utils/activityWallErrors';
import {
  deleteWallAssignments,
  fetchWallAssignments,
  mirrorClassWalls,
} from '@/utils/activityWallAssign';
import { isSandboxed } from '@/utils/tourSandbox';

const COLLECTION = 'activity_wall_activities';

export interface UseActivityWallLibraryResult {
  activities: ActivityWallLibraryEntry[];
  loading: boolean;
  error: string | null;
  saveActivity: (entry: ActivityWallLibraryEntry) => Promise<void>;
  deleteActivity: (activityId: string) => Promise<void>;
  clearActivityPosts: (activityId: string) => Promise<void>;
  reorderActivities: (orderedIds: string[]) => Promise<void>;
}

export const useActivityWallLibrary = (
  userId: string | undefined
): UseActivityWallLibraryResult => {
  const [activities, setActivities] = useState<ActivityWallLibraryEntry[]>([]);
  const [loading, setLoading] = useState(!!userId);
  const [error, setError] = useState<string | null>(null);
  const [prevUserId, setPrevUserId] = useState(userId);

  if (prevUserId !== userId) {
    setPrevUserId(userId);
    if (!userId) {
      setActivities([]);
      setLoading(false);
    } else {
      setLoading(true);
    }
  }

  useEffect(() => {
    if (!userId) return;

    const q = query(
      collection(db, 'users', userId, COLLECTION),
      orderBy('updatedAt', 'desc')
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) =>
          normalizeActivityWallLibraryEntry(d.id, d.data())
        );
        setActivities(list);
        setLoading(false);
      },
      (err) => {
        console.error('[useActivityWallLibrary] Firestore error:', err);
        setError('Failed to load activities');
        setLoading(false);
      }
    );

    return unsub;
  }, [userId]);

  const saveActivity = useCallback(
    async (entry: ActivityWallLibraryEntry) => {
      if (!userId) throw new Error('Not signed in');
      const { classId, memberClassIds, ...rest } = withoutClaudeReview(entry);
      const targetsClasses = !!classId || (rest.classIds?.length ?? 0) > 0;
      const payload: ActivityWallLibraryEntry = {
        ...withoutWallModes(rest),
        ...overridingWallModes(rest),
        ...(classId ? { classId } : {}),
        ...(memberClassIds && targetsClasses ? { memberClassIds } : {}),
      };
      await setDoc(doc(db, 'users', userId, COLLECTION, entry.id), payload);
      if (isSandboxed(entry.id)) return;
      await mirrorClassWalls(userId, payload).catch((err: unknown) => {
        console.error(
          '[useActivityWallLibrary] Class wall mirror failed:',
          err
        );
      });
    },
    [userId]
  );

  const clearThenRun = useCallback(
    async (
      activityId: string,
      after: () => Promise<void>,
      reopenOnSuccess: boolean
    ) => {
      if (!userId) throw new Error('Not signed in');
      const sessionId = activityWallSessionId(userId, activityId);
      const sessionRef = doc(db, 'activity_wall_sessions', sessionId);
      let closed = false;
      let wasAccepting = true;
      try {
        const snap = await getDoc(sessionRef);
        wasAccepting = snap.data()?.acceptingResponses !== false;
        await updateDoc(sessionRef, { acceptingResponses: false });
        closed = true;
      } catch (closeError) {
        if ((closeError as { code?: string }).code !== 'not-found') {
          throw closeError;
        }
      }
      const reopen = () =>
        closed && wasAccepting
          ? updateDoc(sessionRef, { acceptingResponses: true })
          : Promise.resolve();
      let lookupFailure: { error: unknown } | null = null;
      try {
        await clearWallSubmissions(sessionId);
        const assigned = await fetchWallAssignments(userId, activityId).catch(
          (err: unknown) => {
            console.error(
              '[useActivityWallLibrary] Assignment lookup failed:',
              err
            );
            lookupFailure = { error: err };
            return [];
          }
        );
        for (const a of assigned)
          if (a.wallMode === 'per-class')
            await clearWallSubmissions(a.sessionId);
        await after();
      } catch (err) {
        await reopen().catch(() => undefined);
        throw err;
      }
      if (reopenOnSuccess) {
        await reopen().catch((err: unknown) => {
          throw new WallStillClosedError(err);
        });
        const failure = lookupFailure as { error: unknown } | null;
        if (failure) throw new ClassWallsNotClearedError(failure.error);
      }
    },
    [userId]
  );

  const removeActivity = useCallback(
    (activityId: string) =>
      clearThenRun(
        activityId,
        async () => {
          const assigned = await fetchWallAssignments(userId ?? '', activityId);
          await deleteWallAssignments(userId ?? '', assigned);
          await deleteDoc(
            doc(db, 'users', userId ?? '', COLLECTION, activityId)
          );
        },
        false
      ),
    [clearThenRun, userId]
  );

  const clearActivityPosts = useCallback(
    (activityId: string) =>
      clearThenRun(activityId, () => Promise.resolve(), true),
    [clearThenRun]
  );

  const reorderActivities = useCallback(
    async (orderedIds: string[]) => {
      if (!userId) throw new Error('Not signed in');
      const batch = writeBatch(db);
      orderedIds.forEach((activityId, index) => {
        batch.update(doc(db, 'users', userId, COLLECTION, activityId), {
          order: index,
        });
      });
      await batch.commit();
    },
    [userId]
  );

  return useSandboxedActivityWalls({
    activities,
    loading,
    error,
    saveActivity,
    deleteActivity: removeActivity,
    clearActivityPosts,
    reorderActivities,
  });
};
